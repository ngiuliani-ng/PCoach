-- «Ripianifica» mirata (ADR 0081): cambia il contenuto delle sedute indicate e le settimane del piano che le
-- contengono, tutto o niente. Le sedute restano le stesse, con cronologia e collegamento a Intervals.icu.
-- Da eseguire prima di pubblicare l'app che la usa. Solo una funzione nuova: i dati esistenti non cambiano.
-- p = { athlete_id, generation_id (o null: solo i minuti, senza Claude), note,
--       items: [{ id, revision, title, objective, notes_for_athlete, duration_min, structure, primary_target, needs_review }],
--       weeks: [{ plan_id, meta }] }   -- meta: voce intera di weeks_meta, al posto di quella con la stessa week_start
create or replace function public.update_workouts(p jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_athlete text := p->>'athlete_id';
  v_items jsonb := coalesce(p->'items', '[]'::jsonb);
  v_gen public.plan_generations;
  v_matching integer;
  v_week jsonb;
begin
  if p->>'generation_id' is not null then
    select * into v_gen from public.plan_generations where id = (p->>'generation_id')::uuid for update;
    if not found then
      raise exception 'generation_not_found';
    end if;
    if v_gen.status <> 'proposed' then
      raise exception 'generation_not_proposed';
    end if;
    if v_gen.athlete_id <> v_athlete then
      raise exception 'athlete_mismatch';
    end if;
  end if;

  perform 1 from public.workouts where id in (select (x->>'id')::uuid from jsonb_array_elements(v_items) x) for update;
  -- Le sedute devono essere ancora come il coach le ha viste, da svolgere e non bloccate.
  select count(*) into v_matching
    from public.workouts w
    join jsonb_array_elements(v_items) x on w.id = (x->>'id')::uuid
   where w.revision = (x->>'revision')::integer
     and w.status in ('draft', 'approved') and w.completed_at is null and not w.locked
     and w.athlete_id = v_athlete;
  if v_matching <> jsonb_array_length(v_items) then
    raise exception 'stale_workouts';
  end if;

  update public.workouts w
     set title = coalesce(x->>'title', ''), objective = coalesce(x->>'objective', ''),
         notes_for_athlete = coalesce(x->>'notes_for_athlete', ''), duration_min = (x->>'duration_min')::numeric,
         structure = nullif(x->'structure', 'null'::jsonb), primary_target = coalesce(x->>'primary_target', w.primary_target),
         needs_review = x->>'needs_review', change_note = p->>'note'
    from jsonb_array_elements(v_items) x
   where w.id = (x->>'id')::uuid;

  for v_week in select * from jsonb_array_elements(coalesce(p->'weeks', '[]'::jsonb)) loop
    update public.training_plans t
       set weeks_meta = (
         select jsonb_agg(case when e.m->>'week_start' = v_week->'meta'->>'week_start' then v_week->'meta' else e.m end order by e.ord)
           from jsonb_array_elements(t.weeks_meta) with ordinality as e(m, ord))
     where t.id = (v_week->>'plan_id')::uuid and t.athlete_id = v_athlete
       and exists (select 1 from jsonb_array_elements(t.weeks_meta) m where m->>'week_start' = v_week->'meta'->>'week_start');
    if not found then
      raise exception 'week_not_found';
    end if;
  end loop;

  if v_gen.id is not null then
    update public.plan_generations set status = 'applied', applied_at = now() where id = v_gen.id;
  end if;
  return v_matching;
end;
$$;

revoke execute on function public.update_workouts(jsonb) from public, anon;
grant execute on function public.update_workouts(jsonb) to authenticated;

-- Rollback: drop function public.update_workouts(jsonb);
