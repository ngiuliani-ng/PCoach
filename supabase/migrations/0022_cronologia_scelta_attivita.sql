-- La scelta delle attivita' di una seduta entra nella cronologia (ADR 0069), con attivita' e minuti
-- prima e dopo. Prima si vedeva solo se cambiava completed_at, e come se fosse un abbinamento automatico.
-- Da eseguire dopo 0020. Vale per i cambi futuri: quelli gia' fatti non si ricostruiscono.

-- Attivita' che compongono la seduta e minuti svolti; null se non risulta svolta.
create or replace function private.workout_execution(w public.workouts)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when w.completed_at is not null then jsonb_build_object(
    'activity_ids', case
      when jsonb_array_length(w.activity_choice -> 'included') > 0 then w.activity_choice -> 'included'
      when w.completed_activity_id is not null then jsonb_build_array(w.completed_activity_id)
      else '[]'::jsonb
    end,
    'minutes', w.activity_minutes
  ) end;
$$;
grant execute on function private.workout_execution(public.workouts) to authenticated;

-- Come in 0004, con in piu' il ramo su activity_choice.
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

-- Rollback: rieseguire private.workouts_audit() da 0004_workouts.sql, poi
--   drop function private.workout_execution(public.workouts);
