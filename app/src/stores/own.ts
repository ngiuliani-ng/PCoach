// Cio' che l'atleta vede in PCoach (ADR 0102). Sta solo in memoria: su un telefono condiviso, uscendo, non resta niente.
import { defineStore } from "pinia";
import type { OwnMessage, OwnSession, OwnView } from "@shared/access/ownView.ts";
import { paceContextOf, type PaceContext } from "@shared/workouts/thresholds.ts";
import { zoneScalesOf, type ZoneScales } from "../domain/zoneTargets";
import { readOwn } from "../services/own";
import { useAuthStore } from "./auth";

/** L'ultimo messaggio aperto su questo dispositivo: solo la data di approvazione. */
const SEEN_KEY = "pcoach-letto";
const seen = (): string => { try { return localStorage.getItem(SEEN_KEY) ?? ""; } catch { return ""; } };
/** Tornando sull'app dati e attivita' si rileggono, al massimo una volta ogni mezzo minuto. */
const AGAIN_MS = 30_000;

/** Vale solo l'ultima lettura partita; uscendo nessuna. */
let turn = 0;
let lastRead = 0;

export const useOwnStore = defineStore("own", {
  state: () => ({ view: null as OwnView | null, reading: false, error: "", seenAt: seen() }),
  getters: {
    pace: (s): PaceContext | null => (s.view ? paceContextOf(s.view.thresholds, s.view.zone_models) : null),
    /** Le soglie valgono nel giorno della seduta, come nel calendario del coach. */
    scalesAt: (s) => (day: string): ZoneScales => (s.view ? zoneScalesOf(s.view.thresholds, s.view.zone_models, day) : {}),
    byId: (s) => (id: unknown): OwnSession | null => s.view?.sessions.find((x) => x.id === id) ?? null,
    latest: (s): OwnMessage | null => s.view?.messages[0] ?? null,
    /** C'e' un messaggio che su questo dispositivo non e' stato ancora aperto. */
    unread: (s): boolean => !!s.view?.messages[0] && s.view.messages[0].at > s.seenAt
  },
  actions: {
    /** `left`: l'atleta e' uscito, e sul dispositivo non resta niente. */
    forget(left = false) {
      turn++;
      lastRead = 0;
      if (left) try { localStorage.removeItem(SEEN_KEY); } catch { /* memoria del browser non disponibile */ }
      Object.assign(this, { view: null, reading: false, error: "", seenAt: left ? "" : seen() });
    },
    async take(action: "read" | "refresh", mine: number): Promise<boolean> {
      const res = await readOwn(action);
      if (mine !== turn) return false;
      if (!res.ok) {
        // Il coach ha tolto l'accesso, o il testo del consenso e' cambiato: decide chi sa chi e' entrato.
        if (res.code === "closed" || res.code === "consent") { this.view = null; await useAuthStore().readRole(); }
        if (mine !== turn) return false;
        this.error = res.error;
        return false;
      }
      this.view = res.data.view;
      this.error = "";
      return true;
    },
    /** Prima cio' che PCoach sa gia', subito; poi le attivita' nuove. */
    async load(): Promise<void> {
      const mine = ++turn;
      lastRead = Date.now();
      this.reading = true;
      if (await this.take("read", mine)) await this.take("refresh", mine);
      if (mine === turn) this.reading = false;
    },
    async again(): Promise<void> {
      if (Date.now() - lastRead >= AGAIN_MS) await this.load();
    },
    markRead() {
      const at = this.view?.messages[0]?.at;
      if (!at || at <= this.seenAt) return;
      this.seenAt = at;
      try { localStorage.setItem(SEEN_KEY, at); } catch { /* memoria del browser non disponibile */ }
    }
  }
});
