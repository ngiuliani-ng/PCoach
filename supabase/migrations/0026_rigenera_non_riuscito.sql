-- «Rigenera» non riuscito (ADR 0089): torna la versione di prima, con il messaggio approvato o corretto dal coach, e la
-- prova non riuscita si toglie. Tutto o niente, nella stessa transazione.
-- Da eseguire prima di pubblicare weekly-feedback. I dati esistenti non cambiano.
--
-- Torna l'ultima versione che ha un messaggio. Restituisce il suo id, oppure null se non c'e' nulla da rimettere: la prima
-- valutazione, o una versione preparata a settimana ancora in corso e mai toccata dal
-- coach (D-08 di 0019: la sostituisce quella della settimana conclusa). Il motivo resta in `error` della riga tornata.
create or replace function public.restore_weekly_review(p_failed uuid, p_reason text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.weekly_reviews;
  v_prev public.weekly_reviews;
  v_tz text;
begin
  select * into v from public.weekly_reviews where id = p_failed for update;
  -- Riuscita, sostituita o in lavorazione altrove: non si tocca.
  if not found or v.status in ('draft', 'approved', 'superseded') or (v.locked_until is not null and v.locked_until > now()) then
    return null;
  end if;
  select * into v_prev from public.weekly_reviews
   where athlete_id = v.athlete_id and period_start = v.period_start and kind = v.kind and revision < v.revision
     and status = 'superseded' and output_text is not null
   order by revision desc limit 1
   for update;
  if not found then
    return null;
  end if;
  -- Il giorno si legge nel fuso del coach, come isEarly in pipeline.ts: a mezzanotte e mezza di lunedi' in UTC e' domenica.
  select z.name into v_tz from public.app_settings s join pg_catalog.pg_timezone_names z on z.name = s.weekly_feedback_timezone where s.id = 1;
  if v_prev.approved_at is null and v_prev.coach_text is null
     and (v_prev.created_at at time zone coalesce(v_tz, 'Europe/Rome'))::date <= v_prev.period_end then
    return null;
  end if;
  -- La prova non riuscita e quelle non riuscite prima di lei, tutte senza messaggio: il numero di versione resta libero.
  delete from public.weekly_reviews
   where athlete_id = v.athlete_id and period_start = v.period_start and kind = v.kind and revision > v_prev.revision;
  update public.weekly_reviews
     set status = case when v_prev.approved_at is not null then 'approved' else 'draft' end, error = p_reason, locked_until = null
   where id = v_prev.id;
  return v_prev.id;
end;
$$;
revoke execute on function public.restore_weekly_review(uuid, text) from public, anon;
grant execute on function public.restore_weekly_review(uuid, text) to authenticated, service_role;

-- Rollback: drop function public.restore_weekly_review(uuid, text);
