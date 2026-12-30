-- Impronta dell'evento com'e' su Intervals.icu dopo l'invio: nome, testo, giorno e sport (ADR 0082). Distingue una
-- modifica fatta a mano da un ricalcolo di Intervals.icu, che cambia `updated` anche quando cambia solo una soglia.
-- Da eseguire prima di pubblicare intervals-sync. I dati esistenti non cambiano: le righe senza impronta la ricevono
-- alla prima anteprima in cui l'evento risulta non modificato.
alter table public.workout_sync add column if not exists remote_hash text;

-- Rollback: alter table public.workout_sync drop column remote_hash;
