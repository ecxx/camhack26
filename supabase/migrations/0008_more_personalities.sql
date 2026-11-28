-- Two new personalities: 'fussy' (hates rain, ignores hawks) and 'disorganised' (a bit faster, takes wrong turns).
-- The engine modifiers are in src/engine/personality.ts. Existing pigeons keep their stored personality.

-- Drop the old check on pigeons.personality, whatever its name.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.pigeons'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%personality%'
  loop
    execute format('alter table public.pigeons drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.pigeons
  add constraint pigeons_personality_check
  check (personality in ('lazy', 'showoff', 'loyal', 'chaotic', 'fussy', 'disorganised'));
