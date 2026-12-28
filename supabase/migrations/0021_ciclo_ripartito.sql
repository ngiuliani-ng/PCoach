-- Scelta del coach «Riparti da carico 1» (ADR 0067): salvata con la generazione, perche' una proposta
-- ripresa dopo un ricaricamento abbia le stesse fasi con cui e' stata chiesta.
alter table public.plan_generations add column cycle_restart boolean not null default false;
comment on column public.plan_generations.cycle_restart is 'true se il coach ha fatto ripartire il ciclo di carico e scarico da «carico 1» invece di proseguire quello del piano attivo.';

-- Rollback:
--   alter table public.plan_generations drop column cycle_restart;
