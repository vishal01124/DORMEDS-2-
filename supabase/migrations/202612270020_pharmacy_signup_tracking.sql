-- Owner-only visibility of incomplete pharmacy signups. Never grants staff access.
begin;
create or replace function public.dormeds_pharmacy_incomplete_signups()
returns table(email text, created_at timestamptz, email_verified boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.dormeds_is_owner() then
    raise exception 'Super Admin permission required' using errcode='42501';
  end if;
  return query
    select u.email::text, u.created_at, (u.email_confirmed_at is not null)
    from auth.users u
    join public.user_profiles p on p.user_id=u.id
    where u.raw_user_meta_data->>'dormeds_onboarding'='pharmacy'
      and u.email is not null and p.role='customer' and p.status='active'
      and not exists(select 1 from public.app_admins a where a.user_id=u.id)
      and not exists(select 1 from public.pharmacy_registration_requests r
        where r.applicant_user_id=u.id or lower(r.email)=lower(u.email))
    order by u.created_at desc limit 200;
end;
$$;
revoke all on function public.dormeds_pharmacy_incomplete_signups() from public,anon,authenticated;
grant execute on function public.dormeds_pharmacy_incomplete_signups() to authenticated;
commit;
