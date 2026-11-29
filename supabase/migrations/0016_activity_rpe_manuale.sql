-- RPE delle sedute segnate a mano (ADR 0049): «Segna come svolta» chiede la fatica percepita e la
-- salva nella stessa colonna dell'RPE di Intervals.icu. Solo il commento della colonna cambia.
comment on column public.workouts.activity_rpe is 'RPE (1-10): inserito dall''atleta su Intervals.icu per l''attivita'' abbinata, o indicato dal coach quando segna la seduta come svolta a mano.';

-- Rollback:
--   comment on column public.workouts.activity_rpe is 'RPE (1-10) inserito dall''atleta su Intervals.icu per l''attivita'' abbinata.';
