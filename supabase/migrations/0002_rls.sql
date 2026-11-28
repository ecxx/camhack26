-- Row level security, helpers and RPCs.
-- Philosophy: flights are insert-only; anything cross-user or atomic is a security-definer function.

-- ---------------------------------------------------------------- privileges
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon;

grant select, insert on
  public.conversations, public.conversation_members, public.messages, public.flights,
  public.flight_reads, public.flight_swaps, public.typing_pings, public.seed_spend,
  public.lures, public.eggs
to authenticated;
grant select, insert, update on public.users to authenticated;
grant select, insert on public.pigeons to authenticated;
grant update (name, fed_at, skin) on public.pigeons to authenticated;   -- owner may rename / feed only
grant select on public.clock to authenticated;
-- public.directors: no grants. Only the clock RPCs read it.

alter table public.users                enable row level security;
alter table public.pigeons              enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.flights              enable row level security;
alter table public.flight_reads         enable row level security;
alter table public.flight_swaps         enable row level security;
alter table public.typing_pings         enable row level security;
alter table public.seed_spend           enable row level security;
alter table public.lures                enable row level security;
alter table public.eggs                 enable row level security;
alter table public.clock                enable row level security;
alter table public.directors            enable row level security;

-- ---------------------------------------------------------------- helpers (security definer: bypass RLS, avoid recursion)
create or replace function public.server_now() returns bigint
language sql stable
as $$ select floor(extract(epoch from clock_timestamp()) * 1000)::bigint $$;

create or replace function public.now_virtual(p_world text default 'main') returns bigint
language sql stable security definer set search_path = public
as $$
  select c.anchor_virtual + floor((public.server_now() - c.anchor_real) * c.mult)::bigint
  from public.clock c where c.world_id = p_world
$$;

create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members m where m.conversation_id = cid and m.user_id = auth.uid()
  )
$$;

create or replace function public.is_flight_party(fid uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.flights f where f.id = fid and auth.uid() in (f.from_user, f.to_user)
  )
$$;

-- Message bodies: the sender, the recipient of a flight carrying it, or the recipient of a
-- flight that was swapped with one carrying it. The UI additionally filters by arrival time
-- (a determined user can read ahead through the API; accepted for the hackathon).
create or replace function public.can_read_message(mid uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select
    exists (select 1 from public.messages m where m.id = mid and m.sender_id = auth.uid())
    or exists (
      select 1 from public.flights f
      where f.message_id = mid and f.to_user = auth.uid() and f.kind in ('delivery', 'intercept')
    )
    or exists (
      select 1
      from public.flight_swaps s
      join public.flights fa on fa.id = s.flight_a
      join public.flights fb on fb.id = s.flight_b
      where (fa.to_user = auth.uid() and fb.message_id = mid)
         or (fb.to_user = auth.uid() and fa.message_id = mid)
    )
$$;

-- Swaps: same conversation, delivery/intercept only, canonical order, created by one of the senders.
create or replace function public.can_swap_flights(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select a < b and exists (
    select 1
    from public.flights fa
    join public.flights fb on fb.id = b
    where fa.id = a
      and fa.conversation_id is not null
      and fa.conversation_id = fb.conversation_id
      and fa.kind in ('delivery', 'intercept')
      and fb.kind in ('delivery', 'intercept')
      and auth.uid() in (fa.created_by, fb.created_by)
  )
$$;

-- ---------------------------------------------------------------- policies
-- users / pigeons: world-readable to signed-in users (return flights need the sender's pigeon + tz).
create policy users_select on public.users for select to authenticated using (true);
create policy users_insert on public.users for insert to authenticated with check (id = auth.uid());
create policy users_update on public.users for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy pigeons_select on public.pigeons for select to authenticated using (true);
create policy pigeons_insert on public.pigeons for insert to authenticated with check (
  owner_id = auth.uid() and (
    -- starter flock (capped); wild and egg pigeons are deterministic from their lure / egg (unique)
    (source = 'starter' and egg_id is null and lure_id is null
       and (select count(*) from public.pigeons p where p.owner_id = auth.uid()) < 4)
    or (source = 'egg' and exists (
          select 1 from public.eggs e where e.id = egg_id and e.owner_id = auth.uid()))
    or (source = 'wild' and exists (
          select 1 from public.lures l where l.id = lure_id and l.user_id = auth.uid()))
  )
);
create policy pigeons_update on public.pigeons for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- conversations
create policy conversations_select on public.conversations for select to authenticated
  using (created_by = auth.uid() or public.is_member(id));
create policy conversations_insert on public.conversations for insert to authenticated
  with check (created_by = auth.uid());

create policy members_select on public.conversation_members for select to authenticated
  using (user_id = auth.uid() or public.is_member(conversation_id));
create policy members_insert on public.conversation_members for insert to authenticated
  with check (exists (
    select 1 from public.conversations c where c.id = conversation_id and c.created_by = auth.uid()
  ));

-- messages
create policy messages_select on public.messages for select to authenticated
  using (sender_id = auth.uid() or public.can_read_message(id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));

-- flights: insert-only
create policy flights_select on public.flights for select to authenticated using (
  auth.uid() in (from_user, to_user)
  or created_by = auth.uid()
  or (conversation_id is not null and public.is_member(conversation_id))
);
create policy flights_insert on public.flights for insert to authenticated with check (
  created_by = auth.uid() and (
    -- delivery: sender launches one of their own pigeons with their own message
    (kind = 'delivery'
      and from_user = auth.uid() and to_user is not null
      and conversation_id is not null and public.is_member(conversation_id)
      and exists (select 1 from public.messages m where m.id = message_id and m.sender_id = auth.uid())
      and exists (select 1 from public.pigeons p where p.id = pigeon_id and p.owner_id = auth.uid()))
    -- intercept: sender chases their own delivery with another of their pigeons
    or (kind = 'intercept'
      and from_user = auth.uid()
      and exists (select 1 from public.pigeons p where p.id = pigeon_id and p.owner_id = auth.uid())
      and exists (select 1 from public.flights t
                  where t.id = flights.parent_flight_id and t.kind = 'delivery' and t.from_user = auth.uid()))
    -- wild: a lured pigeon flying to my loft (the pigeon row is created on arrival)
    or (kind = 'wild' and to_user = auth.uid() and from_user is null)
    -- return: created lazily by either party of the parent (read, timeout, loss, interception)
    or (kind = 'return' and exists (
          select 1 from public.flights p
          where p.id = flights.parent_flight_id
            and auth.uid() in (p.from_user, p.to_user)
            and p.pigeon_id = flights.pigeon_id))
  )
);

-- flight_reads: recipient only; sender can see it to learn whether a receipt was earned
create policy reads_select on public.flight_reads for select to authenticated
  using (reader_id = auth.uid() or public.is_flight_party(flight_id));
create policy reads_insert on public.flight_reads for insert to authenticated with check (
  reader_id = auth.uid()
  and exists (select 1 from public.flights f where f.id = flight_id and f.to_user = auth.uid())
);

-- flight_swaps
create policy swaps_select on public.flight_swaps for select to authenticated
  using (public.is_flight_party(flight_a) or public.is_flight_party(flight_b));
create policy swaps_insert on public.flight_swaps for insert to authenticated
  with check (public.can_swap_flights(flight_a, flight_b));

-- typing pings (append-only)
create policy pings_select on public.typing_pings for select to authenticated
  using (public.is_member(conversation_id));
create policy pings_insert on public.typing_pings for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(conversation_id));

-- economy
create policy spend_select on public.seed_spend for select to authenticated using (user_id = auth.uid());
create policy spend_insert on public.seed_spend for insert to authenticated with check (user_id = auth.uid());

create policy lures_select on public.lures for select to authenticated using (user_id = auth.uid());
create policy lures_insert on public.lures for insert to authenticated with check (
  user_id = auth.uid()
  and exists (select 1 from public.flights f where f.id = flight_id and f.kind = 'wild' and f.to_user = auth.uid())
);

create policy eggs_select on public.eggs for select to authenticated using (owner_id = auth.uid());
create policy eggs_insert on public.eggs for insert to authenticated with check (
  owner_id = auth.uid()
  and exists (select 1 from public.pigeons p where p.id = parent_pigeon_id and p.owner_id = auth.uid())
);

-- clock: readable by everyone signed in; written only through the RPCs below
create policy clock_select on public.clock for select to authenticated using (true);
-- directors: RLS on, no policies, no grants.

-- ---------------------------------------------------------------- RPCs
create or replace function public.set_clock(p_mult double precision, p_world text default 'main')
returns public.clock
language plpgsql security definer set search_path = public
as $$
declare
  r public.clock;
  sn bigint := public.server_now();
  v bigint;
begin
  if not exists (select 1 from public.directors d where d.user_id = auth.uid()) then
    raise exception 'only directors can set the clock' using errcode = '42501';
  end if;
  if p_mult is null or p_mult <= 0 or p_mult > 100000 then
    raise exception 'mult out of range' using errcode = '22023';
  end if;
  select * into r from public.clock where world_id = p_world for update;
  -- re-anchor with SERVER time so virtual time never goes backwards and client skew is not multiplied
  if found then
    v := r.anchor_virtual + floor((sn - r.anchor_real) * r.mult)::bigint;
  else
    v := sn;
  end if;
  insert into public.clock (world_id, anchor_real, anchor_virtual, mult)
  values (p_world, sn, v, p_mult)
  on conflict (world_id) do update
    set anchor_real = excluded.anchor_real,
        anchor_virtual = excluded.anchor_virtual,
        mult = excluded.mult,
        updated_at = now()
  returning * into r;
  return r;
end;
$$;

-- Back to real time at 1x. This moves virtual time BACKWARDS: re-seed afterwards.
create or replace function public.reset_clock(p_world text default 'main')
returns public.clock
language plpgsql security definer set search_path = public
as $$
declare
  r public.clock;
  sn bigint := public.server_now();
begin
  if not exists (select 1 from public.directors d where d.user_id = auth.uid()) then
    raise exception 'only directors can reset the clock' using errcode = '42501';
  end if;
  insert into public.clock (world_id, anchor_real, anchor_virtual, mult)
  values (p_world, sn, sn, 1)
  on conflict (world_id) do update
    set anchor_real = excluded.anchor_real,
        anchor_virtual = excluded.anchor_virtual,
        mult = 1,
        updated_at = now()
  returning * into r;
  return r;
end;
$$;

-- Seeds: derived, never a mutable counter.
create or replace function public.seed_balance() returns integer
language sql stable
as $$
  select (
    coalesce((
      select sum(ceil(f.distance_km / 10.0))
      from public.flights f
      where f.kind = 'return' and f.to_user = auth.uid() and f.arrives_at <= public.now_virtual()
    ), 0)
    - coalesce((select sum(s.amount) from public.seed_spend s where s.user_id = auth.uid()), 0)
  )::integer
$$;

-- Landed deliveries by a pigeon (egg milestone = deliveries / 5).
create or replace function public.pigeon_deliveries(p_pigeon uuid) returns integer
language sql stable
as $$
  select count(*)::integer from public.flights f
  where f.pigeon_id = p_pigeon and f.kind = 'delivery' and f.outcome = 'delivered'
    and f.arrives_at <= public.now_virtual()
$$;

-- Public parcel tracker. Anyone holding the (unguessable) flight id can read this; there is no
-- enumeration route. No message body, no message_id, no creator.
create or replace function public.get_tracker(p_flight_id uuid) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'flight',     to_jsonb(f) - 'message_id' - 'created_by' - 'conversation_id',
    'children',   coalesce((
                    select jsonb_agg(to_jsonb(c) - 'message_id' - 'created_by' - 'conversation_id')
                    from public.flights c where c.parent_flight_id = f.id
                  ), '[]'::jsonb),
    'swap',       (select jsonb_build_object('at', s.at, 'near_label', s.near_label)
                   from public.flight_swaps s where f.id in (s.flight_a, s.flight_b)),
    'from_label', (select u.home_label from public.users u where u.id = f.from_user),
    'to_label',   (select u.home_label from public.users u where u.id = f.to_user),
    'pigeon',     (select jsonb_build_object('name', p.name, 'personality', p.personality)
                   from public.pigeons p where p.id = f.pigeon_id),
    'clock',      (select to_jsonb(k) - 'updated_at' from public.clock k where k.world_id = 'main'),
    'server_now', public.server_now()
  )
  from public.flights f
  where f.id = p_flight_id
$$;

-- ---------------------------------------------------------------- function privileges
revoke all on function
  public.server_now(), public.now_virtual(text), public.is_member(uuid), public.is_flight_party(uuid),
  public.can_read_message(uuid), public.can_swap_flights(uuid, uuid),
  public.set_clock(double precision, text), public.reset_clock(text),
  public.seed_balance(), public.pigeon_deliveries(uuid), public.get_tracker(uuid)
from public, anon, authenticated;

grant execute on function
  public.server_now(), public.now_virtual(text), public.is_member(uuid), public.is_flight_party(uuid),
  public.can_read_message(uuid), public.can_swap_flights(uuid, uuid),
  public.set_clock(double precision, text), public.reset_clock(text),
  public.seed_balance(), public.pigeon_deliveries(uuid)
to authenticated;

-- The tracker works for judges who never sign in (anon key).
grant execute on function public.get_tracker(uuid), public.server_now() to anon, authenticated;
