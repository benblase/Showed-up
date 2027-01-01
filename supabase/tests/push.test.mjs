// Prüft Verschlüsselung, Absenderausweis und Texte ohne Netz. Aufruf: npm i --no-save http_ece && node supabase/tests/push.test.mjs
import assert from 'node:assert/strict';
import { createECDH, randomBytes, createPublicKey, verify } from 'node:crypto';
import { copyFileSync, rmSync } from 'node:fs';
import * as ece from 'http_ece';

const dir = new URL('../functions/push/', import.meta.url);
copyFileSync(new URL('../../sports.js', import.meta.url), new URL('sports.js', dir));
const { newKeys, send } = await import(new URL('webpush.js', dir));
const { textFor } = await import(new URL('texts.js', dir));
rmSync(new URL('sports.js', dir));

const phone = createECDH('prime256v1'); phone.generateKeys();
const auth = randomBytes(16);
const keys = await newKeys();
let sent;
await send({ endpoint: 'https://web.push.apple.com/abc', p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') }, 'Lena 🔥',
  { keys, subject: 'https://example.com/', ttl: 60, fetch: async (url, o) => { sent = { url, ...o }; return new Response(null, { status: 201 }); } });
assert.equal(ece.decrypt(Buffer.from(sent.body), { version: 'aes128gcm', privateKey: phone, authSecret: auth }).toString(), 'Lena 🔥');
const [, t, k] = sent.headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
const [h, c, s] = t.split('.');
const raw = Buffer.from(k, 'base64url');
const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
assert(verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://web.push.apple.com');

const now = new Date('2027-01-05T12:00:00Z');
const job = (kind, data = {}, actor = 'Lena') => { const x = textFor({ kind, actor, actor_id: 'p', ref: 'r', data }, now); return `${x.title} | ${x.body} | ${x.open}`; };
assert.deepEqual([
  job('start', { sport: 'padel' }), job('start', { sport: 'neu' }), job('done', { sport: 'run', minutes: 70 }), job('done', { sport: 'steps', minutes: 0 }),
  job('comment', { body: 'Stark!', mine: true, session: 's' }), job('comment', { body: 'Ja', mine: false, session: 's' }),
  job('reaction', { emoji: '🔥', sport: 'padel', day: '2027-01-05' }), job('reaction', { emoji: '🔥', sport: 'open', day: '2026-03-03' }), job('reaction', { emoji: '🔥', sport: 'gym', day: '2027-01-01' }),
  job('request', {}, 'Ozan'), job('accepted', {}, 'Ozan'),
], [
  'Lena trainiert gerade | Padel | person/p', 'Lena trainiert gerade | Eben eingecheckt | person/p', 'Lena hat trainiert | 1h 10m Joggen | feed', 'Lena hat trainiert | 20.000 Schritte | feed',
  'Lena hat kommentiert | Stark! | comments/s', 'Lena hat auch kommentiert | Ja | comments/s',
  '🔥 von Lena | Für Padel heute | session/r', '🔥 von Lena | Für dein Training am 3. März | session/r', '🔥 von Lena | Für Fitnessstudio am Freitag | session/r',
  'Ozan will in deine Crew | Tippe, um zu antworten. | friends', 'Ozan ist jetzt in deiner Crew | Ihr seht ab jetzt eure Trainings. | person/p',
]);
console.log('Push-Versand und Texte in Ordnung');
