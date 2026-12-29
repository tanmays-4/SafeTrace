import { describe, expect, it } from 'vitest';
import { buildHar, fakeJwt, makeRng, makeSampleHar, sanitize, type EntrySpec } from '@safetrace/core';
import { diagnose, sameDiagnosis } from '@safetrace/diagnose';

const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
const site = 'https://app.example.com';
const api = 'https://api.example.com';
const ok = (url: string, start: number, extra: Partial<EntrySpec> = {}): EntrySpec => ({
  url, start, resHeaders: { 'content-type': 'application/json', 'cache-control': 'no-store' }, ...extra,
});

function rulesFor(specs: EntrySpec[]): Map<string, number[]> {
  const har = buildHar([ok(`${site}/`, 0, { resHeaders: { 'content-type': 'text/html', 'cache-control': 'no-cache' } }), ...specs], T0);
  return new Map(diagnose(har).map((f) => [f.rule, f.evidence]));
}

describe('diagnosis rules', () => {
  it('a healthy page has no findings', () => {
    expect([...rulesFor([ok(`${site}/a`, 10), ok(`${api}/b`, 20, { reqHeaders: { origin: site }, resHeaders: { 'access-control-allow-origin': site } })]).keys()]).toEqual([]);
  });

  it('expired token: JWT exp before the request time', () => {
    const jwt = fakeJwt(makeRng(1), { exp: T0 / 1000 - 600 });
    const r = rulesFor([ok(`${api}/me`, 100, { status: 401, reqHeaders: { authorization: `Bearer ${jwt}` } })]);
    expect(r.get('expired-token')).toEqual([1]);
    expect(r.get('first-failure')).toEqual([1]);
  });

  it('a valid token is not reported', () => {
    const jwt = fakeJwt(makeRng(1), { exp: T0 / 1000 + 600 });
    expect(rulesFor([ok(`${api}/me`, 100, { reqHeaders: { authorization: `Bearer ${jwt}` } })]).has('expired-token')).toBe(false);
  });

  it('CORS: missing, mismatched, status 0 and failed preflight', () => {
    const r = rulesFor([
      ok(`${api}/1`, 10, { reqHeaders: { origin: site } }),
      ok(`${api}/2`, 20, { reqHeaders: { origin: site }, resHeaders: { 'access-control-allow-origin': 'https://evil.example' } }),
      { url: `${api}/3`, start: 30, status: 0, reqHeaders: { origin: site } },
      { url: `${api}/4`, method: 'OPTIONS', start: 40, status: 403, reqHeaders: { origin: site } },
    ]);
    expect(r.get('cors-failure')).toEqual([1, 2, 3, 4]);
  });

  it('redirect loop', () => {
    const r = rulesFor([
      { url: `${site}/a`, start: 10, status: 302, resHeaders: { location: '/b' } },
      { url: `${site}/b`, start: 20, status: 302, resHeaders: { location: `${site}/a` } },
      { url: `${site}/a`, start: 30, status: 302, resHeaders: { location: '/b' } },
    ]);
    expect(r.get('redirect-loop')).toEqual([1, 2]);
  });

  it('a normal redirect chain is not a loop', () => {
    const r = rulesFor([
      { url: `${site}/old`, start: 10, status: 301, resHeaders: { location: '/new' } },
      ok(`${site}/new`, 20),
    ]);
    expect(r.has('redirect-loop')).toBe(false);
  });

  it('429 rate limit', () => {
    expect(rulesFor([ok(`${api}/s`, 10, { status: 429, resHeaders: { 'retry-after': '5' } })]).get('rate-limited')).toEqual([1]);
  });

  it('cookies: SameSite=None without Secure, Secure over http, Lax cookie on cross-site request', () => {
    expect(rulesFor([ok(`${site}/c`, 10, { resHeaders: { 'set-cookie': 'a=1; SameSite=None' } })]).get('cookie-dropped')).toEqual([1]);
    expect(rulesFor([ok('http://app.example.com/c', 10, { resHeaders: { 'set-cookie': 'a=1; Secure' } })]).get('cookie-dropped')).toEqual([1]);
    const r = rulesFor([
      ok('https://w.other.example/init', 10, { reqHeaders: { origin: site }, resHeaders: { 'access-control-allow-origin': site, 'set-cookie': 'w=1; Secure; SameSite=Lax' } }),
      ok('https://w.other.example/state', 20, { reqHeaders: { origin: site }, resHeaders: { 'access-control-allow-origin': site } }),
    ]);
    expect(r.get('cookie-dropped')).toEqual([1, 2]);
  });

  it('mixed content', () => {
    expect(rulesFor([ok('http://cdn.example.com/x.jpg', 10, { reqHeaders: { referer: `${site}/` } })]).get('mixed-content')).toEqual([1]);
  });

  it('slow server vs slow network', () => {
    const r = rulesFor([
      ok(`${api}/slow`, 10, { timings: { wait: 3000, receive: 10 } }),
      ok(`${site}/big.mp4`, 20, { timings: { wait: 50, receive: 4000 } }),
    ]);
    expect(r.get('slow-server')).toEqual([1]);
    expect(r.get('slow-network')).toEqual([2]);
  });

  it('first failure and knock-on failures', () => {
    const r = rulesFor([ok(`${api}/a`, 10, { status: 500 }), ok(`${api}/b`, 20, { status: 404 }), ok(`${api}/c`, 30, { status: 503 })]);
    expect(r.get('first-failure')).toEqual([1]);
    expect(r.get('knock-on-failures')).toEqual([2, 3]);
    expect(r.get('server-error')).toEqual([1, 3]);
  });

  it('very large response and missing cache headers', () => {
    const r = rulesFor([
      ok(`${api}/export`, 10, { resBody: { mimeType: 'application/json', text: '', size: 5_000_000 } }),
      { url: `${site}/app.js`, start: 20, resHeaders: { 'content-type': 'application/javascript' } },
    ]);
    expect(r.get('large-response')).toEqual([1]);
    expect(r.get('missing-cache-headers')).toEqual([2]);
  });
});

describe('extra rules', () => {
  it('repeated identical GETs within 10 s', () => {
    const specs = Array.from({ length: 6 }, (_, i) => ok(`${api}/poll`, 10 + i * 100));
    expect(rulesFor(specs).get('duplicate-requests')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rulesFor(specs.slice(0, 4)).has('duplicate-requests')).toBe(false);
  });

  it('network errors that are not CORS', () => {
    const r = rulesFor([{ url: 'https://ads.example/x.js', start: 10, status: 0, error: 'net::ERR_BLOCKED_BY_CLIENT' }]);
    expect(r.get('network-error')).toEqual([1]);
    expect(r.has('cors-failure')).toBe(false);
  });
});

describe('diagnosis survives cleaning', () => {
  it('same findings before and after on the sample, including the expired token', () => {
    const har = makeSampleHar();
    const before = diagnose(har);
    const after = diagnose(sanitize(har).clean);
    expect(before.map((f) => f.rule)).toContain('expired-token');
    expect(sameDiagnosis(before, after)).toBe(true);
  });

  it('the expired-token rule reads JWT facts from the clean file, not the token', () => {
    const jwt = fakeJwt(makeRng(3), { exp: T0 / 1000 - 60 });
    const har = buildHar([ok(`${api}/me`, 0, { reqHeaders: { authorization: `Bearer ${jwt}` }, status: 401 })], T0);
    const { clean } = sanitize(har);
    expect(JSON.stringify(clean)).not.toContain(jwt);
    expect(diagnose(clean).map((f) => f.rule)).toContain('expired-token');
  });
});
