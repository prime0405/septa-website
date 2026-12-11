begin;

alter table public.notification_outbox
  drop constraint notification_outbox_status_check,
  add column provider text check (provider in ('development','emailjs','smtp','resend')),
  add column last_attempt_at timestamptz,
  add column lease_until timestamptz,
  add column claim_token uuid,
  add column message_fingerprint text,
  add column first_send_at timestamptz,
  add column acceptance_uncertain boolean not null default false,
  add column provider_message_id text,
  add column failure_code text,
  add column completed_at timestamptz;
update public.notification_outbox
set status = 'failed', failure_code = 'legacy_state', completed_at = now()
where status in ('sent','processing','failed');
alter table public.notification_outbox add constraint notification_outbox_status_check
  check (status in ('pending','processing','accepted','failed','retry_scheduled','cancelled'));
create index outbox_expired on public.notification_outbox(lease_until) where status = 'processing';
create table public.notification_provider_pacing (
  provider text primary key,
  next_send_at timestamptz not null
);
alter table public.notification_provider_pacing enable row level security;
revoke all on public.notification_provider_pacing from public, anon, authenticated;
grant select, insert, update on public.notification_provider_pacing to service_role;

create function public.septa_notification_claim(p_provider text, p_ack boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare job public.notification_outbox; details jsonb; workflow text;
begin
  -- Recover a bounded number of abandoned leases. Only Resend can safely
  -- repeat a possibly accepted request, within its idempotency window.
  with expired as (
    select id from public.notification_outbox
    where status = 'processing' and lease_until <= now()
    order by lease_until limit 20 for update skip locked
  )
  update public.notification_outbox n set
    status = case when attempts < 5 and (not acceptance_uncertain or
      (provider = 'resend' and first_send_at > now() - interval '23 hours'))
      then 'retry_scheduled' else 'failed' end,
    failure_code = case when acceptance_uncertain then 'ambiguous_acceptance' else 'lease_expired' end,
    completed_at = case when attempts >= 5 or (acceptance_uncertain and
      (provider <> 'resend' or first_send_at <= now() - interval '23 hours')) then now() end,
    claim_token = null, lease_until = null, available_at = now()
  from expired where n.id = expired.id;

  with candidate as (
    select id from public.notification_outbox
    where status in ('pending','retry_scheduled') and available_at <= now()
      and (provider is null or provider = p_provider)
      and (p_ack or event_type like '%.received')
    order by available_at, created_at, id limit 1 for update skip locked
  )
  update public.notification_outbox n set status = 'processing', provider = p_provider,
    attempts = attempts + 1, last_attempt_at = now(), lease_until = now() + interval '90 seconds',
    claim_token = gen_random_uuid()
  from candidate where n.id = candidate.id returning n.* into job;
  if not found then return null; end if;

  workflow := split_part(job.event_type, '.', 1);
  if job.event_type like '%.ack' then
    case workflow
      when 'contact' then select jsonb_build_object('email',email) into details from public.contact_enquiries where reference = job.reference;
      when 'service-requests' then select jsonb_build_object('email',email) into details from public.service_requests where reference = job.reference;
      when 'careers/applications' then select jsonb_build_object('email',email) into details from public.career_applications where reference = job.reference;
      else null;
    end case;
  else
    case workflow
      when 'contact' then
        select jsonb_build_object('name',form_data->>'name','email',email,'phone',form_data->>'phone',
          'service',service,'message',form_data->>'message','date',created_at)
          into details from public.contact_enquiries where reference = job.reference;
      when 'service-requests' then
        select jsonb_build_object('name',form_data->>'fullName','email',email,'phone',form_data->>'phone',
          'organisation',form_data->>'organisation','service',service,'project',form_data->>'projectName',
          'problem',form_data->>'problem','budget',form_data->>'budget','timeline',form_data->>'timeline')
          into details from public.service_requests where reference = job.reference;
      when 'careers/applications' then
        select jsonb_build_object('name',form_data->>'name','role',role,'date',created_at,'cv',upload_id is not null)
          into details from public.career_applications where reference = job.reference;
      else null;
    end case;
  end if;
  return jsonb_build_object('id',job.id,'event_type',job.event_type,'reference',job.reference,
    'attempts',job.attempts,'claim_token',job.claim_token,'acceptance_uncertain',job.acceptance_uncertain,
    'details',details);
end;
$$;

create function public.septa_notification_start(p_id uuid, p_claim uuid, p_fingerprint text)
returns text language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.notification_outbox where id = p_id and claim_token = p_claim
    and status = 'processing' and provider = 'emailjs' and lease_until > now()) then
    insert into public.notification_provider_pacing(provider,next_send_at)
      values ('emailjs',clock_timestamp() + interval '1500 milliseconds')
      on conflict (provider) do update set next_send_at = excluded.next_send_at
      where notification_provider_pacing.next_send_at <= clock_timestamp();
    if not found then
      update public.notification_outbox set status='retry_scheduled',attempts=attempts-1,
        available_at=now()+interval '2 seconds',claim_token=null,lease_until=null
        where id=p_id and claim_token=p_claim and status='processing' and lease_until>now();
      return 'paced';
    end if;
  end if;
  update public.notification_outbox set message_fingerprint = p_fingerprint,
    first_send_at = coalesce(first_send_at, now()), acceptance_uncertain = true
  where id = p_id and claim_token = p_claim and status = 'processing'
    and lease_until > now() + interval '35 seconds'
    and (message_fingerprint is null or message_fingerprint = p_fingerprint)
    and (not acceptance_uncertain or (provider = 'resend' and first_send_at > now() - interval '23 hours'));
  return case when found then 'started' else 'blocked' end;
end;
$$;

create function public.septa_notification_finish(p_id uuid, p_claim uuid, p_status text, p_code text,
  p_delay integer, p_message_id text, p_uncertain boolean, p_ack boolean)
returns boolean language plpgsql set search_path = '' as $$
declare job public.notification_outbox;
begin
  if p_status not in ('accepted','retry_scheduled','failed','cancelled') then raise exception 'Invalid status'; end if;
  update public.notification_outbox set status = p_status, failure_code = p_code,
    available_at = now() + make_interval(secs => greatest(0,least(p_delay,21600))),
    provider_message_id = left(p_message_id,200), acceptance_uncertain = p_uncertain,
    completed_at = case when p_status <> 'retry_scheduled' then now() end,
    claim_token = null, lease_until = null
  where id = p_id and status = 'processing' and claim_token = p_claim and lease_until > now()
  returning * into job;
  if not found then return false; end if;
  if p_ack and p_status = 'accepted' and job.event_type like '%.received' then
    insert into public.notification_outbox(event_type,reference,provider)
    values (split_part(job.event_type,'.',1) || '.ack',job.reference,job.provider)
    on conflict (event_type,reference) do nothing;
  end if;
  return true;
end;
$$;

create function public.septa_notification_inspect()
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object(
    'counts',(select coalesce(jsonb_object_agg(status,total),'{}'::jsonb)
      from (select status,count(*) total from public.notification_outbox group by status) s),
    'oldest_pending_at',(select min(created_at) from public.notification_outbox where status in ('pending','retry_scheduled')),
    'expired_claims',(select count(*) from public.notification_outbox where status='processing' and lease_until <= now()),
    'attention',(select coalesce(jsonb_agg(to_jsonb(n)),'[]'::jsonb) from (
      select id,reference,event_type,status,provider,attempts,last_attempt_at,available_at,lease_until,failure_code
      from public.notification_outbox where status in ('failed','retry_scheduled')
        or (status='processing' and lease_until <= now())
      order by coalesce(last_attempt_at,created_at) desc limit 50
    ) n)
  )
$$;

create function public.septa_notification_manage(p_id uuid, p_action text)
returns boolean language plpgsql set search_path = '' as $$
begin
  if p_action = 'cancel' then
    update public.notification_outbox set status='cancelled',completed_at=now()
    where id=p_id and status in ('pending','retry_scheduled','failed');
  elsif p_action = 'requeue' then
    -- Ambiguous acceptance must be reconciled outside the automated worker.
    update public.notification_outbox set status='pending',provider=null,attempts=0,first_send_at=null,
      message_fingerprint=null,completed_at=null,failure_code=null,available_at=now()
    where id=p_id and status='failed' and not acceptance_uncertain and failure_code in
      ('credentials','sender','recipient','template','rate_limit','temporary','retry_exhausted','configuration_changed','lease_expired');
  else raise exception 'Invalid action';
  end if;
  return found;
end;
$$;

create or replace function public.septa_delete_submission(p_workflow text, p_reference text)
returns boolean language plpgsql set search_path = '' as $$
declare removed text; cv uuid;
begin
  -- Serialize with claim and completion before removing the submission.
  perform id from public.notification_outbox
    where reference=p_reference and event_type=p_workflow || '.received' for update;
  perform id from public.notification_outbox
    where reference=p_reference and event_type=p_workflow || '.ack' for update;
  if exists (select 1 from public.notification_outbox where reference=p_reference
    and split_part(event_type,'.',1)=p_workflow and status='processing' and lease_until>now()) then
    return false;
  end if;
  case p_workflow
    when 'contact' then delete from public.contact_enquiries where reference=p_reference returning reference into removed;
    when 'service-requests' then delete from public.service_requests where reference=p_reference returning reference into removed;
    when 'careers/applications' then
      delete from public.career_applications where reference=p_reference returning reference,upload_id into removed,cv;
      if cv is not null then update public.uploaded_files set expires_at=least(expires_at,now()) where id=cv; end if;
    else raise exception 'Unsupported workflow';
  end case;
  if removed is null then return false; end if;
  delete from public.notification_outbox where reference=removed and split_part(event_type,'.',1)=p_workflow;
  delete from public.idempotency_keys where reference=removed and workflow=p_workflow;
  return true;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'septa_notification_claim(text,boolean)','septa_notification_start(uuid,uuid,text)',
    'septa_notification_finish(uuid,uuid,text,text,integer,text,boolean,boolean)',
    'septa_notification_inspect()','septa_notification_manage(uuid,text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated',f);
    execute format('grant execute on function public.%s to service_role',f);
  end loop;
end $$;

commit;
