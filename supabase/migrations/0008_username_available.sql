-- INTERFACE 5 (isUsernameAvailable, task 1b): the onboarding name step checks a username before sign-up.
-- A visitor is not signed in, and users_select is `to authenticated`, so the check needs a security definer RPC.
-- The auth email is lower case, so "Bob" and "bob" are the same account. A failed sign-up can leave an auth
-- user with no profile (HANDOFF-U2 4.6): its email also makes the name taken.
create or replace function public.username_available(p_name text) returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (
      select 1 from public.users u where lower(u.username) = lower(trim(p_name))
    )
    and not exists (
      select 1 from auth.users a where lower(a.email) = lower(trim(p_name)) || '@pigeonpost.test'
    );
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;
