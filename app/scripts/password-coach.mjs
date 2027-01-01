// Password del coach dimenticata (ADR 0103): `npm run password`, da un terminale del computer, in app/. PCoach non manda email,
// quindi la password si rimette da qui. Serve il programma di Supabase con l'accesso fatto (`npx supabase login`).
// La password si scrive due volte e non si vede; non finisce in un file, nei comandi o in un messaggio. Lo stesso per la chiave.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { MIN_PASSWORD, passwordProblem } from "../../supabase/functions/_shared/access/invite.ts";

/** Chi e' il coach lo dice il database: `private.is_coach()` ha scritto il suo utente. */
const WHO = "select substring(pg_get_functiondef('private.is_coach()'::regprocedure) from '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}') as id";

/** Il programma di Supabase; il testo SQL passa dall'ingresso, cosi' non serve metterlo fra virgolette. */
function supabaseCli(args, input) {
  const r = spawnSync(`npx supabase ${args}`, { shell: true, input, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
  try { return JSON.parse(r.stdout); } catch { return null; }
}

/** Una riga senza mostrarla. null: annullato. */
export function askHidden(text, input = process.stdin, output = process.stdout) {
  return new Promise((resolve) => {
    output.write(text);
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.resume();
    let typed = "";
    const end = (value) => { input.setRawMode(false); input.pause(); input.off("data", read); output.write("\n"); resolve(value); };
    const read = (chunk) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") return end(typed);
        if (c === "\u0003" || c === "\u001b") return end(null);
        if (c === "\u007f" || c === "\b") typed = [...typed].slice(0, -1).join("");
        else if (c >= " ") typed += c;
      }
    };
    input.on("data", read);
  });
}

/** `cli`, `ask` e `connect` si sostituiscono nelle prove. Restituisce il messaggio finale, e se e' andata. */
export async function resetPassword({ ref, url, cli, ask, connect }) {
  const id = cli(`db query --remote=${ref} --read-only --output-format json`, WHO)?.rows?.[0]?.id;
  if (!id) return { ok: false, text: "Non riesco a leggere il database. Fai prima «npx supabase login», poi riprova." };
  const password = await ask(`Password nuova, almeno ${MIN_PASSWORD} caratteri (non si vede): `);
  if (password === null) return { ok: false, text: "Annullato: la password è quella di prima." };
  const problem = passwordProblem(password);
  if (problem) return { ok: false, text: `${problem} La password è quella di prima.` };
  if ((await ask("Ancora una volta: ")) !== password) return { ok: false, text: "Le due non sono uguali: la password è quella di prima." };
  const keys = cli(`projects api-keys --remote=${ref} --reveal --output-format json`)?.keys ?? [];
  // Prima la chiave nuova di Supabase, poi quella di una volta: un progetto puo' averne spenta una.
  const secret = [...keys.filter((k) => k.type === "secret"), ...keys.filter((k) => k.name === "service_role")].map((k) => k.api_key).filter(Boolean);
  for (const key of secret) {
    const { error } = await connect(url, key).auth.admin.updateUserById(id, { password });
    if (!error) return { ok: true, text: "Fatto: entra in PCoach con la password nuova." };
    if (error.code === "weak_password") return { ok: false, text: "Troppo facile da indovinare: scegline un'altra. La password è quella di prima." };
    if (error.status !== 401 && error.status !== 403) break;
  }
  return { ok: false, text: "Supabase non l'ha salvata: la password è quella di prima. Riprova fra poco." };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = /^VITE_SUPABASE_URL=["']?([^"'\s]+)/m.exec(readFileSync(new URL("../.env", import.meta.url), "utf8"))?.[1];
  if (!process.stdin.isTTY) console.log("Aprilo da un terminale del computer: così la password non si vede.");
  else if (!url) console.log("In app/.env manca VITE_SUPABASE_URL.");
  else {
    const connect = (u, key) => createClient(u, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { ok, text } = await resetPassword({ ref: new URL(url).hostname.split(".")[0], url, cli: supabaseCli, ask: askHidden, connect });
    console.log(text);
    process.exitCode = ok ? 0 : 1;
  }
}
