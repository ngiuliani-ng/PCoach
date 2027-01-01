-- Accesso degli atleti (ADR 0101). Da eseguire dopo 0029 e prima di pubblicare athlete-access, intervals-sync,
-- athlete-checks, weekly-feedback e l'app. I dati esistenti non cambiano.
-- Un atleta non ha regole su nessuna tabella: legge solo cio' che restituiscono le funzioni my_*, con i campi scelti qui.

-- ---------- Chi puo' entrare ----------
create table if not exists public.athlete_access (
  athlete_id text primary key references public.athletes(id) on delete cascade,
  user_id uuid unique references auth.users(id) on delete set null,
  -- Email con cui entra: quella della scheda al momento dell'invito.
  email text,
  -- Impronta (SHA-256) del codice dell'invito: il codice sta solo nel collegamento copiato dal coach.
  invite_hash text unique check (length(invite_hash) = 64),
  invite_expires_at timestamptz,
  invited_at timestamptz,
  entered_at timestamptz,
  closed_at timestamptz,
  consent_at timestamptz,
  consent_version text,
  consent_withdrawn_at timestamptz,
  -- Minorenne: il coach ha confermato il consenso di un genitore.
  guardian_ok_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Storico dei consensi: serve a dimostrare quando e su quale testo.
create table if not exists public.athlete_consents (
  id bigint generated always as identity primary key,
  athlete_id text not null references public.athletes(id) on delete cascade,
  kind text not null check (kind in ('given', 'withdrawn')),
  version text not null,
  at timestamptz not null default now()
);
create index if not exists athlete_consents_athlete on public.athlete_consents (athlete_id, at);

drop trigger if exists athlete_access_touch on public.athlete_access;
create trigger athlete_access_touch before update on public.athlete_access for each row execute function private.touch_updated_at();

alter table public.athlete_access enable row level security;
alter table public.athlete_consents enable row level security;
revoke all on public.athlete_access, public.athlete_consents from anon, authenticated;
-- L'impronta dell'invito non si legge neanche dal coach. Scrive solo la funzione athlete-access.
grant select (athlete_id, email, invite_expires_at, invited_at, entered_at, closed_at, consent_at, consent_version, consent_withdrawn_at, guardian_ok_at)
  on public.athlete_access to authenticated;
grant select on public.athlete_consents to authenticated;
grant select, insert, update, delete on public.athlete_access, public.athlete_consents to service_role;
drop policy if exists "athlete_access_coach" on public.athlete_access;
create policy "athlete_access_coach" on public.athlete_access for select to authenticated using (private.is_coach());
drop policy if exists "athlete_consents_coach" on public.athlete_consents;
create policy "athlete_consents_coach" on public.athlete_consents for select to authenticated using (private.is_coach());

-- Eliminata la scheda sparisce anche l'utente con cui l'atleta entrava.
create or replace function private.athlete_access_drop_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.user_id is not null then delete from auth.users where id = old.user_id; end if;
  return null;
end $$;
revoke execute on function private.athlete_access_drop_user() from public, anon, authenticated;
drop trigger if exists athlete_access_drop_user on public.athlete_access;
create trigger athlete_access_drop_user after delete on public.athlete_access for each row execute function private.athlete_access_drop_user();

-- ---------- Chi tratta i dati ----------
-- Nome e contatto del coach nell'informativa: senza, non si invita.
alter table public.app_settings add column if not exists privacy_name text check (length(privacy_name) <= 120);
alter table public.app_settings add column if not exists privacy_contact text check (length(privacy_contact) <= 200);

-- ---------- Che cosa legge un atleta ----------
-- L'atleta della sessione, se il suo accesso e' aperto.
create or replace function private.my_athlete() returns text
language sql stable security definer set search_path = '' as $$
  select athlete_id from public.athlete_access where user_id = (select auth.uid()) and closed_at is null
$$;
-- Chi e' entrato. Solo i campi elencati: una chiave nuova nella scheda non esce da sola.
create or replace function private.my_role() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when private.is_coach() then jsonb_build_object('role', 'coach')
    else coalesce((
      select jsonb_build_object(
        'role', 'athlete',
        'name', a.data #>> '{identity,nome}',
        'email', x.email,
        'consent_at', x.consent_at,
        'consent_version', x.consent_version,
        'consent_withdrawn_at', x.consent_withdrawn_at,
        'privacy_name', s.privacy_name,
        'privacy_contact', s.privacy_contact)
      from public.athlete_access x
      join public.athletes a on a.id = x.athlete_id
      left join public.app_settings s on s.id = 1
      where x.athlete_id = private.my_athlete()
    ), jsonb_build_object('role', 'none'))
  end
$$;
-- Un elenco, o un elenco vuoto: una scheda vecchia puo' avere null al suo posto.
create or replace function private.json_list(v jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end $$;
-- I suoi dati, solo dopo il consenso. Mai chiave, note, metodo e testi del coach.
create or replace function private.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'identity', jsonb_strip_nulls(jsonb_build_object(
      'nome', a.data #> '{identity,nome}', 'cognome', a.data #> '{identity,cognome}', 'email', to_jsonb(x.email),
      'birth_year', a.data #> '{identity,birth_year}', 'biological_sex', a.data #> '{identity,biological_sex}', 'weight_kg', a.data #> '{identity,weight_kg}')),
    'sports', coalesce((select jsonb_agg(d -> 'sport') from jsonb_array_elements(private.json_list(a.data -> 'disciplines')) d), '[]'::jsonb),
    'races', coalesce((select jsonb_agg(jsonb_build_object('name', e -> 'name', 'date', e -> 'date', 'priority', e -> 'priority', 'discipline', e -> 'discipline') order by e ->> 'date')
      from jsonb_array_elements(private.json_list(a.data #> '{goals,target_events}')) e), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', g -> 'day', 'active', g -> 'active', 'max_duration_minutes', g -> 'max_duration_minutes'))
      from jsonb_array_elements(private.json_list(a.data #> '{constraints,days_available}')) g), '[]'::jsonb))
  from public.athlete_access x join public.athletes a on a.id = x.athlete_id
  where x.athlete_id = private.my_athlete() and x.consent_at is not null
$$;
revoke execute on function private.my_athlete(), private.my_role(), private.my_profile(), private.json_list(jsonb) from public, anon;
grant execute on function private.my_athlete(), private.my_role(), private.my_profile() to authenticated;

-- In public solo il passaggio, con i permessi di chi chiama: niente SECURITY DEFINER esposte.
create or replace function public.my_role() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.my_role() $$;
create or replace function public.my_profile() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.my_profile() $$;
revoke execute on function public.my_role(), public.my_profile() from public, anon;
grant execute on function public.my_role(), public.my_profile() to authenticated;

-- Rollback:
--   drop function public.my_role(), public.my_profile(), private.my_role(), private.my_profile(), private.my_athlete(), private.json_list(jsonb);
--   drop table public.athlete_consents, public.athlete_access;  drop function private.athlete_access_drop_user();
--   alter table public.app_settings drop column privacy_name, drop column privacy_contact;
--   Gli utenti degli atleti restano in Authentication: si tolgono da li'.
