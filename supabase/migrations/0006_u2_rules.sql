-- U2 review fixes. Additive only: 0001-0005 are not edited. Each statement names the INTERFACE step it serves.
-- Triggers skip when auth.uid() is null, so service_role scripts (seed) are not limited.

-- INTERFACE 8 (createGroup, MAX_GROUP_MEMBERS = 4): cap members per conversation (2 for a 1:1), also for racing inserts.
create or replace function public.enforce_member_cap() returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  n integer;
  grp boolean;
begin
  if auth.uid() is null then return new; end if;
  select c.is_group into grp from public.conversations c where c.id = new.conversation_id;
  select count(*) into n from public.conversation_members m where m.conversation_id = new.conversation_id;
  -- Parentheses are necessary: PL/pgSQL ends an IF condition at the first THEN outside parentheses.
  if n >= (case when coalesce(grp, false) then 4 else 2 end) then
    raise exception 'too many conversation members' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- INTERFACE 8 (createGroup): attach the member cap trigger.
drop trigger if exists conversation_members_cap on public.conversation_members;
create trigger conversation_members_cap before insert on public.conversation_members
  for each row execute function public.enforce_member_cap();

-- INTERFACE 6 (createStarterFlock): the RLS cap of 4 pigeons cannot see rows of the same INSERT, so check it per row.
create or replace function public.enforce_starter_cap() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or new.source <> 'starter' then return new; end if;
  if (select count(*) from public.pigeons p where p.owner_id = new.owner_id) >= 4 then
    raise exception 'pigeon cap reached' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- INTERFACE 6 (createStarterFlock): attach the starter cap trigger.
drop trigger if exists pigeons_starter_cap on public.pigeons;
create trigger pigeons_starter_cap before insert on public.pigeons
  for each row execute function public.enforce_starter_cap();

-- INTERFACE 11.1 (spendSeeds, feedPigeon): refuse a spend above the derived balance on the server too.
create or replace function public.enforce_seed_balance() returns trigger
language plpgsql
as $$
begin
  if auth.uid() is null then return new; end if;
  if new.user_id = auth.uid() and public.seed_balance() < new.amount then
    raise exception 'not enough seeds' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- INTERFACE 11.1 (spendSeeds): attach the balance trigger.
drop trigger if exists seed_spend_balance on public.seed_spend;
create trigger seed_spend_balance before insert on public.seed_spend
  for each row execute function public.enforce_seed_balance();

-- INTERFACE 8 (createGroup): let the creator read back member rows of the other users in .insert().select().
drop policy if exists members_select_creator on public.conversation_members;
create policy members_select_creator on public.conversation_members for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id and c.created_by = auth.uid()));

-- INTERFACE 8 (findOrCreateDirect, 15.2 item 2): atomic, de-duplicated 1:1 conversation for me and another user.
create or replace function public.find_or_create_direct(p_other uuid) returns public.conversations
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  r public.conversations;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_other is null or p_other = me or not exists (select 1 from public.users u where u.id = p_other) then
    raise exception 'invalid other user' using errcode = '22023';
  end if;
  -- one pair, one lock: two racing clients get the same conversation
  perform pg_advisory_xact_lock(hashtextextended(least(me, p_other)::text || greatest(me, p_other)::text, 0));
  select c.* into r from public.conversations c
  where not c.is_group
    and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = me)
    and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = p_other)
    and (select count(*) from public.conversation_members m where m.conversation_id = c.id) = 2
  order by c.created_at, c.id
  limit 1;
  if not found then
    insert into public.conversations (is_group, created_by) values (false, me) returning * into r;
    insert into public.conversation_members (conversation_id, user_id) values (r.id, me), (r.id, p_other);
  end if;
  return r;
end;
$$;

-- INTERFACE 8 (findOrCreateDirect): only signed-in users can call the RPC (new functions get default grants).
revoke all on function public.find_or_create_direct(uuid) from public, anon, authenticated;
grant execute on function public.find_or_create_direct(uuid) to authenticated;
