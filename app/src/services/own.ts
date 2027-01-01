// Client della Edge Function "athlete-app" (ADR 0102): cio' che l'atleta vede delle sue sedute, gare e messaggi.
import type { OwnView } from "@shared/access/ownView.ts";
import { callFunction } from "./access";

/** Che cosa dice l'atleta (ADR 0103). `key`: la stessa cosa riscritta prende il posto di quella che aspetta ancora la rete. */
export interface Saying { key: string; body: Record<string, unknown> & { action: "mood" | "report" | "withdraw" | "seen" | "session"; day: string } }
export const sayOwn = (body: Saying["body"]) => callFunction<{ view: OwnView }>("athlete-app", body, false, 20_000);

/** `refresh` fa rileggere al server le attivita' di Intervals.icu, e quindi dura di piu'. */
export const readOwn = (action: "read" | "refresh") => callFunction<{ view: OwnView }>("athlete-app", { action }, false, action === "read" ? 20_000 : 60_000);
