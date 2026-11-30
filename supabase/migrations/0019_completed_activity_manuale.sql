-- Attivita' delle sedute segnate a mano (ADR 0054): PCoach registra su Intervals.icu una seduta segnata
-- come svolta a mano e salva l'id dell'attivita' creata nella stessa colonna dell'attivita' abbinata.
-- Solo il commento della colonna cambia.
comment on column public.workouts.completed_activity_id is 'Id dell''attivita'' Intervals.icu: abbinata alla seduta (completion_source intervals) o creata da PCoach per una seduta segnata come svolta a mano (manual).';

-- Rollback:
--   comment on column public.workouts.completed_activity_id is null;
