-- Task 21: pigeon upgrades (battery pack, government drone). Additive only: 0001-0009 are not edited.
-- HANDOFF-U1 3.5.3. Keep the prices in buy_upgrade the same as UPGRADE_CATALOG in src/api/upgrades.ts.

-- One row for each upgrade of a pigeon. Only the RPC buy_upgrade inserts rows (no insert policy).
create table public.pigeon_upgrades (
  id            uuid primary key default gen_random_uuid(),
  pigeon_id     uuid not null references public.pigeons (id) on delete cascade,
  owner_id      uuid not null references public.users (id) on delete cascade,
  kind          text not null check (kind in ('battery_pack', 'gov_drone')),
  spend_id      bigint not null unique references public.seed_spend (id),
  installed_at  bigint not null,  -- virtual ms
  unique (pigeon_id, kind)
);
create index pigeon_upgrades_owner_idx on public.pigeon_upgrades (owner_id);

alter table public.pigeon_upgrades enable row level security;
grant select on public.pigeon_upgrades to authenticated;
create policy pigeon_upgrades_select on public.pigeon_upgrades for select to authenticated
  using (owner_id = auth.uid());

-- Each flight stores the upgrades of its pigeon at plan time. get_tracker uses to_jsonb(f): no change needed.
alter table public.flights add column upgrades text[] not null default '{}';

-- Seed grants (scripts/seed.ts --rich). Only the service role inserts rows (no insert policy).
create table public.seed_grants (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references public.users (id) on delete cascade,
  amount    integer not null check (amount > 0),
  reason    text,
  at        bigint not null  -- virtual ms
);
create index seed_grants_user_idx on public.seed_grants (user_id);

alter table public.seed_grants enable row level security;
grant select on public.seed_grants to authenticated;
create policy seed_grants_select on public.seed_grants for select to authenticated
  using (user_id = auth.uid());

-- Service role grants (the same as 0004, for the new tables).
grant all on public.pigeon_upgrades, public.seed_grants to service_role;
grant all on all sequences in schema public to service_role;

-- Seeds: derived. Same as 0002, plus the sum of the grants of the user.
create or replace function public.seed_balance() returns integer
language sql stable
as $$
  select (
    coalesce((
      select sum(ceil(f.distance_km / 10.0))
      from public.flights f
      where f.kind = 'return' and f.to_user = auth.uid() and f.arrives_at <= public.now_virtual()
    ), 0)
    + coalesce((select sum(g.amount) from public.seed_grants g where g.user_id = auth.uid()), 0)
    - coalesce((select sum(s.amount) from public.seed_spend s where s.user_id = auth.uid()), 0)
  )::integer
$$;

-- Buy an upgrade: spend seeds and install it in one transaction.
-- p_at (optional) is the virtual time of the client in ms. The server cannot know the clock world
-- of the client, so the client sends it. Without p_at the RPC uses the virtual time of world 'main'.
-- auth.uid() is the caller also in a security definer function (it reads the JWT of the request).
-- The trigger enforce_seed_balance (0006) raises 23514 when the balance is too low.
-- A second purchase of the same kind raises 23505 and the transaction removes the spend row.
create or replace function public.buy_upgrade(p_pigeon uuid, p_kind text, p_at bigint default null)
returns public.pigeon_upgrades
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  price integer;
  at_ms bigint;
  spend_id bigint;
  r public.pigeon_upgrades;
begin
  if me is null or not exists (select 1 from public.pigeons p where p.id = p_pigeon and p.owner_id = me) then
    raise exception 'not my pigeon' using errcode = '42501';
  end if;
  price := case p_kind
    when 'battery_pack' then 40
    when 'gov_drone' then 500
    else null
  end;
  if price is null then
    raise exception 'unknown upgrade' using errcode = '23514';
  end if;
  at_ms := coalesce(p_at, public.now_virtual());
  insert into public.seed_spend (user_id, kind, amount, at)
  values (me, 'upgrade', price, at_ms)
  returning id into spend_id;
  insert into public.pigeon_upgrades (pigeon_id, owner_id, kind, spend_id, installed_at)
  values (p_pigeon, me, p_kind, spend_id, at_ms)
  returning * into r;
  return r;
end;
$$;

revoke all on function public.buy_upgrade(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.buy_upgrade(uuid, text, bigint) to authenticated;
