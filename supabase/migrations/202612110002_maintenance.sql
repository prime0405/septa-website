begin;
create function public.septa_delete_submission(p_workflow text, p_reference text)
returns boolean language plpgsql set search_path = '' as $$
declare removed text; cv uuid;
begin
  case p_workflow
    when 'contact' then delete from public.contact_enquiries where reference=p_reference returning reference into removed;
    when 'service-requests' then delete from public.service_requests where reference=p_reference returning reference into removed;
    when 'careers/applications' then
      delete from public.career_applications where reference=p_reference returning reference,upload_id into removed,cv;
      if cv is not null then update public.uploaded_files set expires_at=least(expires_at,now()) where id=cv; end if;
    else raise exception 'Unsupported workflow';
  end case;
  if removed is null then return false; end if;
  delete from public.notification_outbox where reference=removed and event_type=p_workflow || '.received';
  delete from public.idempotency_keys where reference=removed and workflow=p_workflow;
  return true;
end;
$$;

-- The grace period protects objects whose authorized upload was already in flight.
create function public.septa_expired_uploads() returns table(id uuid,extension text)
language sql stable set search_path = '' as $$
  select f.id,f.extension from public.uploaded_files f
  where f.expires_at < now() - interval '2 minutes'
    and not exists(select 1 from public.career_applications a where a.upload_id=f.id)
  order by f.expires_at limit 100
$$;

create function public.septa_purge_security_state() returns void
language sql set search_path = '' as $$
  delete from public.rate_limit_buckets where expires_at < now();
  delete from public.challenge_redemptions where expires_at < now();
$$;

create function public.septa_retention_candidates(p_workflow text,p_before timestamptz)
returns table(reference text) language plpgsql stable set search_path = '' as $$
begin
  if p_before >= now() then raise exception 'Cutoff must be in the past'; end if;
  case p_workflow
    when 'contact' then
      return query select c.reference from public.contact_enquiries c where c.created_at < p_before order by c.created_at limit 100;
    when 'service-requests' then
      return query select s.reference from public.service_requests s where s.created_at < p_before order by s.created_at limit 100;
    when 'careers/applications' then
      return query select a.reference from public.career_applications a where a.created_at < p_before order by a.created_at limit 100;
    else raise exception 'Unsupported workflow';
  end case;
end;
$$;

revoke execute on function public.septa_retention_candidates(text,timestamptz) from public,anon,authenticated;
grant execute on function public.septa_retention_candidates(text,timestamptz) to service_role;
revoke execute on function public.septa_delete_submission(text,text) from public,anon,authenticated;
revoke execute on function public.septa_expired_uploads() from public,anon,authenticated;
revoke execute on function public.septa_purge_security_state() from public,anon,authenticated;
grant execute on function public.septa_delete_submission(text,text) to service_role;
grant execute on function public.septa_expired_uploads() to service_role;
grant execute on function public.septa_purge_security_state() to service_role;
commit;
