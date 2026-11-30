-- Solo 5 e 7 zone, domini d'intensita' ricavati dai modelli di zone (ADR 0050).
-- Pulizia dei dati che il codice non legge piu' (li ignorerebbe comunque):
-- 1. i modelli a 3 zone in app_settings.zone_models;
-- 2. le soglie d'intensita' per sistema di zone in app_settings.feedback_params, anche con i nomi storici;
-- 3. eventuali schede con il sistema a 3 zone, portate a 7 (al 2026-11-30 nessuna).

update public.app_settings
set zone_models = (
  select coalesce(jsonb_object_agg(k, case when jsonb_typeof(v) = 'object' then v - '3' else v end), '{}'::jsonb)
  from jsonb_each(zone_models) as t(k, v)
)
where zone_models <> '{}'::jsonb;

update public.app_settings
set feedback_params = feedback_params - array[
  'z3_low_max', 'z3_moderate_max', 'z5_low_max', 'z5_moderate_max', 'z7_low_max', 'z7_moderate_max',
  'low_zone_max', 'moderate_zone_max'
]
where feedback_params is not null;

update public.athletes
set data = jsonb_set(data, '{physiological_thresholds,running,zone_system}', '"7-zone"')
where data #>> '{physiological_thresholds,running,zone_system}' = '3-zone';

update public.athletes
set data = jsonb_set(data, '{physiological_thresholds,cycling,zone_system}', '"7-zone"')
where data #>> '{physiological_thresholds,cycling,zone_system}' = '3-zone';

-- Rollback: i dati tolti non servono piu' al codice. Per tornare alla versione precedente basta
-- l'app di prima: senza le chiavi z*_low_max/z*_moderate_max usa i suoi valori predefiniti, e senza i
-- modelli a 3 zone i preset Seiler.
