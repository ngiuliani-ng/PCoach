-- Attivita' scelte dal coach per una seduta (ADR 0066): null = abbinamento automatico.
-- included non vuoto: la seduta e' fatta di quelle attivita'. included vuoto: l'abbinamento resta
-- automatico, ma non usa quelle in excluded. Non e' contenuto della seduta: la revisione non cambia.
alter table public.workouts add column activity_choice jsonb;

alter table public.workouts add constraint workouts_activity_choice_check check (
  activity_choice is null or (
    jsonb_typeof(activity_choice) = 'object'
    and coalesce(jsonb_typeof(activity_choice -> 'included') = 'array', false)
    and coalesce(jsonb_typeof(activity_choice -> 'excluded') = 'array', false)
  )
);

comment on column public.workouts.activity_choice is 'Attivita'' Intervals.icu scelte dal coach: {included: [id], excluded: [id]}. Null: abbinamento automatico.';
comment on column public.workouts.completed_activity_id is 'Id dell''attivita'' Intervals.icu: abbinata alla seduta (completion_source intervals; la piu'' lunga se il coach ne ha scelte piu'' di una) o creata da PCoach per una seduta segnata come svolta a mano (manual).';

-- Rollback:
--   alter table public.workouts drop column activity_choice;
