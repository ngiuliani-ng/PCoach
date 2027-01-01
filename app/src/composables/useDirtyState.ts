// Confronto "modifiche non salvate" (Fase 3, §6): funzione pura, testabile separatamente
// dallo store. I dati Intervals.icu sincronizzati non contano come modifica: possono
// cambiare in qualsiasi momento per effetto della sincronizzazione automatica, e l'utente
// non li ha scritti lui — non devono quindi far comparire il chip "Modifiche non salvate"
// ne' bloccare il rilevamento di "dati aggiornati disponibili".
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { dropEmptyNumbers } from "../domain/athlete";
import { stableText } from "../domain/stableText";

export function snapshotForCompare(profile: AthleteTrainingProfile): string {
  const clone = JSON.parse(JSON.stringify(profile));
  // Un numero cancellato vale «nessun valore»: rimesso com'era, non c'e' nulla da salvare.
  dropEmptyNumbers(clone);
  delete clone.meta.updated_at;
  delete clone.meta.created_at;
  delete clone.meta.athlete_id;
  if (clone.training_status?.load_metrics_log) {
    clone.training_status.load_metrics_log = clone.training_status.load_metrics_log.filter(
      (entry: { source?: string }) => entry.source !== "intervals_icu_sync"
    );
  }
  // Un valore tolto e rimesso cambia posto fra le chiavi: non e' una modifica.
  return stableText(clone);
}

// Rileva se il server ha una versione della scheda aperta più recente di quella caricata
// in editor (§6): confronta la versione nota al momento dell'apertura/ultimo salvataggio
// con quella rilevata dal polling della lista. currentBaseVersion null significa "nessuna
// versione nota" (es. scheda nuova, mai salvata): in quel caso non c'è nulla da confrontare.
export function hasNewerRemoteVersion(
  currentId: string | null,
  rowVersions: Record<string, string>,
  currentBaseVersion: string | null
): boolean {
  if (!currentId || currentBaseVersion === null) return false;
  const remoteVersion = rowVersions[currentId];
  if (!remoteVersion) return false;
  return !sameVersion(remoteVersion, currentBaseVersion);
}

/** Lo stesso istante scritto in due modi e' la stessa versione: l'app scrive «…Z», il database restituisce «…+00:00» (ADR 0089). */
export function sameVersion(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [x, y] = [Date.parse(a), Date.parse(b)];
  return Number.isFinite(x) && x === y;
}
