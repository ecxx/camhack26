-- PigeonPost schema. All *_at columns hold VIRTUAL ms since epoch (bigint) unless noted.
-- Flights are INSERT-ONLY: mutable state lives in append-only side tables.

-- ---------------------------------------------------------------- users / pigeons
create table public.users (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique check (char_length(username) between 2 and 24),
  home_lat    double precision not null check (home_lat between -90 and 90),
  home_lng    double precision not null check (home_lng between -180 and 180),
  home_label  text not null default '',
  tz          text not null default 'UTC',          -- IANA name; offsets are computed with Intl
  created_at  timestamptz not null default now()
);

create table public.pigeons (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.users (id) on delete cascade,
  name            text not null default 'Pigeon',
  personality     text not null check (personality in ('lazy', 'showoff', 'loyal', 'chaotic')),
  base_speed_kmh  real not null default 80 check (base_speed_kmh > 0),
  fed_at          bigint not null,                  -- hunger is derived from this
  source          text not null default 'starter' check (source in ('starter', 'wild', 'egg', 'stray')),
  parent_id       uuid references public.pigeons (id),
  skin            text,
  egg_id          uuid unique,                      -- fk added below (eggs references pigeons)
  lure_id         uuid unique,                      -- fk added below (lures references flights)
  created_at      timestamptz not null default now()
);
create index pigeons_owner_idx on public.pigeons (owner_id);

-- ---------------------------------------------------------------- conversations / messages
create table public.conversations (
  id          uuid primary key default gen_random_uuid(),
  title       text,
  is_group    boolean not null default false,
  created_by  uuid not null default auth.uid() references public.users (id),
  created_at  timestamptz not null default now()
);

create table public.conversation_members (
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null references public.users (id) on delete cascade,
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members (user_id);

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid not null default auth.uid() references public.users (id),
  body             text not null check (char_length(body) between 1 and 280),
  reply_to         uuid references public.messages (id),
  sent_at          bigint not null,
  sender_tz        text not null default 'UTC',     -- body-clock stamp survives a change of home
  is_system        boolean not null default false   -- e.g. "please ignore my last message"
);
create index messages_conversation_idx on public.messages (conversation_id, sent_at);

-- ---------------------------------------------------------------- flights (insert-only)
create table public.flights (
  id                uuid primary key default gen_random_uuid(),
  kind              text not null check (kind in ('delivery', 'return', 'intercept', 'wild')),
  conversation_id   uuid references public.conversations (id) on delete cascade,
  message_id        uuid references public.messages (id) on delete cascade,
  parent_flight_id  uuid references public.flights (id),  -- return -> its delivery/intercept; intercept -> its target
  pigeon_id         uuid references public.pigeons (id),   -- null only for 'wild' (pigeon is created on arrival)
  from_user         uuid references public.users (id),
  to_user           uuid references public.users (id),
  created_by        uuid not null default auth.uid() references public.users (id),
  origin_lat        double precision not null,
  origin_lng        double precision not null,
  dest_lat          double precision not null,
  dest_lng          double precision not null,
  path              jsonb not null,                 -- [[lng,lat],...] (<= ~150 points)
  timeline          jsonb not null,                 -- engine Segment[]
  departs_at        bigint not null,
  arrives_at        bigint not null,                -- arrival, or the moment the pigeon was lost
  outcome           text not null check (outcome in ('delivered', 'lost')),
  payload_mult      real not null default 1,
  rain_mm           real not null default 0,
  damage            real not null default 0,
  seed              text not null,
  distance_km       real not null,
  -- 'intercept' flights only: result of the chase. caught_at null = the target escaped.
  caught_at         bigint,
  catch_km          real,
  created_at        timestamptz not null default now(),
  constraint flights_pigeon_ck check ((kind = 'wild') = (pigeon_id is null)),
  constraint flights_catch_ck check (kind = 'intercept' or (caught_at is null and catch_km is null)),
  constraint flights_time_ck check (arrives_at >= departs_at),
  -- a return/interceptor can only be created once per parent
  constraint flights_parent_kind_uq unique (parent_flight_id, kind)
);
create index flights_from_idx on public.flights (from_user);
create index flights_to_idx on public.flights (to_user);
create index flights_conversation_idx on public.flights (conversation_id);
create index flights_message_idx on public.flights (message_id);
create index flights_pigeon_idx on public.flights (pigeon_id, departs_at);

-- Read state: the recipient appends one row. Primary key makes it idempotent.
-- A return flight's "carries receipt" is derived from this row, never stored.
create table public.flight_reads (
  flight_id  uuid primary key references public.flights (id) on delete cascade,
  reader_id  uuid not null default auth.uid() references public.users (id),
  read_at    bigint not null
);

-- Mid-air gossip. Canonical pair (flight_a < flight_b), at most one swap per flight.
create table public.flight_swaps (
  flight_a    uuid not null unique references public.flights (id) on delete cascade,
  flight_b    uuid not null unique references public.flights (id) on delete cascade,
  at          bigint not null,
  near_label  text not null default '',
  primary key (flight_a, flight_b),
  constraint flight_swaps_canonical_ck check (flight_a < flight_b)
);

create table public.typing_pings (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null default auth.uid() references public.users (id),
  at               bigint not null
);
create index typing_pings_conversation_idx on public.typing_pings (conversation_id, at);

-- ---------------------------------------------------------------- economy
-- Seeds are DERIVED: sum(ceil(distance_km / 10)) over my landed return flights minus this ledger.
create table public.seed_spend (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.users (id),
  kind        text not null check (kind in ('feed', 'breadcrumbs', 'upgrade')),
  amount      integer not null check (amount > 0),
  at          bigint not null,
  created_at  timestamptz not null default now()
);
create index seed_spend_user_idx on public.seed_spend (user_id);

create table public.lures (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.users (id),
  placed_at  bigint not null,
  flight_id  uuid not null unique references public.flights (id)   -- the wild pigeon's flight
);

-- milestone = deliveries / 5; one egg per (parent, milestone), so racing clients collide harmlessly.
create table public.eggs (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null default auth.uid() references public.users (id),
  parent_pigeon_id  uuid not null references public.pigeons (id),
  milestone         integer not null check (milestone > 0),
  laid_at           bigint not null,
  hatch_at          bigint not null,
  unique (parent_pigeon_id, milestone)
);

alter table public.pigeons
  add constraint pigeons_egg_fk foreign key (egg_id) references public.eggs (id),
  add constraint pigeons_lure_fk foreign key (lure_id) references public.lures (id);

-- ---------------------------------------------------------------- clock / directors
create table public.clock (
  world_id        text primary key default 'main',
  anchor_real     bigint not null,                 -- SERVER real ms at the anchor
  anchor_virtual  bigint not null,
  mult            double precision not null default 1 check (mult > 0 and mult <= 100000),
  updated_at      timestamptz not null default now()
);

create table public.directors (
  user_id  uuid primary key references auth.users (id) on delete cascade
);

-- The default world starts at real time, 1x. Rehearse in another world_id.
insert into public.clock (world_id, anchor_real, anchor_virtual, mult)
values (
  'main',
  floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
  floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
  1
);
