-- Demo sign-in: the demo accounts other than `cam` use their username as the password (`edi` / `edi`).
-- The Auth API rejects a password under 6 characters (weak_password) on create and on update, and the
-- admin API ignores `password_hash` on update. Sign-in does not check the length. So scripts/seed.ts
-- sets the bcrypt hash directly with this function.
--
-- Only service_role can call it (the seed script). It changes only the demo accounts (@pigeonpost.test).
create or replace function public.set_demo_password(p_user uuid, p_password text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_password is null or length(p_password) = 0 then
    raise exception 'set_demo_password: empty password';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = p_user
     and email like '%@pigeonpost.test';
  if not found then
    raise exception 'set_demo_password: % is not a demo account', p_user;
  end if;
end;
$$;

revoke all on function public.set_demo_password(uuid, text) from public, anon, authenticated;
grant execute on function public.set_demo_password(uuid, text) to service_role;
