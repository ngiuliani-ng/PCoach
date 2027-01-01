// Cio' che l'atleta vede in PCoach (ADR 0102) e che cosa risponde (ADR 0103). Cio' che legge sta solo in memoria; cio' che
// scrive senza rete aspetta sul dispositivo finche' non parte. Uscendo non resta niente, nemmeno quello.
import { defineStore } from "pinia";
import type { OwnMessage, OwnSession, OwnView } from "@shared/access/ownView.ts";
import { paceContextOf, type PaceContext } from "@shared/workouts/thresholds.ts";
import { type ShownView, withWaiting } from "../domain/ownSay";
import { showToast } from "../composables/useToast";
import { zoneScalesOf, type ZoneScales } from "../domain/zoneTargets";
import { readOwn, type Saying, sayOwn } from "../services/own";
import { useAuthStore } from "./auth";

/** L'ultimo messaggio aperto su questo dispositivo: solo la data di approvazione. */
const SEEN_KEY = "pcoach-letto";
const seen = (): string => { try { return localStorage.getItem(SEEN_KEY) ?? ""; } catch { return ""; } };
/** Cio' che aspetta la rete, con di chi e': su un dispositivo usato in due non parte a nome di un altro. */
const WAITING_KEY = "pcoach-da-mandare";
/** null: la memoria del browser non si legge. */
function waitingOf(userId: string | undefined): Saying[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(WAITING_KEY) ?? "null") as { user?: string; list?: Saying[] } | null;
    return userId && saved?.user === userId && Array.isArray(saved.list) ? saved.list : [];
  } catch { return null; }
}
/** L'ultima scrittura sul dispositivo e' riuscita: cio' che c'e' li' e' tutto cio' che aspetta. */
let kept = true;
/** Il server ha letto e non la vuole: riprovare non serve. Tutto il resto aspetta la prossima volta. */
const REFUSED = new Set(["invalid", "old", "gone", "answered"]);
/** Non dipende da cio' che si e' scritto, e chi scrive non puo' farci niente: aspetta senza dire un errore. */
const WAITS = new Set(["network", "session", "consent"]);

/** Tornando sull'app dati e attivita' si rileggono, al massimo una volta ogni mezzo minuto. */
const AGAIN_MS = 30_000;

/** Vale solo l'ultima lettura partita; uscendo nessuna. */
let turn = 0;
let lastRead = 0;
/** Una alla volta, in ordine: «Male» e poi «Bene» devono arrivare cosi'. */
let sending: Promise<void> | null = null;
/** Le risposte che qualcuno sta guardando partire, e perche' non sono partite. Le manda il giro gia' in corso, se c'e'. */
const watched = new Map<Saying, string>();

export const useOwnStore = defineStore("own", {
  /** `read`: l'ultima risposta del server. Le pagine leggono `view`, che ha gia' dentro cio' che aspetta. */
  state: () => ({ read: null as OwnView | null, queue: [] as Saying[], reading: false, error: "", seenAt: seen() }),
  getters: {
    shown: (s) => (s.read ? withWaiting(s.read, s.queue) : null),
    view(): ShownView | null { return this.shown?.view ?? null; },
    /** Di questa seduta c'e' una risposta che non e' ancora partita. */
    isWaiting(): (id: string) => boolean { return (id) => !!this.shown?.waiting.has(id); },
    pace: (s): PaceContext | null => (s.read ? paceContextOf(s.read.thresholds, s.read.zone_models) : null),
    /** Le soglie valgono nel giorno della seduta, come nel calendario del coach. */
    scalesAt: (s) => (day: string): ZoneScales => (s.read ? zoneScalesOf(s.read.thresholds, s.read.zone_models, day) : {}),
    byId(): (id: unknown) => OwnSession | null { return (id) => this.view?.sessions.find((x) => x.id === id) ?? null; },
    latest: (s): OwnMessage | null => s.read?.messages[0] ?? null,
    /** C'e' un messaggio che su questo dispositivo non e' stato ancora aperto. */
    unread: (s): boolean => !!s.read?.messages[0] && s.read.messages[0].at > s.seenAt
  },
  actions: {
    /** `left`: l'atleta ha scelto «Esci», e sul dispositivo non resta niente. Una sessione finita da sola non cancella cio' che aspetta. */
    forget(left = false) {
      turn++;
      lastRead = 0;
      if (left) try { localStorage.removeItem(SEEN_KEY); localStorage.removeItem(WAITING_KEY); } catch { /* memoria del browser non disponibile */ }
      Object.assign(this, { read: null, queue: [], reading: false, error: "", seenAt: left ? "" : seen() });
    },
    async take(action: "read" | "refresh", mine: number): Promise<boolean> {
      const res = await readOwn(action);
      if (mine !== turn) return false;
      if (!res.ok) {
        // Il coach ha tolto l'accesso, o il testo del consenso e' cambiato: decide chi sa chi e' entrato.
        if (res.code === "closed" || res.code === "consent") { this.read = null; await useAuthStore().readRole(); }
        if (mine !== turn) return false;
        this.error = res.error;
        return false;
      }
      this.read = res.data.view;
      this.error = "";
      return true;
    },
    /** C'e' qualcosa che non e' ancora partito, anche se le pagine non si sono ancora aperte. */
    hasWaiting(): boolean {
      return !!this.queue.length || !!waitingOf(useAuthStore().session?.user.id)?.length;
    },
    /** Cio' che aspetta com'e' sul dispositivo: un'altra finestra di PCoach puo' averne aggiunta una, o mandata. */
    look() {
      const saved = kept ? waitingOf(useAuthStore().session?.user.id) : null;
      if (!saved) return;
      const known = this.queue.map((q) => [JSON.stringify(q), q] as const);
      // Le stesse di prima restano gli stessi oggetti: chi le sta mandando le riconosce cosi'.
      this.queue = saved.map((x) => known.find(([text]) => text === JSON.stringify(x))?.[1] ?? x);
    },
    keep(change: (queue: Saying[]) => Saying[]) {
      this.look();
      const queue = change(this.queue);
      this.queue = queue;
      const user = useAuthStore().session?.user.id;
      try {
        if (queue.length && user) localStorage.setItem(WAITING_KEY, JSON.stringify({ user, list: queue }));
        else localStorage.removeItem(WAITING_KEY);
        kept = true;
      } catch { kept = false; /* memoria del browser non disponibile: parte finche' la pagina e' aperta */ }
    },
    /** Manda cio' che aspetta. Una rifiutata esce dalla coda: il motivo lo legge chi l'ha appena scritta, o un avviso. */
    async send(): Promise<void> {
      while (sending) await sending;
      sending = (async () => {
        while (this.queue.length) {
          const next = this.queue[0];
          const res = await sayOwn(next.body);
          const sent = () => this.keep((queue) => queue.filter((q) => q !== next));
          // Uscendo la coda e' stata svuotata.
          if (this.queue[0] !== next) return;
          if (res.ok) { sent(); this.read = res.data.view; this.error = ""; continue; }
          const code = res.code ?? "", mine = watched.has(next);
          // Chi l'ha appena scritta ha ancora la finestra aperta: riprova da li'.
          if (REFUSED.has(code) || (mine && !WAITS.has(code))) {
            sent();
            if (mine) watched.set(next, res.error);
            else showToast(`Una cosa che avevi scritto al coach non è partita. ${res.error}`, "error");
          }
          if (code === "closed" || code === "consent") { this.read = null; await useAuthStore().readRole(); return; }
          if (!REFUSED.has(code)) return;
        }
      })();
      await sending;
      sending = null;
    },
    /** Salva e manda. Vuoto: partita, o in attesa della rete (`queue`); altrimenti che cosa non va. */
    async say(saying: Saying): Promise<string> {
      const again = this.reading;
      // Una lettura gia' partita non sa niente di questa risposta: arrivando dopo la coprirebbe.
      turn++;
      this.reading = false;
      // Ritirata prima che partisse: il coach non deve saperne niente. Il ritiro parte lo stesso, perche' la segnalazione puo'
      // essere arrivata senza che la risposta tornasse.
      this.keep((queue) => [...queue.filter((q) => q.key !== saying.key && !(saying.body.action === "withdraw" && q.body.id === saying.body.id)), saying]);
      // Dalla coda: lo store ne tiene una copia sua, e il confronto si fa con quella.
      const mine = this.queue.at(-1)!;
      watched.set(mine, "");
      await this.send();
      const refused = watched.get(mine) ?? "";
      watched.delete(mine);
      if (again) void this.load();
      return refused;
    },
    /** Prima cio' che PCoach sa gia', subito; poi le attivita' nuove. */
    async load(): Promise<void> {
      const mine = ++turn;
      lastRead = Date.now();
      this.reading = true;
      this.look();
      if (this.queue.length) await this.send();
      if (mine === turn && await this.take("read", mine)) await this.take("refresh", mine);
      if (mine === turn) this.reading = false;
    },
    async again(): Promise<void> {
      if (Date.now() - lastRead >= AGAIN_MS) await this.load();
    },
    markRead() {
      const at = this.read?.messages[0]?.at;
      if (!at || at <= this.seenAt) return;
      this.seenAt = at;
      try { localStorage.setItem(SEEN_KEY, at); } catch { /* memoria del browser non disponibile */ }
    }
  }
});
