-- Realtime: postgres_changes only fires for tables in this publication.
-- Never DELETE rows (DELETE events are not RLS-filtered). Clients must refetch on (re)subscribe.
alter publication supabase_realtime add table
  public.flights,
  public.messages,
  public.clock,
  public.typing_pings,
  public.flight_reads,
  public.flight_swaps,
  public.lures,
  public.eggs;
