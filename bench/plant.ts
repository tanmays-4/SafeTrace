// Plants fake secrets into a HAR file at random places and in random encodings, and records exactly
// what was planted, so the right answer is known when we measure what SafeTrace caught.
import {
  fakeApiKey, fakeCard, fakeCsrf, fakeEmail, fakeGenericSecret, fakeJwt, fakeOAuthCode, fakePassword, fakePhone,
  fakeSession, toBase64, type Har, type HarEntry, type Rng,
} from '@safetrace/core';

/** Planted types. These are the "truth" categories reported in the benchmark. */
export const PLANT_TYPES = ['JWT', 'API_KEY', 'SESSION', 'PASSWORD', 'OAUTH', 'TOKEN', 'SECRET', 'EMAIL', 'PHONE', 'CARD'] as const;
export type PlantType = (typeof PLANT_TYPES)[number];

export type Encoding = 'raw' | 'url' | 'base64';
export type Place = 'header' | 'cookie' | 'query' | 'json-request' | 'form' | 'json-response' | 'html' | 'path' | 'base64-blob';

export interface Planted {
  value: string;
  type: PlantType;
  place: Place;
  encoding: Encoding;
  key: string;
  entry: number;
}

export function makeSecret(rng: Rng, type: PlantType, now: number): string {
  switch (type) {
    // Planted tokens are valid (future exp) so they do not create an expired-token fault of their own.
    case 'JWT': return fakeJwt(rng, { exp: Math.floor(now / 1000) + rng.int(3600, 7 * 86400) });
    case 'API_KEY': return fakeApiKey(rng);
    case 'SESSION': return fakeSession(rng);
    case 'PASSWORD': return fakePassword(rng);
    case 'OAUTH': return fakeOAuthCode(rng);
    case 'TOKEN': return fakeCsrf(rng);
    case 'SECRET': return fakeGenericSecret(rng);
    case 'EMAIL': return fakeEmail(rng);
    case 'PHONE': return fakePhone(rng);
    case 'CARD': return fakeCard(rng);
  }
}

/**
 * Key names a real app might use for each type, plus deliberately neutral ones ("data", "ref", "info")
 * so detection cannot rely on names alone.
 */
const KEYS: Record<PlantType, string[]> = {
  JWT: ['access_token', 'idToken', 'auth', 'data', 'jwt'],
  API_KEY: ['api_key', 'x-api-key', 'key', 'config', 'clientKey'],
  SESSION: ['session', 'sid', 'connect.sid', 'state_blob', 'u'],
  PASSWORD: ['password', 'pwd', 'new_password', 'passphrase', 'pass'],
  OAUTH: ['code', 'access_token', 'oauth_token', 'refresh_token', 'grant'],
  TOKEN: ['csrf_token', 'x-csrf-token', 'authenticity_token', 'xsrf', 'nonce_value'],
  SECRET: ['client_secret', 'secret', 'signing_key', 'ref', 'blob'],
  EMAIL: ['email', 'username', 'contact', 'user', 'to'],
  PHONE: ['phone', 'mobile', 'contact_number', 'tel', 'note'],
  CARD: ['card_number', 'cardNumber', 'pan', 'cc', 'payment'],
};

export const PLACES: Place[] = ['header', 'cookie', 'query', 'json-request', 'form', 'json-response', 'html', 'path', 'base64-blob'];

function encode(value: string, encoding: Encoding): string {
  if (encoding === 'url') return encodeURIComponent(value);
  if (encoding === 'base64') return toBase64(value);
  return value;
}

function setHeader(headers: HarEntry['request']['headers'], name: string, value: string): void {
  const existing = headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  if (existing) existing.value = `${existing.value}; ${value}`;
  else headers.push({ name, value });
}

function addQuery(entry: HarEntry, key: string, value: string): void {
  const sep = entry.request.url.includes('?') ? '&' : '?';
  entry.request.url += `${sep}${encodeURIComponent(key)}=${value}`;
  entry.request.queryString = [...(entry.request.queryString ?? []), { name: key, value }];
}

function addJsonField(text: string | undefined, key: string, value: string): string {
  let obj: Record<string, unknown> = {};
  try {
    const parsed = text ? JSON.parse(text) : {};
    obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : { items: parsed };
  } catch {
    obj = {};
  }
  obj[key] = value;
  return JSON.stringify(obj);
}

/** Put one secret somewhere in the file. Returns what was planted (or null if the place did not fit). */
export function plantOne(har: Har, rng: Rng, type: PlantType, now: number, places: readonly Place[] = PLACES): Planted | null {
  const entries = har.log.entries;
  if (entries.length === 0) return null;
  const index = rng.int(0, entries.length - 1);
  const entry = entries[index]!;
  const value = makeSecret(rng, type, now);
  const key = rng.pick(KEYS[type]);
  let place = rng.pick(places);
  // Changing the URL of a redirect would break the redirect chain we may be testing; use a header instead.
  if ((place === 'path' || place === 'query') && entry.response.status >= 300 && entry.response.status < 400) place = 'header';
  // Free text and paths are only realistic raw; headers rarely URL-encode.
  let encoding: Encoding = rng.pick(['raw', 'raw', 'url', 'base64'] as const);
  if (place === 'html' || place === 'path' || place === 'base64-blob') encoding = 'raw';
  const written = encode(value, encoding);
  const req = entry.request;
  const res = entry.response;
  switch (place) {
    case 'header':
      if (key === 'auth' || key === 'access_token') req.headers.push({ name: 'Authorization', value: `Bearer ${written}` });
      else req.headers.push({ name: key.startsWith('x-') ? key : `x-${key}`, value: written });
      break;
    case 'cookie':
      setHeader(req.headers, 'Cookie', `${key}=${written}`);
      break;
    case 'query':
      addQuery(entry, key, encoding === 'raw' ? encodeURIComponent(value) : written);
      break;
    case 'json-request':
      req.method = req.method === 'GET' ? 'POST' : req.method;
      req.postData = { mimeType: 'application/json', text: addJsonField(req.postData?.text, key, written) };
      break;
    case 'form': {
      req.method = 'POST';
      const prev = req.postData?.mimeType?.includes('urlencoded') ? `${req.postData.text}&` : '';
      req.postData = { mimeType: 'application/x-www-form-urlencoded', text: `${prev}${encodeURIComponent(key)}=${encodeURIComponent(written)}` };
      break;
    }
    case 'json-response':
      res.content = { ...res.content, mimeType: 'application/json', text: addJsonField(res.content.encoding ? undefined : res.content.text, key, written) };
      delete res.content.encoding;
      break;
    case 'html': {
      const snippet = rng.pick([
        `<p>Contact: ${value}</p>`,
        `<script>window.__CONFIG__ = {"${key}": "${value}"};</script>`,
        `<!-- debug ${value} -->`,
        `<div data-${key.replace(/[^a-z]/gi, '').toLowerCase() || 'x'}="${value}"></div>`,
      ]);
      const base = res.content.encoding ? '' : (res.content.text ?? '');
      res.content = { ...res.content, mimeType: res.content.mimeType?.includes('html') ? res.content.mimeType : 'text/html', text: base + snippet };
      delete res.content.encoding;
      break;
    }
    case 'path': {
      try {
        const url = new URL(req.url);
        url.pathname = `${url.pathname.replace(/\/$/, '')}/${rng.pick(['reset', 'verify', 'share', 'u'])}/${encodeURIComponent(value)}`;
        req.url = url.href;
      } catch {
        return null;
      }
      break;
    }
    case 'base64-blob': {
      // A base64-encoded JSON object holding the secret, as some apps store state in cookies or headers.
      const blob = toBase64(JSON.stringify({ [key]: value, v: 1 }));
      if (rng.chance(0.5)) setHeader(req.headers, 'Cookie', `${rng.pick(['state', 'prefs', 'ctx'])}=${blob}`);
      else req.headers.push({ name: rng.pick(['x-context', 'x-client-state']), value: blob });
      break;
    }
  }
  return { value, type, place, encoding, key, entry: index };
}

/** Plant `count` secrets of random types. */
export function plantSecrets(har: Har, rng: Rng, count: number, now: number, places: readonly Place[] = PLACES): Planted[] {
  const out: Planted[] = [];
  for (let i = 0; i < count; i++) {
    const planted = plantOne(har, rng, rng.pick(PLANT_TYPES), now, places);
    if (planted) out.push(planted);
  }
  return out;
}
