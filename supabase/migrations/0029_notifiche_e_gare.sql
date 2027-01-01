-- Notifiche sul telefono del coach (ADR 0098), gare sul calendario, orologio (ADR 0099).
-- Da eseguire dopo 0028 e prima di pubblicare notify, intervals-sync, athlete-checks e l'app. I dati esistenti non cambiano.

-- ---------- Notifiche ----------
-- Chiavi con cui il server firma le notifiche: le crea la funzione notify alla prima richiesta. Solo service-role.
create table if not exists public.push_keys (
  id smallint primary key default 1 check (id = 1),
  public_key text not null,
  private_jwk jsonb not null,
  created_at timestamptz not null default now()
);
-- Dispositivi che le hanno accese: una riga per telefono o computer.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  -- Ultima risposta del servizio del browser; 0: non ha risposto.
  last_status integer
);
-- Cio' che e' gia' stato detto: non si ripete.
create table if not exists public.push_sent (
  key text primary key,
  sent_at timestamptz not null default now()
);

alter table public.push_keys enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_sent enable row level security;
revoke all on public.push_keys, public.push_sent from anon, authenticated;
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_keys, public.push_sent to service_role;
grant select, insert, update, delete on public.push_subscriptions to authenticated, service_role;
drop policy if exists "push_subscriptions_own" on public.push_subscriptions;
create policy "push_subscriptions_own" on public.push_subscriptions for all to authenticated
  using (private.is_coach() and user_id = (select auth.uid())) with check (private.is_coach() and user_id = (select auth.uid()));

-- Ogni mezz'ora, in punto: il riepilogo delle 7 arriva alle 7. Stessa service-role key degli altri giri, letta da Vault.
select cron.schedule(
  'notify-30min',
  '0,30 * * * *',
  $job$
  select net.http_post(
    url := 'https://lykalqkkxckzsphlnhij.supabase.co/functions/v1/notify',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'weekly_feedback_service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);

-- ---------- Gare sul calendario ----------
-- Che cosa c'e' sul calendario dell'atleta per ogni gara della scheda. Le gare restano nella scheda: cio' che manca, o e' da
-- togliere, si ricava confrontando le due cose.
create table if not exists public.race_events (
  athlete_id text not null references public.athletes(id) on delete cascade,
  -- id della gara nella scheda; per quelle scritte prima, ricavato da giorno e nome.
  race_id text not null check (length(race_id) between 1 and 80),
  name text not null,
  race_date date not null,
  remote_event_id bigint,
  remote_hash text,
  -- «error» senza evento: non si sa se e' stato creato.
  sync_state text check (sync_state in ('synced', 'error')),
  last_error text,
  -- L'evento l'ha creato l'atleta: se ne aggiornano giorno e priorita', non si toglie.
  adopted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, race_id)
);
drop trigger if exists race_events_touch on public.race_events;
create trigger race_events_touch before update on public.race_events for each row execute function private.touch_updated_at();
alter table public.race_events enable row level security;
drop policy if exists "race_events_coach" on public.race_events;
create policy "race_events_coach" on public.race_events for all to authenticated
  using (private.is_coach()) with check (private.is_coach());
grant select, insert, update, delete on public.race_events to authenticated, service_role;
revoke all on public.race_events from anon;

-- ---------- Cio' che athlete-checks legge sul calendario e sull'orologio ----------
alter table public.athlete_checks add column if not exists races_found jsonb not null default '[]'::jsonb;
alter table public.athlete_checks add column if not exists races_ignored jsonb not null default '[]'::jsonb;
-- { state: on | off | unknown, service }; null: non ancora letto.
alter table public.athlete_checks add column if not exists watch jsonb;
-- «Va bene così»: il coach sa che l'invio all'orologio e' spento.
alter table public.athlete_checks add column if not exists watch_ok boolean not null default false;
-- Sedute che Intervals.icu non e' riuscito a passare all'orologio: [{ event_id, service, message }].
alter table public.athlete_checks add column if not exists push_problems jsonb not null default '[]'::jsonb;

-- Rollback:
--   select cron.unschedule('notify-30min');
--   drop table public.push_subscriptions, public.push_sent, public.push_keys, public.race_events;
--   alter table public.athlete_checks drop column races_found, drop column races_ignored, drop column watch, drop column watch_ok, drop column push_problems;
