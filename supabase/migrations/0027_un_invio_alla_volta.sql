-- Un invio alla volta per atleta (ADR 0090) e correzioni dell'attivita' nella cronologia.
-- Da eseguire dopo 0026 e prima di pubblicare intervals-sync. I dati esistenti non cambiano.

-- ---------- Un invio alla volta ----------
-- Chi sta inviando le sedute di un atleta a Intervals.icu, e fino a quando. Si rinnova a ogni seduta e scade da solo: una
-- pagina chiusa a meta' non lascia l'atleta bloccato.
create table if not exists public.send_locks (
  athlete_id text primary key references public.athletes(id) on delete cascade,
  holder uuid not null,
  until timestamptz not null
);
alter table public.send_locks enable row level security;
drop policy if exists "send_locks_coach" on public.send_locks;
create policy "send_locks_coach" on public.send_locks for all to authenticated
  using (private.is_coach()) with check (private.is_coach());

grant select, insert, update, delete on public.send_locks to authenticated;
revoke all on public.send_locks from anon;

-- true: il blocco e' di chi lo chiede (nuovo, rinnovato, o preso da uno scaduto). In una sola istruzione: due richieste
-- nello stesso momento non lo ottengono entrambe.
create or replace function public.take_send_lock(p_athlete text, p_holder uuid, p_seconds integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.send_locks as l (athlete_id, holder, until)
  values (p_athlete, p_holder, now() + make_interval(secs => p_seconds))
  on conflict (athlete_id) do update set holder = excluded.holder, until = excluded.until
   where l.holder = excluded.holder or l.until <= now();
  return found;
end;
$$;
revoke execute on function public.take_send_lock(text, uuid, integer) from public, anon;
grant execute on function public.take_send_lock(text, uuid, integer) to authenticated;

-- ---------- Cronologia: attivita' corretta da sola ----------
-- Come in 0022, con in piu' il ramo «activities_corrected»: PCoach ha riconosciuto l'attivita' giusta al posto di un'altra.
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
    values (new.id, new.athlete_id, case when new.completed_at is null then 'uncompleted' else 'completed' end, new.revision, new.completion_source);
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

-- Rollback: rieseguire private.workouts_audit() da 0022_cronologia_scelta_attivita.sql, poi
--   drop function public.take_send_lock(text, uuid, integer);
--   drop table public.send_locks;
