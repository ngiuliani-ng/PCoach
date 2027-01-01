-- Che cosa l'atleta dice al coach (ADR 0103): come sta, che non riesce, com'e' andata. Da eseguire dopo 0031 e prima di
-- pubblicare athlete-app, athlete-checks, notify e l'app. I dati esistenti non cambiano.

-- ---------- Come stai? ----------
create table if not exists public.athlete_moods (
  athlete_id text not null references public.athletes(id) on delete cascade,
  -- Giorno dell'atleta. Nessuna riga: non ha risposto, e non vuol dire niente.
  day date not null,
  mood text not null check (mood in ('good', 'so_so', 'bad')),
  at timestamptz not null default now(),
  primary key (athlete_id, day)
);

-- ---------- Segnalazioni ----------
create table if not exists public.athlete_reports (
  id uuid primary key default gen_random_uuid(),
  athlete_id text not null references public.athletes(id) on delete cascade,
  -- Motivo e parole restano al coach, mai a Claude. athlete-checks li cancella 90 giorni dopo la fine.
  reason text check (reason in ('cannot', 'low_energy', 'ill', 'pain')),
  from_day date not null,
  to_day date not null,
  -- Un solo sport; null: tutto il giorno.
  discipline text check (discipline in ('running', 'cycling', 'swimming', 'strength')),
  -- Le sedute di quei giorni quando l'ha scritto: se il piano cambia si sa a quali si riferiva.
  workout_ids uuid[] not null default '{}',
  -- Com'erano quelle sedute per l'atleta: la risposta dice che cosa e' cambiato rispetto a qui.
  before jsonb not null default '[]',
  can_train boolean,
  words text check (length(words) between 1 and 200),
  -- Nata da «Male».
  from_mood boolean not null default false,
  state text not null default 'open' check (state in ('open', 'answered', 'withdrawn')),
  -- Che cosa ha deciso il coach, una voce per seduta (ReportAnswer in _shared/access/reports.ts), o l'assenza.
  answer jsonb,
  answered_at timestamptz,
  -- L'atleta ha letto la risposta.
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  check (to_day >= from_day)
);
create index if not exists athlete_reports_athlete on public.athlete_reports (athlete_id, to_day);

-- Quando il coach ha deciso i giorni di un'assenza. `updated_at` cambia anche con un invio o con il rientro confermato, che
-- non rispondono a una segnalazione.
alter table public.athlete_absences add column if not exists days_at timestamptz not null default now();
create or replace function private.touch_absence_days()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.days_at := now();
  return new;
end;
$$;
drop trigger if exists athlete_absences_days on public.athlete_absences;
create trigger athlete_absences_days before update on public.athlete_absences for each row
  when ((old.start_date, old.end_date, old.max_minutes) is distinct from (new.start_date, new.end_date, new.max_minutes))
  execute function private.touch_absence_days();

-- ---------- Com'e' andata ----------
create table if not exists public.session_reports (
  workout_id uuid primary key references public.workouts(id) on delete cascade,
  athlete_id text not null references public.athletes(id) on delete cascade,
  said text not null check (said in ('done', 'not_done')),
  -- Solo senza orologio: con l'attivita' valgono i suoi minuti.
  minutes integer check (minutes between 5 and 900),
  rpe smallint check (rpe between 1 and 10),
  words text check (length(words) between 1 and 200),
  at timestamptz not null default now()
);
create index if not exists session_reports_athlete on public.session_reports (athlete_id);

-- ---------- Sedute ----------
-- «L'ho fatta» senza orologio: svolta a mano, con la durata e lo sforzo dell'atleta. Se poi arriva l'attivita' vale quella,
-- finche' il coach non l'ha registrata su Intervals.icu.
alter table public.workouts add column if not exists completed_by_athlete boolean not null default false;
-- Sforzo scritto dall'atleta: vale quando Intervals.icu non ne ha uno.
alter table public.workouts add column if not exists athlete_rpe smallint check (athlete_rpe between 1 and 10);

-- Cronologia, come in 0027: la nota di «completed» dice anche quando l'ha segnata l'atleta.
create or replace function private.workouts_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_after jsonb := private.workout_content(new);
  v_before jsonb;
  v_status_event text;
begin
  if tg_op = 'INSERT' then
    insert into public.workout_events (workout_id, athlete_id, type, revision, after, note)
    values (new.id, new.athlete_id, 'created', new.revision, v_after, new.change_note);
    return null;
  end if;

  v_before := private.workout_content(old);
  if v_after is distinct from v_before then
    insert into public.workout_events (workout_id, athlete_id, type, revision, before, after, note)
    values (
      new.id, new.athlete_id,
      case when (v_after - 'planned_date') = (v_before - 'planned_date') then 'moved' else 'edited' end,
      new.revision, v_before, v_after, new.change_note
    );
  end if;

  if new.status is distinct from old.status then
    v_status_event := case new.status
      when 'approved' then 'approved'
      when 'cancelled' then 'cancelled'
      when 'superseded' then 'superseded'
      else 'restored'
    end;
    insert into public.workout_events (workout_id, athlete_id, type, revision, note)
    values (new.id, new.athlete_id, v_status_event, new.revision, new.change_note);
  end if;

  if new.plan_id is distinct from old.plan_id and old.plan_id is not null then
    insert into public.workout_events (workout_id, athlete_id, type, revision, note)
    values (new.id, new.athlete_id, 'plan_changed', new.revision, new.change_note);
  end if;
  if new.locked is distinct from old.locked then
    insert into public.workout_events (workout_id, athlete_id, type, revision)
    values (new.id, new.athlete_id, case when new.locked then 'locked' else 'unlocked' end, new.revision);
  end if;
  -- La scelta del coach ha un evento suo, che dice gia' se la seduta risulta svolta.
  if new.activity_choice is distinct from old.activity_choice then
    insert into public.workout_events (workout_id, athlete_id, type, revision, before, after)
    values (
      new.id, new.athlete_id,
      case
        when new.activity_choice is null then 'activities_automatic'
        when jsonb_array_length(new.activity_choice -> 'included') > 0 then 'activities_chosen'
        else 'activities_removed'
      end,
      new.revision, private.workout_execution(old), private.workout_execution(new)
    );
  -- Riconosciuta prima e dopo da Intervals.icu, con un'altra attivita': l'ha corretta PCoach.
  elsif old.completion_source = 'intervals' and new.completion_source = 'intervals'
    and new.completed_activity_id is distinct from old.completed_activity_id then
    insert into public.workout_events (workout_id, athlete_id, type, revision, before, after)
    values (new.id, new.athlete_id, 'activities_corrected', new.revision, private.workout_execution(old), private.workout_execution(new));
  elsif new.completed_at is distinct from old.completed_at then
    insert into public.workout_events (workout_id, athlete_id, type, revision, note)
    values (new.id, new.athlete_id, case when new.completed_at is null then 'uncompleted' else 'completed' end, new.revision,
      case when new.completed_by_athlete then 'athlete' else new.completion_source end);
  end if;

  -- Annullare o sostituire una seduta gia' su Intervals.icu non la rimuove: la segna da
  -- rimuovere, e la rimozione avviene solo quando il coach conferma "Sincronizza settimana".
  -- Una seduta svolta non si rimuove mai (l'evento e' abbinato all'attivita').
  if new.status in ('cancelled', 'superseded') and old.status in ('draft', 'approved') then
    update public.workout_sync
       set pending_delete = (remote_event_id is not null and new.completed_at is null)
     where workout_id = new.id and state in ('synced', 'error');
  elsif new.status in ('draft', 'approved') and old.status in ('cancelled', 'superseded') then
    update public.workout_sync set pending_delete = false where workout_id = new.id;
  end if;
  return null;
end;
$$;

-- ---------- Chi legge e chi scrive ----------
-- L'atleta non ha regole: scrive solo passando da athlete-app. Il coach legge tutto e risponde alle segnalazioni.
alter table public.athlete_moods enable row level security;
alter table public.athlete_reports enable row level security;
alter table public.session_reports enable row level security;
revoke all on public.athlete_moods, public.athlete_reports, public.session_reports from anon, authenticated;
grant select on public.athlete_moods, public.athlete_reports, public.session_reports to authenticated;
grant update (state, answer, answered_at) on public.athlete_reports to authenticated;
grant select, insert, update, delete on public.athlete_moods, public.athlete_reports, public.session_reports to service_role;
drop policy if exists "athlete_moods_coach" on public.athlete_moods;
create policy "athlete_moods_coach" on public.athlete_moods for select to authenticated using (private.is_coach());
drop policy if exists "athlete_reports_coach" on public.athlete_reports;
create policy "athlete_reports_coach" on public.athlete_reports for select to authenticated using (private.is_coach());
drop policy if exists "athlete_reports_answer" on public.athlete_reports;
create policy "athlete_reports_answer" on public.athlete_reports for update to authenticated using (private.is_coach()) with check (private.is_coach());
drop policy if exists "session_reports_coach" on public.session_reports;
create policy "session_reports_coach" on public.session_reports for select to authenticated using (private.is_coach());

-- Rollback: rieseguire private.workouts_audit() da 0027_un_invio_alla_volta.sql, poi
--   drop table public.session_reports, public.athlete_reports, public.athlete_moods;
--   alter table public.workouts drop column completed_by_athlete, drop column athlete_rpe;
