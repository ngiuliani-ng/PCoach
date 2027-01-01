// Notifiche sul telefono (ADR 0098): cifratura del testo (RFC 8291) e firma del server (RFC 8292), con il solo WebCrypto.
// Il servizio del browser (Apple, Google, Mozilla, Microsoft) consegna senza poter leggere. Modulo puro: nessuna libreria.

/** Dove consegnare a un dispositivo, come lo da' il browser. */
export interface PushTarget { endpoint: string; p256dh: string; auth: string }
/** Chiavi del server: la pubblica, in base64url, la conosce anche il browser; la privata, in JWK, non esce dal server. */
export interface PushKeys { public_key: string; private_jwk: JsonWebKey }

const encoder = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;

export function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromBase64Url(text: string): Bytes {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const SUFFIXES = [".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com"];
/** Solo i servizi dei browser: un indirizzo qualunque farebbe chiamare al server cio' che vuole chi lo scrive. */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && (HOSTS.includes(u.hostname) || SUFFIXES.some((s) => u.hostname.endsWith(s)));
  } catch {
    return false;
  }
}
/** Chiavi del dispositivo della lunghezza giusta: un punto P-256 non compresso e 16 byte. */
export function isPushTarget(t: Partial<PushTarget> | null | undefined): t is PushTarget {
  try {
    if (!isPushEndpoint(t?.endpoint) || typeof t?.p256dh !== "string" || typeof t?.auth !== "string") return false;
    const key = fromBase64Url(t.p256dh);
    return key.length === 65 && key[0] === 4 && fromBase64Url(t.auth).length === 16;
  } catch {
    return false;
  }
}

export async function createPushKeys(): Promise<PushKeys> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { public_key: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), private_jwk: { kty, crv, x, y, d } };
}

/** Firma che dice al servizio chi manda. `subject`: un indirizzo del server, senza nomi ne' email. */
export async function vapidAuthorization(endpoint: string, keys: PushKeys, subject: string, now: Date = new Date()): Promise<string> {
  const key = await crypto.subtle.importKey("jwk", { ...keys.private_jwk, key_ops: ["sign"], ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o: unknown) => toBase64Url(encoder.encode(JSON.stringify(o)));
  // Dodici ore: oltre le 24 i servizi la rifiutano.
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: subject })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(body));
  return `vapid t=${body}.${toBase64Url(new Uint8Array(signature))}, k=${keys.public_key}`;
}

async function hkdf(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Corpo cifrato (aes128gcm). `fixed` serve solo alle prove: di norma sale e chiavi sono nuovi a ogni invio. */
export async function encryptPush(target: PushTarget, text: string, fixed?: { salt: Bytes; pair: CryptoKeyPair }): Promise<Bytes> {
  const theirs = fromBase64Url(target.p256dh);
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const pair = fixed?.pair ?? await crypto.subtle.generateKey(curve, true, ["deriveBits"]) as CryptoKeyPair;
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, curve, false, []) }, pair.privateKey, 256));
  const secret = await hkdf(shared, fromBase64Url(target.auth), join(encoder.encode("WebPush: info\0"), theirs, ours), 32);
  const key = await hkdf(secret, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(secret, salt, encoder.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  // Il 2 in fondo dice che il testo finisce qui.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, join(encoder.encode(text), new Uint8Array([2]))));
  // Intestazione: sale, lunghezza del blocco (4096), chiave di chi manda.
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

/** `gone`: il dispositivo non c'e' piu', e non ci si prova piu'. */
export type PushSent = { ok: true } | { ok: false; gone: boolean; status: number };

export async function sendPush(target: PushTarget, payload: unknown, keys: PushKeys, subject: string, o: { ttl: number; topic?: string; fetcher?: typeof fetch }): Promise<PushSent> {
  if (!isPushTarget(target)) return { ok: false, gone: true, status: 0 };
  try {
    const res = await (o.fetcher ?? fetch)(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(target.endpoint, keys, subject), "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm",
        TTL: String(o.ttl), Urgency: "high", ...(o.topic ? { Topic: o.topic } : {})
      },
      body: await encryptPush(target, JSON.stringify(payload)), redirect: "error", signal: AbortSignal.timeout(10_000)
    });
    await res.body?.cancel();
    return res.ok ? { ok: true } : { ok: false, gone: res.status === 404 || res.status === 410, status: res.status };
  } catch {
    return { ok: false, gone: false, status: 0 };
  }
}
