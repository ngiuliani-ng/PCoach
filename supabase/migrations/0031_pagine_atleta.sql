-- Pagine dell'atleta (ADR 0102): quando l'atleta apre PCoach il server rilegge le sue attivita' da Intervals.icu, e questa
-- data dice quando l'ha fatto l'ultima volta, per non rifarlo a ogni tocco. La scrive solo athlete-app.
alter table public.athlete_access add column if not exists activities_read_at timestamptz;
comment on column public.athlete_access.activities_read_at is 'Ultima rilettura delle attivita'' chiesta aprendo PCoach dall''atleta: al massimo una ogni pochi minuti.';

-- Le funzioni segnano svolte le sedute con la service role, e i trigger di `workouts` chiamano funzioni dello schema private
-- con il ruolo di chi scrive. Senza questo permesso ogni scrittura era rifiutata: succedeva anche al giro automatico del
-- feedback. Lo schema non e' esposto dall'API.
grant usage on schema private to service_role;
grant execute on function private.workout_content(public.workouts), private.workout_execution(public.workouts) to service_role;

-- Rollback: revoke usage on schema private from service_role; alter table public.athlete_access drop column activities_read_at;
