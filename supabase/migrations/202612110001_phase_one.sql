begin;
create table public.uploaded_files (
  id uuid primary key,
  owner_hash text not null check (owner_hash ~ '^[a-f0-9]{64}$'),
  extension text not null check (extension in ('pdf','doc','docx','rtf','txt')),
  byte_size integer not null check (byte_size between 1 and 4194304),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  fingerprint text,
  scan_status text not null default 'quarantined' check (scan_status in ('quarantined','clean','rejected'))
);

create table public.contact_enquiries (
  id uuid primary key default gen_random_uuid(),
  reference text unique not null,
  form_data jsonb not null check (jsonb_typeof(form_data) = 'object'),
  email text generated always as (form_data->>'email') stored not null,
  service text generated always as (form_data->>'service') stored not null,
  consent_version text not null,
  consent_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new','in_review','responded','closed','spam')),
  source_page text not null default '/contact',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  reference text unique not null,
  form_data jsonb not null check (jsonb_typeof(form_data) = 'object'),
  email text generated always as (form_data->>'email') stored not null,
  service text generated always as (form_data->>'service') stored not null,
  consent_version text not null,
  consent_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new','under_review','contacted','qualified','accepted','declined','closed')),
  source_page text not null default '/request',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.career_applications (
  id uuid primary key default gen_random_uuid(),
  reference text unique not null,
  form_data jsonb not null check (jsonb_typeof(form_data) = 'object'),
  email text generated always as (form_data->>'email') stored not null,
  role text generated always as (form_data->>'role') stored not null,
  upload_id uuid unique references public.uploaded_files(id),
  consent_version text not null,
  consent_at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted','under_review','shortlisted','interview','accepted','rejected','withdrawn')),
  source_page text not null default '/careers',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  reference text not null,
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','retry_scheduled')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(event_type, reference)
);
create index outbox_ready on public.notification_outbox(available_at) where status in ('pending','retry_scheduled');

create table public.idempotency_keys (
  workflow text not null,
  key_hash text not null,
  payload_hash text not null,
  reference text not null,
  created_at timestamptz not null default now(),
  primary key(workflow,key_hash)
);
create table public.rate_limit_buckets (
  bucket text primary key,
  hits integer not null check (hits > 0),
  expires_at timestamptz not null
);
create table public.challenge_redemptions (
  token_hash text primary key,
  expires_at timestamptz not null default now() + interval '10 minutes'
);

do $$
declare t text;
begin
  foreach t in array array['contact_enquiries','service_requests','career_applications',
    'notification_outbox','idempotency_keys','rate_limit_buckets','challenge_redemptions','uploaded_files']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on public.%I to service_role',t);
  end loop;
end $$;

create function public.septa_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger touch_contact before update on public.contact_enquiries for each row execute function public.septa_touch_updated_at();
create trigger touch_request before update on public.service_requests for each row execute function public.septa_touch_updated_at();
create trigger touch_application before update on public.career_applications for each row execute function public.septa_touch_updated_at();

create function public.septa_rate(p_bucket text,p_limit integer,p_seconds integer) returns boolean
language sql set search_path = '' as $$
  insert into public.rate_limit_buckets as bucket(bucket,hits,expires_at)
  values(p_bucket,1,now() + make_interval(secs => p_seconds))
  on conflict(bucket) do update set
    hits = case when bucket.expires_at <= now() then 1 else least(bucket.hits,p_limit) + 1 end,
    expires_at = case when bucket.expires_at <= now() then excluded.expires_at else bucket.expires_at end
  returning hits <= p_limit
$$;

create function public.septa_reserve_upload(
  p_id uuid,p_owner text,p_extension text,p_size integer,p_expires timestamptz,p_token text
) returns text language plpgsql set search_path = '' as $$
begin
  insert into public.challenge_redemptions(token_hash) values(p_token) on conflict do nothing;
  if not found then return 'challenge_reused'; end if;
  insert into public.uploaded_files(id,owner_hash,extension,byte_size,expires_at)
  values(p_id,p_owner,p_extension,p_size,p_expires);
  return 'reserved';
end;
$$;

create function public.septa_submit(
  p_workflow text,p_key text,p_payload_hash text,p_reference text,p_data jsonb,
  p_consent text,p_token text,p_upload uuid default null
) returns jsonb language plpgsql set search_path = '' as $$
declare previous public.idempotency_keys%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workflow || ':' || p_key,0));
  select * into previous from public.idempotency_keys where workflow=p_workflow and key_hash=p_key;
  if found then
    if previous.payload_hash <> p_payload_hash then return jsonb_build_object('outcome','conflict'); end if;
    return jsonb_build_object('outcome','replayed','reference',previous.reference);
  end if;

  if p_upload is not null then
    if p_workflow <> 'careers/applications' then return jsonb_build_object('outcome','invalid_upload'); end if;
    perform 1 from public.uploaded_files file
    where file.id=p_upload and file.owner_hash=p_key and file.expires_at > now()
      and file.fingerprint is not null and file.scan_status <> 'rejected' for update;
    if not found then return jsonb_build_object('outcome','invalid_upload'); end if;
  end if;

  insert into public.challenge_redemptions(token_hash) values(p_token) on conflict do nothing;
  if not found then return jsonb_build_object('outcome','challenge_reused'); end if;

  case p_workflow
    when 'contact' then
      insert into public.contact_enquiries(reference,form_data,consent_version) values(p_reference,p_data,p_consent);
    when 'service-requests' then
      insert into public.service_requests(reference,form_data,consent_version) values(p_reference,p_data,p_consent);
    when 'careers/applications' then
      insert into public.career_applications(reference,form_data,consent_version,upload_id)
      values(p_reference,p_data,p_consent,p_upload);
    else raise exception 'Unsupported workflow';
  end case;
  insert into public.idempotency_keys(workflow,key_hash,payload_hash,reference)
  values(p_workflow,p_key,p_payload_hash,p_reference);
  insert into public.notification_outbox(event_type,reference) values(p_workflow || '.received',p_reference);
  return jsonb_build_object('outcome','created','reference',p_reference);
end;
$$;

revoke execute on function public.septa_touch_updated_at() from public, anon, authenticated;
revoke execute on function public.septa_rate(text,integer,integer) from public, anon, authenticated;
revoke execute on function public.septa_reserve_upload(uuid,text,text,integer,timestamptz,text) from public, anon, authenticated;
revoke execute on function public.septa_submit(text,text,text,text,jsonb,text,text,uuid) from public, anon, authenticated;
grant execute on function public.septa_rate(text,integer,integer) to service_role;
grant execute on function public.septa_reserve_upload(uuid,text,text,integer,timestamptz,text) to service_role;
grant execute on function public.septa_submit(text,text,text,text,jsonb,text,text,uuid) to service_role;

insert into storage.buckets(id,name,public,file_size_limit)
values('septa-cv-quarantine','septa-cv-quarantine',false,4194304);
create policy septa_cv_private on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'septa-cv-quarantine') with check (bucket_id <> 'septa-cv-quarantine');
commit;
