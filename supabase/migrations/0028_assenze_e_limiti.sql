-- Assenze e limiti (ADR 0097): quando un atleta non si allena, o che cosa deve evitare, sempre con una scadenza.
-- Da eseguire dopo 0027 e prima di pubblicare intervals-sync, athlete-checks, weekly-feedback e l'app. I dati esistenti non cambiano.

-- ---------- Assenze ----------
-- Tabelle e non la scheda: il server le legge e le confronta, e salvarne una non si scontra con una scheda aperta altrove.
create table if not exists public.athlete_absences (
  id uuid primary key default gen_random_uuid(),
  athlete_id text not null references public.athletes(id) on delete cascade,
  -- Serve solo al rientro e resta al coach. athlete-checks lo cancella 90 giorni dopo la fine: da li' in poi e' null.
  kind text check (kind in ('away', 'illness', 'injury')),
  start_date date not null,
  end_date date not null,
  -- Minuti al giorno; null: non si allena.
  max_minutes integer check (max_minutes between 10 and 600),
  -- Il coach ha confermato il rientro.
  return_checked_at timestamptz,
  -- Evento «Assente» su Intervals.icu. sync_state null: mai inviato; «error» senza id: non si sa se e' stato creato, e
  -- remote_hash dice in quali giorni cercarlo.
  remote_event_id bigint,
  remote_hash text,
  sync_state text check (sync_state in ('synced', 'error')),
  last_error text,
  -- L'evento l'ha creato l'atleta e il coach l'ha aggiunto: se ne aggiornano le date, non si toglie.
  adopted boolean not null default false,
  -- Tolta dal coach, ma l'evento e' ancora sul calendario dell'atleta: la riga resta finche' non si toglie anche quello.
  pending_delete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create unique index if not exists athlete_absences_once on public.athlete_absences (athlete_id, start_date, end_date) where not pending_delete;

-- ---------- Limiti ----------
create table if not exists public.athlete_limits (
  id uuid primary key default gen_random_uuid(),
  athlete_id text not null references public.athletes(id) on delete cascade,
  disciplines text[] not null check (cardinality(disciplines) > 0 and disciplines <@ array['running', 'cycling', 'swimming', 'strength']),
  -- Che cosa evitare, mai il motivo; null: tutto lo sport.
  avoid text check (length(avoid) between 1 and 80),
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists athlete_limits_athlete on public.athlete_limits (athlete_id);

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists athlete_absences_touch on public.athlete_absences;
create trigger athlete_absences_touch before update on public.athlete_absences for each row execute function private.touch_updated_at();
drop trigger if exists athlete_limits_touch on public.athlete_limits;
create trigger athlete_limits_touch before update on public.athlete_limits for each row execute function private.touch_updated_at();

alter table public.athlete_absences enable row level security;
alter table public.athlete_limits enable row level security;
drop policy if exists "athlete_absences_coach" on public.athlete_absences;
create policy "athlete_absences_coach" on public.athlete_absences for all to authenticated
  using (private.is_coach()) with check (private.is_coach());
drop policy if exists "athlete_limits_coach" on public.athlete_limits;
create policy "athlete_limits_coach" on public.athlete_limits for all to authenticated
  using (private.is_coach()) with check (private.is_coach());
grant select, insert, update, delete on public.athlete_absences, public.athlete_limits to authenticated, service_role;
revoke all on public.athlete_absences, public.athlete_limits from anon;

-- Assenza o limite per cui il coach ha deciso la seduta: tolta serve a «Rimetti», tenuta o accorciata dice che conta anche se
-- quel giorno l'atleta e' assente. Senza chiave esterna, perche' puo' essere l'una o l'altro, e resta nello storico anche dopo.
alter table public.workouts add column if not exists absence_id uuid;

-- Assenze scritte dall'atleta su Intervals.icu, lette da athlete-checks, e quelle che il coach ha scelto di ignorare.
alter table public.athlete_checks add column if not exists absences_found jsonb not null default '[]'::jsonb;
alter table public.athlete_checks add column if not exists absences_ignored jsonb not null default '[]'::jsonb;

-- ---------- Salvare un'assenza con le sue sedute ----------
-- Tutto o niente: un'assenza senza le sue sedute, o il contrario, non deve esistere.
-- p = { athlete_id, note, create (true: e' nuova), remove (true: si toglie),
--       absence: { id, kind, start_date, end_date, max_minutes, remote_event_id (solo se e' dell'atleta) } oppure limit: { id, disciplines, avoid, start_date, end_date },
--       items: [{ id, revision, was (lo stato che il coach ha visto), status, planned_date, slot, title, objective, notes_for_athlete, duration_min, structure,
--                 primary_target, needs_review, absence_id }] }
create or replace function public.save_absence(p jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_athlete text := p->>'athlete_id';
  v_items jsonb := coalesce(p->'items', '[]'::jsonb);
  v_remove boolean := coalesce((p->>'remove')::boolean, false);
  v_create boolean := coalesce((p->>'create')::boolean, false);
  v_event bigint;
  v_absence jsonb := nullif(p->'absence', 'null'::jsonb);
  v_limit jsonb := nullif(p->'limit', 'null'::jsonb);
  v_matching integer;
begin
  if (v_absence is null) = (v_limit is null) then
    raise exception 'absence_or_limit';
  end if;

  perform 1 from public.workouts where id in (select (x->>'id')::uuid from jsonb_array_elements(v_items) x) for update;
  -- Le sedute devono essere ancora come il coach le ha viste, e non svolte. Quelle annullate si possono rimettere. Lo stato si
  -- confronta a parte: cambiarlo non aumenta la revisione.
  select count(*) into v_matching
    from public.workouts w
    join jsonb_array_elements(v_items) x on w.id = (x->>'id')::uuid
   where w.revision = (x->>'revision')::integer and w.status = x->>'was' and w.status in ('draft', 'approved', 'cancelled')
     and w.completed_at is null and w.athlete_id = v_athlete;
  if v_matching <> jsonb_array_length(v_items) then
    raise exception 'stale_workouts';
  end if;

  if v_absence is not null and v_remove then
    -- Con l'evento ancora sul calendario, o forse creato, la riga resta, segnata da togliere.
    update public.athlete_absences set pending_delete = true
     where id = (v_absence->>'id')::uuid and athlete_id = v_athlete and not adopted and (remote_event_id is not null or sync_state = 'error');
    if not found then
      delete from public.athlete_absences where id = (v_absence->>'id')::uuid and athlete_id = v_athlete returning remote_event_id into v_event;
      -- L'evento era dell'atleta e resta sul suo calendario: non si chiede di nuovo.
      if v_event is not null then
        update public.athlete_checks set absences_ignored = absences_ignored || to_jsonb(v_event)
         where athlete_id = v_athlete and not absences_ignored @> to_jsonb(v_event);
      end if;
    end if;
  elsif v_absence is not null then
    if v_create then
      insert into public.athlete_absences (id, athlete_id, kind, start_date, end_date, max_minutes, remote_event_id, adopted)
      values ((v_absence->>'id')::uuid, v_athlete, v_absence->>'kind', (v_absence->>'start_date')::date,
              (v_absence->>'end_date')::date, (v_absence->>'max_minutes')::integer,
              (v_absence->>'remote_event_id')::bigint, v_absence->>'remote_event_id' is not null)
      returning remote_event_id into v_event;
    else
      -- Tolta da un'altra finestra: non rinasce.
      update public.athlete_absences
         set kind = v_absence->>'kind', start_date = (v_absence->>'start_date')::date, end_date = (v_absence->>'end_date')::date,
             max_minutes = (v_absence->>'max_minutes')::integer,
             return_checked_at = case when end_date = (v_absence->>'end_date')::date then return_checked_at end
       where id = (v_absence->>'id')::uuid and athlete_id = v_athlete and not pending_delete
      returning case when adopted then remote_event_id end into v_event;
      if not found then
        raise exception 'absence_not_found';
      end if;
    end if;
    -- Decisa: non e' piu' fra quelle da aggiungere.
    if v_event is not null then
      update public.athlete_checks
         set absences_found = coalesce((select jsonb_agg(f) from jsonb_array_elements(absences_found) f where (f->>'id')::bigint <> v_event), '[]'::jsonb)
       where athlete_id = v_athlete;
    end if;
  elsif v_remove then
    delete from public.athlete_limits where id = (v_limit->>'id')::uuid and athlete_id = v_athlete;
  else
    if v_create then
      insert into public.athlete_limits (id, athlete_id, disciplines, avoid, start_date, end_date)
      values ((v_limit->>'id')::uuid, v_athlete, array(select jsonb_array_elements_text(v_limit->'disciplines')),
              nullif(trim(v_limit->>'avoid'), ''), (v_limit->>'start_date')::date, (v_limit->>'end_date')::date);
    else
      update public.athlete_limits
         set disciplines = array(select jsonb_array_elements_text(v_limit->'disciplines')), avoid = nullif(trim(v_limit->>'avoid'), ''),
             start_date = (v_limit->>'start_date')::date, end_date = (v_limit->>'end_date')::date
       where id = (v_limit->>'id')::uuid and athlete_id = v_athlete;
      if not found then
        raise exception 'limit_not_found';
      end if;
    end if;
  end if;

  update public.workouts w
     set status = x->>'status', planned_date = (x->>'planned_date')::date, slot = (x->>'slot')::smallint,
         title = coalesce(x->>'title', ''), objective = coalesce(x->>'objective', ''),
         notes_for_athlete = coalesce(x->>'notes_for_athlete', ''), duration_min = (x->>'duration_min')::numeric,
         structure = nullif(x->'structure', 'null'::jsonb), primary_target = coalesce(x->>'primary_target', w.primary_target),
         needs_review = x->>'needs_review', absence_id = (x->>'absence_id')::uuid, change_note = p->>'note'
    from jsonb_array_elements(v_items) x
   where w.id = (x->>'id')::uuid;
  return v_matching;
end;
$$;
revoke execute on function public.save_absence(jsonb) from public, anon;
grant execute on function public.save_absence(jsonb) to authenticated;

-- Rollback:
--   drop function public.save_absence(jsonb);
--   alter table public.workouts drop column absence_id;
--   alter table public.athlete_checks drop column absences_found, drop column absences_ignored;
--   drop table public.athlete_limits, public.athlete_absences;
--   drop function private.touch_updated_at();
