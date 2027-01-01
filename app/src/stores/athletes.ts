// Store Pinia per la gestione degli atleti: elenco, CRUD, stato "modifiche non salvate".
// Fase 3: il polling aggiorna solo l'elenco, mai la scheda in editing (vedi openAthlete/
// loadAthletesFromSupabase); la versione di riga (updated_at, timestamptz) e' usata sia
// per rilevare dati più recenti sul server sia come controllo di concorrenza al salvataggio.
import { defineStore } from "pinia";
import { supabase, configured } from "../services/supabase";
import { downloadJson } from "../services/download";
import { blankProfile, fullName, todayISO } from "../constants";
import { hasNewerRemoteVersion, sameVersion, snapshotForCompare } from "../composables/useDirtyState";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { paceContextOf, type PaceContext } from "@shared/workouts/thresholds.ts";
import { useSettingsStore } from "./settings";
import { zoneScalesOf, type ZoneScales } from "../domain/zoneTargets";
import { dropEmptyNumbers, sortDatedLists, takeOwnFields } from "../domain/athlete";

const UNREAD = "Non riesco a leggere gli atleti: controlla la connessione e riprova.";
const NOT_SAVED = "Scheda non salvata: il server non ha risposto. Le modifiche restano qui: riprova a salvare.";

type LoadMetricsLog = AthleteTrainingProfile["training_status"]["load_metrics_log"];

function generateAthleteId(existingIds: string[]): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let id: string;
  do {
    id = Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (existingIds.includes(id));
  return id;
}

/** Cambia a ogni «Esci»: una lettura di prima non vale piu'. */
let session = 0;
/** Cambia a ogni scrittura: una lettura dell'elenco partita prima e arrivata dopo riporterebbe i dati vecchi. */
let writes = 0;
export interface SaveResult {
  ok: boolean;
  message: string;
  /** Che cosa ha cambiato questo salvataggio; manca se la scritta non e' sua (un «Salva» ripetuto). `before` manca per un atleta nuovo. */
  saved?: { id: string; before?: AthleteTrainingProfile; after: AthleteTrainingProfile };
}
/** Salvataggio in corso e di quale scheda: un secondo «Salva» aspetta, invece di mandarne un altro con la versione vecchia. */
let saving: { id: string; done: Promise<SaveResult> } | null = null;
/** I «Salva» di una scheda rimasti senza risposta: uno puo' essere riuscito. `before`: com'era prima del primo, manca per un atleta nuovo. */
interface Attempt { version: string; sent: AthleteTrainingProfile }
export interface Unanswered { id: string; attempts: Attempt[]; before?: AthleteTrainingProfile }

const arrivedOf = (u: Unanswered, version: string | null | undefined) => u.attempts.find((a) => sameVersion(version, a.version));

export const useAthletesStore = defineStore("athletes", {
  state: () => ({
    athletes: {} as Record<string, AthleteTrainingProfile>,
    rowVersions: {} as Record<string, string>,
    currentId: null as string | null,
    currentProfile: null as AthleteTrainingProfile | null,
    baselineSnapshot: null as string | null,
    currentBaseVersion: null as string | null,
    unanswered: null as Unanswered | null,
    /** La versione scritta dall'ultimo «Salva» di questa pagina: le altre vengono da un altro dispositivo, o dall'atleta. */
    savedHere: "",
    dbAvailable: false,
    /** Elenco letto almeno una volta (o Supabase non configurato): serve a distinguere "scheda inesistente" da "non ancora caricata". */
    loaded: false,
    /** Prima lettura dell'elenco non riuscita: non vuol dire «nessun atleta» (ADR 0088). */
    loadError: "",
    /**
     * Salvataggi rifiutati per il nome mancante sulla scheda aperta (audit A-06): l'editor apre Identita' e
     * porta il focus sul campo a ogni nuovo tentativo; torna a 0 aprendo un'altra scheda.
     */
    nameRequiredAttempts: 0,
    /** Salvataggi rifiutati per un valore da correggere: la pagina apre la parte giusta a ogni nuovo tentativo. */
    rejected: { path: "", attempts: 0 },
    pollHandle: null as ReturnType<typeof setInterval> | null
  }),
  getters: {
    sortedList(state): { id: string; name: string }[] {
      return Object.entries(state.athletes)
        .map(([id, p]) => ({ id, name: fullName(p.identity) || "(senza nome)" }))
        .sort((a, b) => a.name.localeCompare(b.name, "it"));
    },
    isDirty(state): boolean {
      if (!state.currentProfile || state.baselineSnapshot === null) return false;
      // Sul server puo' esserci altro anche se qui e' tornato tutto com'era: resta da salvare.
      if (state.unanswered && state.unanswered.id === state.currentProfile.meta.athlete_id) return true;
      return snapshotForCompare(state.currentProfile) !== state.baselineSnapshot;
    },
    /** Scale di passo di ogni atleta (soglie salvate e modelli di zone), per stimare la durata
     * degli step a distanza come Intervals.icu (ADR 0030). */
    paceContexts(state): Record<string, PaceContext> {
      const models = useSettingsStore().savedZoneModels;
      return Object.fromEntries(Object.entries(state.athletes).map(([id, p]) => [id, paceContextOf(p.physiological_thresholds, models)]));
    },
    /** Soglie valide in un giorno e limiti delle zone di un atleta, per mostrare le zone in watt e
     * passo (ADR 0047). */
    zoneScalesAt(state): (athleteId: string, day: string | null) => ZoneScales | null {
      const models = useSettingsStore().savedZoneModels;
      return (athleteId, day) => {
        const p = state.athletes[athleteId];
        return p ? zoneScalesOf(p.physiological_thresholds, models, day) : null;
      };
    },
    hasRemoteUpdate(state): boolean {
      return hasNewerRemoteVersion(state.currentId, state.rowVersions, state.currentBaseVersion);
    }
  },
  actions: {
    async loadAthletesFromSupabase() {
      if (!supabase) return;
      const mine = session;
      const wrote = writes;
      const { data, error } = await supabase.from("athletes").select("id, data, updated_at");
      if (mine !== session) return; // nel frattempo si e' usciti: i dati non tornano in memoria
      if (!error && this.loaded && wrote !== writes) return; // nel frattempo si e' scritto: rilegge il prossimo giro
      if (error) {
        if (!this.loaded) this.loadError = UNREAD;
        return;
      }
      this.loadError = "";
      const map: Record<string, AthleteTrainingProfile> = {};
      const versions: Record<string, string> = {};
      (data || []).forEach((row: { id: string; data: AthleteTrainingProfile; updated_at: string }) => {
        map[row.id] = row.data;
        versions[row.id] = row.updated_at;
      });
      const before = this.currentId ? this.athletes[this.currentId] : undefined, version = this.rowVersions[this.currentId ?? ""];
      this.athletes = map;
      this.rowVersions = versions;
      if (before) this.absorbOwn(before, version);
      // La versione nuova e' quella di un «Salva» rimasto senza risposta: non l'ha scritta un altro.
      if (this.unanswered && this.currentId === this.unanswered.id && arrivedOf(this.unanswered, versions[this.currentId])) this.currentBaseVersion = versions[this.currentId];
      this.loaded = true;
      if (this.currentId && !map[this.currentId]) this.closeEditor();
    },
    /**
     * L'atleta ha scritto nome, email, eta' o peso mentre la scheda era aperta: le modifiche del coach restano da salvare.
     * `before` e `version`: la scheda salvata di prima. Con «Rimetti» quella aperta puo' partire da una piu' vecchia: allora
     * resta «modificata altrove», o salvandola si coprirebbe cio' che ha scritto un altro.
     */
    absorbOwn(before: AthleteTrainingProfile, version: string | undefined) {
      const after = this.athletes[this.currentId ?? ""];
      if (!this.hasRemoteUpdate || !this.currentProfile || !after || !sameVersion(this.currentBaseVersion, version)) return;
      const [was, now] = [before, after].map((x) => { const copy = JSON.parse(JSON.stringify(x)) as AthleteTrainingProfile; sortDatedLists(copy); return copy; });
      if (snapshotForCompare(was) !== this.baselineSnapshot || !takeOwnFields(this.currentProfile, was, now, snapshotForCompare)) return;
      this.baselineSnapshot = snapshotForCompare(now);
      this.currentBaseVersion = this.rowVersions[this.currentId!];
    },
    startPolling() {
      if (this.pollHandle) return;
      this.pollHandle = setInterval(() => {
        this.loadAthletesFromSupabase().catch(() => {});
      }, 15000);
    },
    stopPolling() {
      if (this.pollHandle) clearInterval(this.pollHandle);
      this.pollHandle = null;
    },
    /** «Esci»: via i dati dalla memoria, anche quelli di una lettura gia' partita. */
    forget() {
      session++;
      this.stopPolling();
      this.$reset();
    },
    async init() {
      this.dbAvailable = false;
      if (!configured || !supabase) {
        this.loaded = true;
        return;
      }
      try {
        const mine = session;
        await this.loadAthletesFromSupabase();
        if (mine !== session) return;
        this.dbAvailable = true;
        this.startPolling();
      } catch {
        this.dbAvailable = false;
      }
    },
    openAthlete(id: string) {
      const profile = this.athletes[id];
      if (!profile) return;
      this.unanswered = null;
      this.currentId = id;
      this.currentProfile = JSON.parse(JSON.stringify(profile));
      // Gare e rilevazioni in ordine di data prima della fotografia: l'ordinamento non conta come modifica.
      sortDatedLists(this.currentProfile!);
      this.baselineSnapshot = snapshotForCompare(this.currentProfile!);
      this.currentBaseVersion = this.rowVersions[id] ?? null;
      this.nameRequiredAttempts = 0;
    },
    // Ricarica la scheda aperta con i dati più recenti già noti al polling della lista
    // (nessuna richiesta aggiuntiva: this.athletes è già allineato al DB ad ogni poll).
    // Chiamata da "Ricarica i dati più recenti"; chi la invoca è responsabile di chiedere
    // conferma se ci sono modifiche locali non salvate.
    reloadCurrentFromRemote() {
      if (this.currentId) this.openAthlete(this.currentId);
    },
    newAthlete() {
      this.currentId = null;
      this.currentProfile = blankProfile();
      this.baselineSnapshot = snapshotForCompare(this.currentProfile);
      this.currentBaseVersion = null;
      this.unanswered = null;
      this.nameRequiredAttempts = 0;
    },
    closeEditor() {
      this.currentId = null;
      this.currentProfile = null;
      this.baselineSnapshot = null;
      this.currentBaseVersion = null;
      this.unanswered = null;
    },
    /** Scarta le modifiche non salvate: la scheda torna all'ultima versione salvata, la bozza si chiude. */
    discardChanges() {
      if (this.currentId && this.athletes[this.currentId]) this.openAthlete(this.currentId);
      else this.closeEditor();
    },
    /** Esito positivo di un salvataggio: nell'elenco va cio' che e' stato mandato. Quello che si e' scritto nel frattempo resta da salvare. */
    commitSaved(id: string, version: string, sent: AthleteTrainingProfile) {
      writes++;
      if (this.unanswered?.id === id) this.unanswered = null;
      this.athletes[id] = sent;
      this.rowVersions[id] = this.savedHere = version;
      // Nel frattempo si e' aperta un'altra scheda, o si e' usciti: resta cosi'.
      if (!this.currentProfile || this.currentProfile.meta.athlete_id !== id) return;
      sortDatedLists(this.currentProfile);
      this.currentId = id;
      this.currentBaseVersion = version;
      this.baselineSnapshot = snapshotForCompare(sent);
    },
    /** Un salvataggio alla volta. Chi salva mentre un altro e' in corso lo aspetta, poi scrive cio' che resta. */
    async saveCurrent(): Promise<SaveResult> {
      const running = saving;
      if (running) {
        const { ok, message } = await running.done;
        if (this.currentProfile?.meta.athlete_id === running.id && (!ok || !this.isDirty)) return { ok, message };
        return this.saveCurrent();
      }
      const done = this.writeCurrent().finally(() => { saving = null; });
      // L'id di un atleta nuovo lo assegna writeCurrent, prima di aspettare il server.
      saving = { id: this.currentProfile?.meta.athlete_id ?? "", done };
      return done;
    },
    /** Quale dei «Salva» senza risposta c'e' sul server: undefined nessuno, null se non si riesce a leggere. */
    async arrived(u: Unanswered): Promise<Attempt | undefined | null> {
      const { data, error } = await supabase!.from("athletes").select("updated_at").eq("id", u.id).maybeSingle();
      return error ? null : arrivedOf(u, (data as { updated_at: string } | null)?.updated_at);
    },
    async writeCurrent(again = false): Promise<SaveResult> {
      const profile = this.currentProfile;
      if (!profile) return { ok: false, message: "Nessuna scheda aperta." };
      if (!profile.identity?.nome?.trim()) {
        this.nameRequiredAttempts++;
        return { ok: false, message: "Il nome dell'atleta è obbligatorio." };
      }
      // I metadati non contano come modifica (useDirtyState): aggiornarli prima dell'esito non
      // cambia lo stato "Modifiche non salvate" se il salvataggio fallisce.
      let isNew = !this.currentId;
      let baseVersion = this.currentBaseVersion;
      // Un «Salva» di prima puo' essere arrivato senza che si sapesse: allora si riparte da quello, e un atleta nuovo c'e' gia'.
      const lost = this.unanswered?.id === profile.meta.athlete_id ? this.unanswered : null;
      if (lost && supabase) {
        const there = await this.arrived(lost);
        if (there === null || this.currentProfile !== profile) return { ok: false, message: NOT_SAVED };
        if (there && snapshotForCompare(there.sent) === snapshotForCompare(profile)) {
          this.commitSaved(lost.id, there.version, there.sent);
          return { ok: true, message: "Scheda salvata.", saved: { id: lost.id, before: lost.before, after: there.sent } };
        }
        if (there) {
          isNew = false;
          baseVersion = there.version;
        }
      }
      if (isNew) {
        if (!profile.meta.athlete_id) profile.meta.athlete_id = generateAthleteId(Object.keys(this.athletes));
        profile.meta.created_at = todayISO();
      }
      profile.meta.updated_at = todayISO();
      dropEmptyNumbers(profile);
      if (profile.integrations?.intervals_icu_api_key) profile.integrations.intervals_icu_api_key = profile.integrations.intervals_icu_api_key.trim();
      const id = profile.meta.athlete_id;
      const nowIso = new Date().toISOString();
      const sent = JSON.parse(JSON.stringify(profile)) as AthleteTrainingProfile;
      // Si salva con gare e rilevazioni in ordine di data. Quelle a schermo si riordinano a cose fatte (commitSaved):
      // prima, un salvataggio non riuscito metterebbe un'altra gara al posto di quella aperta.
      sortDatedLists(sent);
      const saved = { id, before: lost ? lost.before : isNew ? undefined : this.athletes[id], after: sent };
      /** Nessuna risposta: se la riga ha questa versione il salvataggio e' riuscito. Se no resta da capire al prossimo «Salva». */
      const settle = async (): Promise<SaveResult> => {
        this.unanswered = { id, before: saved.before, attempts: [...(lost?.attempts ?? []), { version: nowIso, sent }] };
        if ((await this.arrived(this.unanswered))?.version !== nowIso) return { ok: false, message: NOT_SAVED };
        this.commitSaved(id, nowIso, sent);
        return { ok: true, message: "Scheda salvata.", saved };
      };

      if (!this.dbAvailable || !supabase) {
        this.commitSaved(id, nowIso, sent);
        return { ok: true, message: "Scheda salvata (solo in memoria: Supabase non configurato).", saved };
      }

      // Un errore lascia la scheda come prima: modifiche non salvate, "Salva" attivo, nessuna
      // copia nell'elenco (non esiste un salvataggio locale).
      if (isNew) {
        const { error } = await supabase.from("athletes").insert({ id, data: sent, updated_at: nowIso });
        if (error) return settle();
        this.commitSaved(id, nowIso, sent);
        return { ok: true, message: "Scheda salvata.", saved };
      }

      // Concorrenza ottimistica: l'update e' condizionato alla versione di riga nota all'apertura o
      // all'ultimo salvataggio. Se un'altra sessione ha salvato nel frattempo non trova righe: il
      // coach viene avvisato invece di sovrascrivere (rischio del salvataggio dell'intero jsonb,
      // vedi limiti-roadmap.md).
      const update = supabase.from("athletes").update({ data: sent, updated_at: nowIso }).eq("id", id);
      const conditionedUpdate = baseVersion ? update.eq("updated_at", baseVersion) : update;
      const { data: updatedRows, error } = await conditionedUpdate.select("updated_at");
      if (error) return settle();
      if (!updatedRows || updatedRows.length === 0) {
        // Puo' averla scritta l'atleta un attimo fa: se ha cambiato solo cose sue, si riparte da li'.
        if (baseVersion && !again && this.currentId === id) {
          await this.loadAthletesFromSupabase();
          if (this.currentProfile === profile && this.currentBaseVersion !== baseVersion) return this.writeCurrent(true);
        }
        return {
          ok: false,
          message: baseVersion
            ? "Scheda non salvata: è stata modificata altrove dopo l'apertura. Usa «Ricarica i dati più recenti», poi riapplica le modifiche."
            : NOT_SAVED
        };
      }
      this.commitSaved(id, nowIso, sent);
      return { ok: true, message: "Scheda salvata.", saved };
    },
    // Persiste una sincronizzazione Intervals.icu senza passare dal salvataggio manuale
    // dell'intera scheda (§6): i dati sincronizzati non devono comparire come "modifiche
    // non salvate" (vedi useDirtyState) e non devono richiedere all'utente di cliccare
    // "Salva" per non perderli. Scrittura mirata: si fonde load_metrics_log sopra la copia
    // più recente presente su Supabase (non sopra currentProfile), cosi' da non persistere
    // per errore altre modifiche locali dell'utente ancora in corso e non confermate. `updated_at` non
    // cambia, come nel controllo del server (ADR 0037): su un altro dispositivo la scheda non e' «modificata
    // altrove», e qui una modifica fatta altrove resta riconoscibile.
    async syncLoadMetrics(log: LoadMetricsLog) {
      if (!this.currentProfile) return;
      this.currentProfile.training_status.load_metrics_log = log;
      const id = this.currentId;
      if (!id || !this.dbAvailable || !supabase) return;
      const wrote = writes;

      const { data: fetched, error: fetchError } = await supabase
        .from("athletes")
        .select("data, updated_at")
        .eq("id", id)
        .single();
      if (fetchError || !fetched) return;
      const row = fetched as { data: AthleteTrainingProfile; updated_at: string };
      const merged: AthleteTrainingProfile = {
        ...row.data,
        training_status: { ...row.data.training_status, load_metrics_log: log }
      };
      const { data: updatedRows, error } = await supabase
        .from("athletes")
        .update({ data: merged })
        .eq("id", id)
        .eq("updated_at", row.updated_at)
        .select("updated_at");
      if (error || !updatedRows || updatedRows.length === 0) return;
      if (wrote !== writes) return; // nel frattempo si e' salvato: questa e' la versione di prima

      writes++;
      const before = this.athletes[id], version = this.rowVersions[id];
      this.athletes[id] = merged;
      this.rowVersions[id] = row.updated_at;
      // Puo' aver portato qui anche cio' che l'atleta ha appena scritto.
      if (before && this.currentId === id) this.absorbOwn(before, version);
    },
    async deleteAthlete(id: string): Promise<{ ok: boolean; message: string }> {
      // Prima il database: rimuoverla solo in locale la farebbe ricomparire al polling successivo.
      if (this.dbAvailable && supabase) {
        const { error } = await supabase.from("athletes").delete().eq("id", id);
        if (error) return { ok: false, message: "Scheda non eliminata: il server non ha risposto. Riprova." };
      }
      writes++;
      delete this.athletes[id];
      delete this.rowVersions[id];
      if (this.currentId === id) this.closeEditor();
      return { ok: true, message: this.dbAvailable ? "Scheda eliminata." : "Scheda eliminata (solo in memoria)." };
    },
    exportCurrent() {
      const profile = this.currentProfile;
      if (!profile) return;
      const filename = (profile.meta.athlete_id || "nuovo-atleta") + ".json";
      // La chiave Intervals.icu apre l'account dell'atleta: non esce mai in un file (ADR 0090).
      const { intervals_icu_api_key: _key, ...integrations } = profile.integrations ?? {};
      downloadJson(filename, { ...profile, integrations });
    }
  }
});
