-- Starting seeds: each user starts with 16 seeds, not 0.
-- The balance stays derived. The 16 is a constant in the formula, so it applies to all users
-- (also to the existing users), and a re-seed (scripts/seed.ts) does not remove it.
-- Keep the same as STARTING_SEEDS in src/api/contract.ts.
create or replace function public.seed_balance() returns integer
language sql stable
as $$
  select (
    16
    + coalesce((
      select sum(ceil(f.distance_km / 10.0))
      from public.flights f
      where f.kind = 'return' and f.to_user = auth.uid() and f.arrives_at <= public.now_virtual()
    ), 0)
    + coalesce((select sum(g.amount) from public.seed_grants g where g.user_id = auth.uid()), 0)
    - coalesce((select sum(s.amount) from public.seed_spend s where s.user_id = auth.uid()), 0)
  )::integer
$$;
