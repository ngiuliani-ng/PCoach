import { describe, expect, it } from "vitest";
import { createPushKeys, encryptPush, fromBase64Url, isPushEndpoint, isPushTarget, sendPush, toBase64Url, vapidAuthorization, type PushTarget } from "@shared/push/webpush.ts";

// Esempio della specifica (RFC 8291, appendice A).
const RFC = {
  text: "When I grow up, I want to be a watermelon",
  ours: { d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", pub: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8" },
  theirs: { d: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", pub: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4" },
  auth: "BTBZMqHH6r4Tts7J_aSIgg", salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
};
const curve = { name: "ECDH", namedCurve: "P-256" };
async function pairOf({ d, pub }: { d: string; pub: string }): Promise<CryptoKeyPair> {
  const raw = fromBase64Url(pub);
  const point = { kty: "EC", crv: "P-256", x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) };
  return { privateKey: await crypto.subtle.importKey("jwk", { ...point, d }, curve, true, ["deriveBits"]), publicKey: await crypto.subtle.importKey("jwk", point, curve, true, []) };
}
const target: PushTarget = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: RFC.theirs.pub, auth: RFC.auth };

describe("notifiche: cifratura e firma", () => {
  it("cifra come l'esempio della specifica", async () => {
    const body = await encryptPush(target, RFC.text, { salt: fromBase64Url(RFC.salt), pair: await pairOf(RFC.ours) });
    expect(toBase64Url(body)).toBe(RFC.body);
  });

  it("sale e chiavi cambiano a ogni invio", async () => {
    const [a, b] = await Promise.all([encryptPush(target, "ciao"), encryptPush(target, "ciao")]);
    expect(toBase64Url(a)).not.toBe(toBase64Url(b));
  });

  it("la firma si verifica con la chiave pubblica, dura meno di un giorno e non contiene email", async () => {
    const keys = await createPushKeys();
    const now = new Date("2026-10-10T08:00:00Z");
    const header = await vapidAuthorization(target.endpoint, keys, "https://server.test", now);
    const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(keys.public_key);
    const [h, p, s] = token.split(".");
    const pub = await crypto.subtle.importKey("raw", fromBase64Url(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, fromBase64Url(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(p)));
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.exp - now.getTime() / 1000).toBeLessThanOrEqual(86_400);
    expect(JSON.stringify(claims)).not.toContain("@");
  });

  it("accetta solo gli indirizzi dei servizi dei browser", () => {
    expect(["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/Q", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"].every(isPushEndpoint)).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evilnotify.windows.com.test/", "https://127.0.0.1/", "https://a:b@fcm.googleapis.com/", "https://fcm.googleapis.com:8443/", "", null]) expect(isPushEndpoint(bad)).toBe(false);
    expect(isPushTarget({ ...target, auth: "AAAA" })).toBe(false);
    expect(isPushTarget({ ...target, p256dh: "AAAA" })).toBe(false);
  });

  it("un dispositivo che non c'è più si riconosce; un servizio fermo no", async () => {
    const keys = await createPushKeys();
    const answer = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    const send = (fetcher: typeof fetch) => sendPush(target, { title: "x" }, keys, "https://server.test", { ttl: 60, fetcher });
    expect(await send(answer(201))).toEqual({ ok: true });
    expect(await send(answer(410))).toEqual({ ok: false, gone: true, status: 410 });
    expect(await send(answer(503))).toEqual({ ok: false, gone: false, status: 503 });
    expect(await send((async () => { throw new Error("rete"); }) as unknown as typeof fetch)).toEqual({ ok: false, gone: false, status: 0 });
  });
});
