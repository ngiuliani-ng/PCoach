-- Che cosa l'atleta propone al coach, e le sue notifiche (ADR 0104). Da eseguire dopo 0032 e prima di pubblicare athlete-app,
-- athlete-access, athlete-checks, notify e l'app. I dati esistenti non cambiano.

-- ---------- Proposte ----------
-- Giorni, gare e «Da sapere»: la scheda non cambia finche' non decide il coach.
create table if not exists public.athlete_proposals (
  id uuid primary key default gen_random_uuid(),
  athlete_id text not null references public.athletes(id) on delete cascade,
  kind text not null check (kind in ('days', 'race', 'about')),
  -- La gara a cui si riferisce, con l'identificativo che ha nella scheda; di una nuova, quello che avra'.
  race_id text check (length(race_id) between 1 and 64),
  -- Che cosa chiede (ProposalValue in _shared/access/proposals.ts); null: la gara e' da togliere.
  value jsonb check (length(value::text) <= 20000),
  -- Com'era nella scheda quando l'ha scritta; null: una gara nuova.
  was jsonb,
  state text not null default 'open' check (state in ('open', 'accepted', 'refused', 'withdrawn')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  -- L'atleta ha letto la risposta.
  seen_at timestamptz,
  check ((kind = 'race') = (race_id is not null)),
  check (kind = 'race' or value is not null),
  check (value is not null or was is not null)
);
create index if not exists athlete_proposals_athlete on public.athlete_proposals (athlete_id, state);
-- Aperta ce n'e' una sola per cosa.
create unique index if not exists athlete_proposals_once on public.athlete_proposals (athlete_id, kind, coalesce(race_id, '')) where state = 'open';

-- L'atleta non ha regole: scrive solo passando da athlete-app. Il coach legge tutto e dice si' o no.
alter table public.athlete_proposals enable row level security;
revoke all on public.athlete_proposals from anon, authenticated;
grant select on public.athlete_proposals to authenticated;
grant update (state, answered_at) on public.athlete_proposals to authenticated;
grant select, insert, update, delete on public.athlete_proposals to service_role;
drop policy if exists "athlete_proposals_coach" on public.athlete_proposals;
create policy "athlete_proposals_coach" on public.athlete_proposals for select to authenticated using (private.is_coach());
drop policy if exists "athlete_proposals_answer" on public.athlete_proposals;
create policy "athlete_proposals_answer" on public.athlete_proposals for update to authenticated using (private.is_coach()) with check (private.is_coach());

-- Una proposta nuova prende il posto di quella aperta per la stessa cosa, o nessuna delle due cose succede. Spedita due volte
-- resta una. `p_same`: la scheda e' gia' come la vuole, quindi cade solo quella di prima. Solo per athlete-app.
create or replace function public.put_proposal(p_id uuid, p_athlete text, p_kind text, p_race text, p_value jsonb, p_was jsonb, p_same boolean) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  -- Due telefoni insieme: uno alla volta.
  perform pg_advisory_xact_lock(hashtextextended('athlete_proposals:' || p_athlete, 0));
  if exists (select 1 from public.athlete_proposals where id = p_id) then return; end if;
  update public.athlete_proposals set state = 'withdrawn'
   where athlete_id = p_athlete and kind = p_kind and race_id is not distinct from p_race and state = 'open';
  if p_same then return; end if;
  -- Il null di JSON e' «la gara e' da togliere», come il null della colonna.
  insert into public.athlete_proposals (id, athlete_id, kind, race_id, value, was)
  values (p_id, p_athlete, p_kind, p_race, nullif(p_value, 'null'::jsonb), nullif(p_was, 'null'::jsonb));
end $$;
revoke execute on function public.put_proposal(uuid, text, text, text, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.put_proposal(uuid, text, text, text, jsonb, jsonb, boolean) to service_role;

-- ---------- Notifiche all'atleta ----------
-- Di chi e' il dispositivo: null il coach, altrimenti l'atleta. Lo decide il database, non chi scrive.
alter table public.push_subscriptions add column if not exists athlete_id text default private.my_athlete() references public.athletes(id) on delete cascade;
drop policy if exists "push_subscriptions_own" on public.push_subscriptions;
create policy "push_subscriptions_own" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid()) and (private.is_coach() or athlete_id = private.my_athlete()))
  with check (user_id = (select auth.uid()) and ((private.is_coach() and athlete_id is null) or athlete_id = private.my_athlete()));

-- Che cosa un atleta sa gia', per dirgli solo cio' che cambia (Known in _shared/push/athleteNotices.ts). Una riga solo per chi
-- ha le notifiche accese. La scrive e la legge soltanto notify.
create table if not exists public.push_athletes (
  athlete_id text primary key references public.athletes(id) on delete cascade,
  known jsonb not null,
  at timestamptz not null default now()
);
alter table public.push_athletes enable row level security;
revoke all on public.push_athletes from anon, authenticated;
grant select, insert, update, delete on public.push_athletes to service_role;

-- notify aspetta il giro dopo se il coach sta inviando il piano.
grant select on public.send_locks to service_role;

-- Al coach solo chi le ha accese, non i dispositivi.
create or replace function private.notified_athletes() returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct s.athlete_id from public.push_subscriptions s join public.athlete_access a on a.athlete_id = s.athlete_id
   where private.is_coach() and a.closed_at is null and a.consent_at is not null and a.consent_withdrawn_at is null
$$;
revoke execute on function private.notified_athletes() from public, anon;
grant execute on function private.notified_athletes() to authenticated;
create or replace function public.notified_athletes() returns setof text
language sql stable security invoker set search_path = '' as $$ select private.notified_athletes() $$;
revoke execute on function public.notified_athletes() from public, anon;
grant execute on function public.notified_athletes() to authenticated;

-- ---------- Che cosa legge un atleta ----------
-- I suoi dati arrivano da athlete-app, insieme a cio' che ha proposto: una strada sola.
drop function if exists public.my_profile();
drop function if exists private.my_profile();
drop function if exists private.json_list(jsonb);

-- Rollback: rieseguire private.json_list, private.my_profile e public.my_profile da 0030_accesso_atleti.sql, la regola
-- push_subscriptions_own da 0029_notifiche_e_gare.sql, poi
--   drop function public.notified_athletes(), private.notified_athletes();
--   delete from public.push_subscriptions where athlete_id is not null;  alter table public.push_subscriptions drop column athlete_id;
--   drop function public.put_proposal(uuid, text, text, text, jsonb, jsonb, boolean);
--   drop table public.push_athletes, public.athlete_proposals;
