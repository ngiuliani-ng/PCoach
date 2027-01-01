// Client della Edge Function "athlete-app" (ADR 0102): cio' che l'atleta vede delle sue sedute, gare e messaggi.
import type { OwnView } from "@shared/access/ownView.ts";
import { callFunction } from "./access";

/** `refresh` fa rileggere al server le attivita' di Intervals.icu, e quindi dura di piu'. */
export const readOwn = (action: "read" | "refresh") => callFunction<{ view: OwnView }>("athlete-app", { action }, false, action === "read" ? 20_000 : 60_000);
