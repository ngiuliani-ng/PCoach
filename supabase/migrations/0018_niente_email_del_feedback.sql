-- Niente email del feedback settimanale (ADR 0052): il messaggio approvato lo consegna il coach.
-- Si tolgono l'impostazione dell'invio e lo stato di consegna delle valutazioni (al 2026-11-30
-- l'invio non era mai stato attivo: nessuna valutazione inviata).

drop index if exists public.weekly_reviews_work;
create index if not exists weekly_reviews_work on public.weekly_reviews (status) where status in ('pending', 'analyzed');

alter table public.weekly_reviews
  drop column if exists delivery_status,
  drop column if exists delivery_attempts,
  drop column if exists delivery_error,
  drop column if exists delivered_at;

alter table public.app_settings drop column if exists weekly_feedback_email_enabled;
