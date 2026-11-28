-- The clock row holds only anchors and a multiplier. Signed-out visitors (judges on the public
-- tracker, the Home page before sign-in) must read it too, or every page load logs a 401.
grant select on public.clock to anon;
create policy clock_select_anon on public.clock for select to anon using (true);
