// Proxy verso l'API Claude per la generazione delle sedute: Anthropic rifiuta le chiamate dirette dal
// browser (CORS) e la chiave di Claude, in app_settings, non deve raggiungere il client.
// - Chiamante: il token di sessione del coach, non la sola anon key pubblica; l'utente deve poter
//   leggere app_settings con la propria RLS, cioe' essere il coach (stesso controllo di weekly-feedback).
// - Modello: solo quelli ammessi (_shared/claude/models.ts, ADR 0020 e 0041); max_tokens con un tetto (ADR 0079);
//   parametri comuni con weekly-feedback in _shared/claude/request.ts.
// - Risposta: solo i blocchi di testo, stop_reason (anche "refusal"), modello effettivo, consumo di token e id, salvati dal client
//   con la generazione per poterla ricostruire.
// - Con `generation_id` la risposta, o l'errore, si scrive anche nella sua riga di plan_generations (ADR 0094): la chiamata
//   finisce anche se il coach chiude la pagina, e la proposta si ritrova.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { consentStop } from "../_shared/access/withdrawn.ts";
import { resolveModel } from "../_shared/claude/models.ts";
import { ANTHROPIC_MESSAGES_URL, anthropicHeaders, COMMON_BODY, effortOf, PLAN_MAX_TOKENS, PLAN_THINKING, responseText } from "../_shared/claude/request.ts";
import { answerPatch, failurePatch, generationIdOf, type ClaudeAnswer } from "../_shared/claude/planAnswer.ts";
import { PCOACH_VERSION } from "../_shared/version.ts";

/** Nel runtime di Supabase il lavoro continua anche dopo che chi ha chiamato se n'e' andato. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "x-pcoach-version",
  "x-pcoach-version": PCOACH_VERSION,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Metodo non supportato." }, 405);
  }

  let prompt: string | undefined;
  let system: string | undefined;
  let maxTokens: number | undefined;
  let model: string | undefined;
  let effort: unknown;
  let generationId: string | null = null;
  try {
    const body = await req.json();
    prompt = body.prompt;
    system = typeof body.system === "string" && body.system.trim() ? body.system : undefined;
    maxTokens = typeof body.max_tokens === "number" ? body.max_tokens : undefined;
    model = body.model;
    effort = body.effort;
    generationId = generationIdOf(body.generation_id);
  } catch {
    return jsonResponse({ error: "Corpo della richiesta non è JSON valido." }, 400);
  }

  if (!prompt || typeof prompt !== "string") {
    return jsonResponse({ error: "Campo 'prompt' mancante o non valido." }, 400);
  }

  // SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono iniettate automaticamente da Supabase
  // in ogni Edge Function del progetto: nessun secret da impostare a mano per queste due.
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  }

  const authHeader = req.headers.get("Authorization") || "";
  const bearerToken = authHeader.replace(/^Bearer\s+/i, "");
  const anonKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY");
  if (!anonKey) {
    return jsonResponse({ error: "Configurazione Supabase mancante nella Edge Function." }, 500);
  }
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${bearerToken}` } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(bearerToken);
  if (userError || !userData.user) {
    return jsonResponse({ error: "Non autenticato." }, 401);
  }
  // Solo il coach legge app_settings (RLS): un altro utente autenticato non ottiene la riga.
  const { data: own } = await userClient.from("app_settings").select("id").eq("id", 1).maybeSingle();
  if (!own) {
    return jsonResponse({ error: "Non autorizzato." }, 403);
  }

  // Di chi e' la richiesta lo dice la sua riga: senza, non si sa se l'atleta ha ritirato il consenso (ADR 0101).
  const { data: gen, error: genError } = generationId ? await userClient.from("plan_generations").select("athlete_id").eq("id", generationId).maybeSingle() : { data: null, error: null };
  if (genError) return jsonResponse({ error: "Non riesco a leggere la richiesta: riprova." }, 500);
  if (!gen) return jsonResponse({ error: "Richiesta del piano non trovata: ricarica la pagina e riprova." }, 400);
  const stop = await consentStop(userClient, (gen as { athlete_id: string }).athlete_id);
  if (stop) {
    await userClient.from("plan_generations").update(failurePatch(stop.error)).eq("id", generationId).eq("status", "proposed");
    return jsonResponse({ error: stop.error, code: stop.code }, stop.status);
  }

  let claudeApiKey: string | undefined;
  let configuredModel: string | undefined;
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  try {
    const { data: row, error } = await admin.from("app_settings").select("claude_api_key, claude_model").eq("id", 1).maybeSingle();
    if (error) throw error;
    claudeApiKey = row?.claude_api_key ?? undefined;
    configuredModel = row?.claude_model ?? undefined;
  } catch {
    return jsonResponse({ error: "Impossibile leggere app_settings da Supabase." }, 500);
  }

  if (!claudeApiKey) {
    return jsonResponse({ error: "Claude API key non configurata in Impostazioni." }, 400);
  }

  /** Solo finche' la richiesta e' aperta: se il coach l'ha annullata, la risposta non la riapre. */
  const record = async (patch: Record<string, unknown>) => {
    if (generationId) await admin.from("plan_generations").update(patch).eq("id", generationId).eq("status", "proposed");
  };
  const work = ask({ key: claudeApiKey, model: resolveModel(model, configuredModel), prompt, system, maxTokens, effort }).then(async (r) => {
    // Se la riga non si scrive la risposta torna lo stesso a chi aspetta.
    await record(r.ok ? answerPatch(r.answer) : failurePatch(r.error)).catch(() => undefined);
    return r;
  });
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
  const result = await work;
  return result.ok ? jsonResponse(result.answer) : jsonResponse({ error: result.error }, result.status);
});

interface AskInput { key: string; model: string; prompt: string; system?: string; maxTokens?: number; effort: unknown }
type AskResult = { ok: true; answer: ClaudeAnswer } | { ok: false; error: string; status: number };

async function ask({ key, model, prompt, system, maxTokens, effort }: AskInput): Promise<AskResult> {
  try {
    const anthropicRes = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: anthropicHeaders(key),
      body: JSON.stringify({
        model,
        max_tokens: Math.min(PLAN_MAX_TOKENS, maxTokens && maxTokens > 0 ? maxTokens : 4096),
        ...(system ? { system } : {}),
        messages: [{ role: "user", content: prompt }],
        thinking: PLAN_THINKING,
        ...COMMON_BODY,
        output_config: { effort: effortOf(effort) },
      }),
    });

    const data = await anthropicRes.json();
    if (!anthropicRes.ok) {
      return { ok: false, error: data?.error?.message || "Errore dall'API Claude.", status: anthropicRes.status };
    }
    return { ok: true, answer: { text: responseText(data.content), stop_reason: data.stop_reason ?? null, model: data.model ?? null, usage: data.usage ?? null, id: data.id ?? null } };
  } catch {
    return { ok: false, error: "Impossibile contattare l'API Claude.", status: 502 };
  }
}
