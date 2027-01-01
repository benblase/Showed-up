// Web Push ohne fremde Bibliothek: Verschlüsselung nach RFC 8291 (aes128gcm) und Absenderausweis nach RFC 8292 (VAPID).
const utf8 = (s) => new TextEncoder().encode(s);
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
export const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

export async function newKeys() {
  const pair = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
  return {
    public_key: b64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    private_key: b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  };
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

export async function encrypt(text, { p256dh, auth }) {
  const theirs = unb64(p256dh);
  const pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, ECDH, false, []) }, pair.privateKey, 256));
  const secret = await hkdf(unb64(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body); // Blockgröße 4096
}

// Ausweis je Push-Dienst, 12 Stunden gültig. Apple will ihn nicht öfter als stündlich neu.
const passes = new Map();
async function pass(origin, keys, subject) {
  const old = passes.get(origin);
  if (old && old.until > Date.now()) return old.jwt;
  const head = b64(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(utf8(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('pkcs8', unb64(keys.private_key), ECDSA, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(`${head}.${claims}`));
  const jwt = `${head}.${claims}.${b64(sig)}`;
  passes.set(origin, { jwt, until: Date.now() + 11 * 3600e3 });
  return jwt;
}

export async function send(device, text, { keys, subject, ttl, fetch: request = fetch }) {
  return request(device.endpoint, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10e3),
    headers: {
      TTL: String(ttl), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      Authorization: `vapid t=${await pass(new URL(device.endpoint).origin, keys, subject)}, k=${keys.public_key}`,
    },
    body: await encrypt(text, device),
  });
}
