-- Minuti decisi dal coach prima di generare (ADR 0077) e regole del carico modificabili (ADR 0078).
-- Da eseguire prima di pubblicare l'app che scrive le nuove colonne. Solo aggiunte: le righe esistenti restano valide.
alter table public.plan_generations add column if not exists targets jsonb;
comment on column public.plan_generations.targets is 'Minuti decisi dal coach: livello, sedute per disciplina, giorno del lungo, celle cambiate, rientro prudente. Null: i minuti li decide Claude.';

alter table public.app_settings add column if not exists load_rules jsonb;
comment on column public.app_settings.load_rules is 'Regole di «Minuti e carico»: tapering, settimana di gara, settimana ridotta, rientro, riscaldamento massimo. Null: valori predefiniti.';

-- Rollback:
--   alter table public.plan_generations drop column targets;
--   alter table public.app_settings drop column load_rules;
