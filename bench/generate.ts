// Generated benchmark files: a plausible single-page-app session with harmless look-alikes
// (UUIDs, asset hashes, build ids, ETags, cursors), planted fake secrets, and 0-2 known faults.
import {
  buildHar, fakeAssetHash, fakeBuildId, fakeJwt, fakeSession, fakeUuid, makeRng, toBase64,
  type EntrySpec, type Har, type Rng,
} from '@safetrace/core';
import { plantSecrets, type Planted } from './plant.ts';

export const FAULTS = [
  'expired-token', 'cors-failure', 'redirect-loop', 'rate-limited', 'cookie-dropped', 'mixed-content',
  'slow-server', 'slow-network', 'large-response', 'missing-cache-headers', 'server-error',
] as const;
export type Fault = (typeof FAULTS)[number];

/** Faults that make requests fail, so first-failure / knock-on findings are expected alongside them. */
export const FAILING_FAULTS = new Set<Fault>(['expired-token', 'cors-failure', 'rate-limited', 'server-error']);

export interface GeneratedFile {
  id: number;
  har: Har;
  planted: Planted[];
  faults: Fault[];
}

interface Session {
  rng: Rng;
  site: string;
  api: string;
  cdn: string;
  origin: number; // epoch ms of the first request
  specs: EntrySpec[];
  clock: number; // ms since origin for the next request
  natural: Planted[]; // secrets that faults add on their own (an expired token, a dropped cookie)
}

const json = (o: unknown) => ({ mimeType: 'application/json', text: JSON.stringify(o) });

function tick(s: Session, min = 20, max = 300): number {
  s.clock += s.rng.int(min, max);
  return s.clock;
}

/** A healthy page load: document, hashed assets with cache headers, a few CORS API calls that succeed. */
function baseSession(rng: Rng, id: number): Session {
  const name = `app${id}`;
  const s: Session = {
    rng, site: `https://${name}.example.com`, api: `https://api.${name}.example.com`, cdn: `https://cdn.${name}.example.com`,
    origin: Date.UTC(2026, rng.int(0, 11), rng.int(1, 28), rng.int(0, 23), rng.int(0, 59)), specs: [], clock: 0, natural: [],
  };
  const build = fakeBuildId(rng);
  const assets = Array.from({ length: rng.int(3, 8) }, () => {
    const ext = rng.pick(['js', 'css', 'woff2', 'png', 'svg']);
    return { ext, path: `/static/${rng.pick(['main', 'vendor', 'chunk', 'logo', 'font'])}.${fakeAssetHash(rng)}.${ext}` };
  });
  const integrity = `sha384-${toBase64(fakeAssetHash(rng, 48))}`;
  s.specs.push({
    url: `${s.site}/`, start: 0,
    resHeaders: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', etag: `"${fakeAssetHash(rng, 32)}"`, 'x-request-id': fakeUuid(rng) },
    resBody: { mimeType: 'text/html', text: `<!doctype html><html><head><title>${name}</title><script id="__NEXT_DATA__" type="application/json">{"buildId":"${build}","page":"/"}</script>${assets.map((a) => `<link rel="preload" href="${s.cdn}${a.path}" integrity="${integrity}">`).join('')}</head><body><div id="app"></div></body></html>` },
    timings: { dns: rng.int(5, 40), connect: rng.int(10, 40), ssl: rng.int(10, 50), wait: rng.int(40, 200), receive: rng.int(2, 30) },
  });
  s.clock = 250;
  const mimes: Record<string, string> = { js: 'application/javascript', css: 'text/css', woff2: 'font/woff2', png: 'image/png', svg: 'image/svg+xml' };
  for (const a of assets) {
    s.specs.push({
      url: `${s.cdn}${a.path}`, start: tick(s, 1, 30), reqHeaders: { referer: `${s.site}/` },
      resHeaders: { 'content-type': mimes[a.ext]!, 'cache-control': 'public, max-age=31536000, immutable', etag: `"${fakeAssetHash(rng, 20)}"` },
      resBody: { mimeType: mimes[a.ext]!, text: a.ext === 'js' ? `!function(){var e="${fakeAssetHash(rng, 8)}";window.__v=e}();` : '', size: rng.int(800, 90_000) },
    });
  }
  const calls = rng.int(3, 10);
  for (let i = 0; i < calls; i++) {
    const resource = rng.pick(['items', 'profile', 'feed', 'settings', 'notifications', 'search']);
    const cursor = toBase64(JSON.stringify({ page: rng.int(1, 9), size: 20 }));
    s.specs.push({
      url: `${s.api}/v2/${resource}?limit=20&cursor=${encodeURIComponent(cursor)}&v=${fakeAssetHash(rng, 8)}`,
      start: tick(s),
      reqHeaders: { origin: s.site, accept: 'application/json', 'x-request-id': fakeUuid(rng), 'x-client-version': `1.${rng.int(0, 30)}.${rng.int(0, 9)}` },
      resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': s.site, 'cache-control': 'private, max-age=0', etag: `W/"${fakeAssetHash(rng, 16)}"`, 'x-amz-cf-id': toBase64(fakeAssetHash(rng, 42)) },
      resBody: json({
        requestId: fakeUuid(rng), buildId: build, checksum: fakeAssetHash(rng, 64), cacheKey: fakeBuildId(rng),
        traceId: fakeAssetHash(rng, 32), items: [{ id: fakeUuid(rng), title: `Item ${i}`, updatedAt: new Date(s.origin + s.clock).toISOString() }],
        next: cursor,
      }),
    });
  }
  return s;
}

/** Each fault comes in variants; some are deliberately hard (no JWT to read, wrong-cased headers...). */
function addFault(s: Session, fault: Fault): void {
  const { rng } = s;
  const now = () => Math.floor((s.origin + s.clock) / 1000);
  switch (fault) {
    case 'expired-token': {
      const variant = rng.int(0, 2);
      const token = fakeJwt(rng, { exp: now() - rng.int(60, 7 * 86400) });
      s.natural.push({ value: token, type: 'JWT', place: 'header', encoding: 'raw', key: 'fault', entry: -1 });
      for (let i = 0; i < rng.int(1, 3); i++) {
        const auth: Record<string, string> = variant === 2 ? { cookie: `access_token=${token}` } : { authorization: `Bearer ${token}` };
        s.specs.push({
          url: `${s.api}/v2/orders/${fakeUuid(rng)}`, start: tick(s), reqHeaders: { origin: s.site, ...auth }, status: 401,
          resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': s.site, ...(variant === 1 ? { 'www-authenticate': 'Bearer error="invalid_token", error_description="The access token expired"' } : {}) },
          resBody: json({ error: 'unauthorized' }),
        });
      }
      break;
    }
    case 'cors-failure': {
      const variant = rng.int(0, 3);
      const url = `${s.api.replace('api.', 'partner-api.')}/v1/widgets`;
      if (variant === 0) s.specs.push({ url, start: tick(s), reqHeaders: { origin: s.site }, status: 200, resHeaders: { 'content-type': 'application/json' }, resBody: json({ ok: true }) });
      if (variant === 1) s.specs.push({ url, start: tick(s), reqHeaders: { origin: s.site }, status: 200, resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': 'https://other.example.net' }, resBody: json({ ok: true }) });
      if (variant === 2) s.specs.push({ url, start: tick(s), reqHeaders: { origin: s.site }, status: 0, error: 'net::ERR_FAILED', resHeaders: {} });
      if (variant === 3) s.specs.push({ url, method: 'OPTIONS', start: tick(s), reqHeaders: { origin: s.site, 'access-control-request-method': 'PUT' }, status: 403, resHeaders: { 'content-type': 'text/plain' } });
      break;
    }
    case 'redirect-loop': {
      const hops = rng.int(2, 3);
      const paths = Array.from({ length: hops }, (_, i) => `/${rng.pick(['login', 'account', 'sso', 'en', 'home'])}${i}`);
      for (let round = 0; round < 3; round++) {
        paths.forEach((p, i) => {
          s.specs.push({ url: `${s.site}${p}`, start: tick(s, 10, 60), status: rng.pick([301, 302, 307]), resHeaders: { location: `${s.site}${paths[(i + 1) % hops]}` } });
        });
      }
      break;
    }
    case 'rate-limited':
      for (let i = 0; i < rng.int(1, 4); i++) {
        s.specs.push({ url: `${s.api}/v2/search?q=${rng.pick(['shoes', 'bags', 'hats'])}`, start: tick(s, 5, 40), reqHeaders: { origin: s.site }, status: 429,
          resHeaders: { 'access-control-allow-origin': s.site, 'content-type': 'application/json', ...(rng.chance(0.5) ? { 'retry-after': String(rng.int(1, 120)) } : {}) }, resBody: json({ error: 'too many requests' }) });
      }
      break;
    case 'cookie-dropped': {
      const variant = rng.int(0, 2);
      const name = rng.pick(['pref', 'consent', 'cart_id', 'locale']);
      const value = fakeSession(rng);
      s.natural.push({ value, type: 'SESSION', place: 'header', encoding: 'raw', key: 'fault', entry: -1 });
      if (variant === 0) {
        s.specs.push({ url: `${s.site}/api/consent`, method: 'POST', start: tick(s), resHeaders: { 'set-cookie': `${name}=${value}; Path=/; SameSite=None` } });
      } else if (variant === 1) {
        s.specs.push({ url: `${s.site.replace('https:', 'http:')}/legacy/set`, start: tick(s), resHeaders: { 'set-cookie': `${name}=${value}; Path=/; Secure` } });
      } else {
        const host = `https://widgets.${rng.pick(['thirdparty', 'embedco', 'partnerhub'])}.example`;
        s.specs.push({ url: `${host}/init`, start: tick(s), reqHeaders: { origin: s.site }, resHeaders: { 'access-control-allow-origin': s.site, 'access-control-allow-credentials': 'true', 'set-cookie': `${name}=${value}; Path=/; Secure; SameSite=Lax` } });
        s.specs.push({ url: `${host}/state`, start: tick(s), reqHeaders: { origin: s.site }, resHeaders: { 'access-control-allow-origin': s.site, 'access-control-allow-credentials': 'true', 'content-type': 'application/json' }, resBody: json({ state: 'new' }) });
      }
      break;
    }
    case 'mixed-content':
      for (let i = 0; i < rng.int(1, 3); i++) {
        s.specs.push({ url: `http://${rng.pick(['img', 'media', 'static'])}.legacy-cdn.example/${fakeAssetHash(rng)}.jpg`, start: tick(s), reqHeaders: { referer: `${s.site}/` },
          resHeaders: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=3600' } });
      }
      break;
    case 'slow-server':
      s.specs.push({ url: `${s.api}/v2/report`, start: tick(s), reqHeaders: { origin: s.site }, resHeaders: { 'access-control-allow-origin': s.site, 'content-type': 'application/json' },
        resBody: json({ rows: [] }), timings: { wait: rng.int(1500, 9000), receive: rng.int(5, 50) } });
      break;
    case 'slow-network':
      s.specs.push({ url: `${s.cdn}/media/${fakeAssetHash(rng)}.mp4`, start: tick(s), reqHeaders: { referer: `${s.site}/` }, resHeaders: { 'content-type': 'video/mp4', 'cache-control': 'max-age=86400' },
        timings: rng.chance(0.5) ? { dns: rng.int(300, 1500), connect: rng.int(400, 2000), ssl: rng.int(300, 1500), wait: rng.int(50, 200), receive: rng.int(100, 400) } : { wait: rng.int(60, 200), receive: rng.int(1500, 6000) } });
      break;
    case 'large-response':
      s.specs.push({ url: `${s.api}/v2/export?all=true`, start: tick(s), reqHeaders: { origin: s.site }, resHeaders: { 'access-control-allow-origin': s.site, 'content-type': 'application/json' },
        resBody: { mimeType: 'application/json', text: '', size: rng.int(2_100_000, 40_000_000) } });
      break;
    case 'missing-cache-headers':
      for (let i = 0; i < rng.int(1, 3); i++) {
        const ext = rng.pick(['js', 'css', 'png']);
        s.specs.push({ url: `${s.cdn}/assets/${rng.pick(['legacy', 'plugin', 'theme'])}.${ext}`, start: tick(s), reqHeaders: { referer: `${s.site}/` },
          resHeaders: { 'content-type': ext === 'png' ? 'image/png' : ext === 'css' ? 'text/css' : 'application/javascript' } });
      }
      break;
    case 'server-error':
      s.specs.push({ url: `${s.api}/v2/checkout`, method: 'POST', start: tick(s), reqHeaders: { origin: s.site, 'content-type': 'application/json' }, reqBody: json({ items: 2 }),
        status: rng.pick([500, 502, 503, 504]), resHeaders: { 'access-control-allow-origin': s.site, 'content-type': 'text/html' }, resBody: { mimeType: 'text/html', text: '<h1>Internal error</h1>' } });
      break;
  }
}

export function generateFile(id: number, seed: number): GeneratedFile {
  const rng = makeRng(seed);
  const s = baseSession(rng, id);
  const faultCount = rng.int(0, 2);
  const faults: Fault[] = [];
  while (faults.length < faultCount) {
    const f = rng.pick(FAULTS);
    if (!faults.includes(f)) faults.push(f);
  }
  for (const f of faults) addFault(s, f);
  const har = buildHar(s.specs, s.origin, `app${id}`);
  const planted = [...s.natural, ...plantSecrets(har, rng, rng.int(3, 8), s.origin)];
  return { id, har, planted, faults };
}

/** Fixed-seed split: about half the files go to the held-out set and are only used for final numbers. */
export function splitOf(id: number): 'dev' | 'heldout' {
  return makeRng(20261229 + id * 7919).next() < 0.5 ? 'dev' : 'heldout';
}
