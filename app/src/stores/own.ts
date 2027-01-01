// Cio' che l'atleta vede in PCoach (ADR 0102) e che cosa risponde (ADR 0103). Cio' che legge sta solo in memoria; cio' che
// scrive senza rete aspetta sul dispositivo finche' non parte. Uscendo non resta niente, nemmeno quello.
import { defineStore } from "pinia";
import type { OwnMessage, OwnSession, OwnView } from "@shared/access/ownView.ts";
import { paceContextOf, type PaceContext } from "@shared/workouts/thresholds.ts";
import { sameThing } from "@shared/access/proposals.ts";
import { addProfile, notSent, type ShownView, withWaiting } from "../domain/ownSay";
import { showToast } from "../composables/useToast";
import { zoneScalesOf, type ZoneScales } from "../domain/zoneTargets";
import { readOwn, type Saying, sayOwn } from "../services/own";
import { useAuthStore } from "./auth";

/** L'ultimo messaggio aperto su questo dispositivo: solo la data di approvazione. */
const SEEN_KEY = "pcoach-letto";
const seen = (): string => { try { return localStorage.getItem(SEEN_KEY) ?? ""; } catch { return ""; } };
/** Cio' che aspetta la rete, con di chi e': su un dispositivo usato in due non parte a nome di un altro. */
const WAITING_KEY = "pcoach-da-mandare";
type Waiting = Record<string, Saying[]>;
/** Di tutti quelli che usano questo dispositivo. null: la memoria del browser non si legge. */
function everyWaiting(): Waiting | null {
  try {
    const saved = JSON.parse(localStorage.getItem(WAITING_KEY) ?? "null") as Waiting | { user: string; list: Saying[] } | null;
    // Fino alla 1.47.0 ce ne stava una sola, con di chi era.
    return !saved ? {} : typeof saved.user === "string" ? { [saved.user]: saved.list as Saying[] } : saved as Waiting;
  } catch { return null; }
}
function waitingOf(userId: string | undefined): Saying[] | null {
  const all = everyWaiting(), mine = all && userId ? all[userId] : undefined;
  return all && (Array.isArray(mine) ? mine : []);
}
function keepWaiting(userId: string, list: Saying[]) {
  const { [userId]: _mine, ...others } = everyWaiting() ?? {};
  const all = list.length ? { ...others, [userId]: list } : others;
  if (Object.keys(all).length) localStorage.setItem(WAITING_KEY, JSON.stringify(all)); else localStorage.removeItem(WAITING_KEY);
}
/** La domanda delle notifiche e' gia' stata fatta su questo dispositivo. */
export const PUSH_ASKED_KEY = "pcoach-avvisi-chiesto";
/** L'ultima scrittura sul dispositivo e' riuscita: cio' che c'e' li' e' tutto cio' che aspetta. */
let kept = true;
/** Il server ha letto e non la vuole: riprovare non serve. Tutto il resto aspetta la prossima volta. */
const REFUSED = new Set(["invalid", "old", "gone", "answered"]);
/** Non dipende da cio' che si e' scritto, e chi scrive non puo' farci niente: aspetta senza dire un errore. */
const WAITS = new Set(["network", "session", "consent"]);
/** Non hanno un ordine con le altre. Fra umore, segnalazioni e sedute invece conta: «Male» e poi «Bene» devono arrivare cosi'. */
const ALONE = new Set(["profile", "propose", "unpropose", "proposal_seen"]);

/** Tornando sull'app dati e attivita' si rileggono, al massimo una volta ogni mezzo minuto. */
const AGAIN_MS = 30_000;

/** Vale solo l'ultima lettura partita; uscendo nessuna. */
let turn = 0;
let lastRead = 0;
/** Il server ha detto di no: cio' che si vede non e' piu' com'e'. */
let reread = false;
/** Una alla volta, in ordine. */
let sending: Promise<void> | null = null;
/** Le risposte che qualcuno sta guardando partire, e perche' non sono partite. Le manda il giro gia' in corso, se c'e'. */
const watched = new Map<Saying, string>();

export const useOwnStore = defineStore("own", {
  /** `read`: l'ultima risposta del server. Le pagine leggono `view`, che ha gia' dentro cio' che aspetta. */
  state: () => ({ read: null as OwnView | null, queue: [] as Saying[], reading: false, error: "", seenAt: seen() }),
  getters: {
    shown: (s) => (s.read ? withWaiting(s.read, s.queue) : null),
    view(): ShownView | null { return this.shown?.view ?? null; },
    /** Di questa seduta, o dei suoi dati («profile»), c'e' qualcosa che non e' ancora partito. */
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
    /** `left`: chi ha scelto «Esci», e sul dispositivo non lascia niente di suo. Una sessione finita da sola non cancella cio' che aspetta. */
    forget(left = "") {
      turn++;
      lastRead = 0;
      kept = true;
      if (left) try { for (const key of [SEEN_KEY, PUSH_ASKED_KEY]) localStorage.removeItem(key); keepWaiting(left, []); } catch { /* memoria del browser non disponibile */ }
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
    /** Proprio questa non e' ancora partita: un'altra puo' essere ferma senza fermare lei. */
    isQueued(key: string): boolean { return this.queue.some((q) => q.key === key); },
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
        if (user) keepWaiting(user, queue);
        kept = !!user;
      } catch { kept = false; /* memoria del browser non disponibile: parte finche' la pagina e' aperta */ }
    },
    /** Manda cio' che aspetta. Una rifiutata esce dalla coda: il motivo lo legge chi l'ha appena scritta, o un avviso. */
    async send(): Promise<void> {
      while (sending) await sending;
      sending = (async () => {
        /** Provate adesso, e il server non ce l'ha fatta: aspettano la prossima volta senza fermare le altre. */
        const stuck = new Set<Saying>();
        let inOrder = true;
        for (;;) {
          const next = this.queue.find((q) => !stuck.has(q) && (inOrder || ALONE.has(q.body.action)));
          if (!next) return;
          const res = await sayOwn(next.body);
          const sent = () => this.keep((queue) => queue.filter((q) => q !== next));
          // Uscendo la coda e' stata svuotata. O intanto l'ha riscritta: parte quella nuova.
          if (!this.queue.includes(next)) continue;
          if (res.ok) {
            sent();
            this.read = res.data.view;
            this.error = "";
            // Il nome sta anche in testa alla pagina, e l'email serve per cambiare la password.
            if (next.body.action === "profile" && ["name", "surname", "email"].some((k) => k in next.body)) void useAuthStore().readRole();
            continue;
          }
          const code = res.code ?? "", mine = watched.has(next);
          // Chi l'ha appena scritta ha ancora la finestra aperta: riprova da li'.
          if (REFUSED.has(code) || (mine && !WAITS.has(code))) {
            sent();
            if (REFUSED.has(code)) reread = true;
            if (mine) watched.set(next, res.error);
            else showToast(`${notSent(next.body)} ${res.error}`, "error");
          }
          if (code === "closed" || code === "consent") { this.read = null; await useAuthStore().readRole(); return; }
          if (REFUSED.has(code)) continue;
          if (WAITS.has(code)) return;
          stuck.add(next);
          if (!ALONE.has(next.body.action)) inOrder = false;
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
      const { action, id, day } = saying.body, undo = action === "withdraw" || action === "unpropose";
      this.keep((queue) => {
        if (action === "profile") return addProfile(queue, saying);
        // Ritira una richiesta che aspettava di prendere il posto di un'altra gia' dal coach: se ne vanno tutte e due.
        const took = action === "unpropose" ? queue.find((q) => q.body.action === "propose" && q.body.id === id)?.body : undefined;
        const under = (took && this.read ? this.read.proposals : []).filter((p) => p.state === "open" && sameThing(p, { kind: took!.kind as typeof p.kind, race_id: took!.race_id as string | null ?? null }));
        // Ritirata prima che partisse: il coach non deve saperne niente. Il ritiro parte lo stesso, perche' la segnalazione puo'
        // essere arrivata senza che la risposta tornasse.
        return [...queue.filter((q) => q.key !== saying.key && !(undo && q.body.id === id)), ...under.map((p): Saying => ({ key: `unpropose:${p.id}`, body: { action: "unpropose", day, id: p.id } })), saying];
      });
      // Dalla coda: lo store ne tiene una copia sua, e il confronto si fa con quella.
      const mine = this.queue.at(-1)!;
      watched.set(mine, "");
      await this.send();
      const refused = watched.get(mine) ?? "";
      watched.delete(mine);
      if (again || reread) void this.load();
      return refused;
    },
    /** Prima cio' che PCoach sa gia', subito; poi le attivita' nuove. */
    async load(): Promise<void> {
      const mine = ++turn;
      lastRead = Date.now();
      this.reading = true;
      this.look();
      if (this.queue.length) await this.send();
      reread = false;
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
