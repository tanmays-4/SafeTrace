// The built-in sample: a small, made-up session of a shop's web app with typical secrets
// and typical faults. Generated at run time from a fixed seed, so nothing secret-looking is committed.
import { buildHar, type EntrySpec } from './builder.ts';
import { toBase64 } from './encoding.ts';
import { fakeApiKey, fakeAssetHash, fakeBuildId, fakeCard, fakeCsrf, fakeEmail, fakeJwt, fakePassword, fakePhone, fakeSession, fakeUuid, makeRng } from './fakes.ts';
import type { Har } from './har.ts';

export function makeSampleHar(seed = 7): Har {
  const rng = makeRng(seed);
  const origin = Date.UTC(2026, 0, 15, 9, 0, 0);
  const t = (ms: number) => Math.floor((origin + ms) / 1000);
  const site = 'https://shop.example.com';
  const api = 'https://api.shop.example.com';
  const email = fakeEmail(rng);
  const password = fakePassword(rng);
  const session = fakeSession(rng);
  const csrf = fakeCsrf(rng);
  const goodJwt = fakeJwt(rng, { exp: t(60 * 60 * 1000) });
  const expiredJwt = fakeJwt(rng, { exp: t(-5 * 60 * 1000) });
  const mapsKey = fakeApiKey(rng, 'google');
  const build = fakeBuildId(rng);
  const jsHash = fakeAssetHash(rng, 10);
  const cssHash = fakeAssetHash(rng, 10);
  const prefs = toBase64(JSON.stringify({ email, theme: 'dark' }));
  const json = (o: unknown) => ({ mimeType: 'application/json', text: JSON.stringify(o) });
  const cookie = `sid=${session}; prefs=${prefs}; _ga=GA1.1.${rng.int(100000000, 999999999)}.${t(0)}`;

  const specs: EntrySpec[] = [
    { url: `${site}/`, start: 0, resHeaders: { 'content-type': 'text/html', 'cache-control': 'no-cache' },
      resBody: { mimeType: 'text/html', text: `<!doctype html><html><head><title>Shop</title><script id="__DATA__" type="application/json">{"buildId":"${build}","mapsKey":"${mapsKey}"}</script><script src="/static/app.${jsHash}.js"></script></head><body>Contact: support@shop.example.com</body></html>` },
      timings: { dns: 20, connect: 30, ssl: 40, wait: 120, receive: 10 } },
    { url: `${site}/static/app.${jsHash}.js`, start: 260, resHeaders: { 'content-type': 'application/javascript', 'cache-control': 'public, max-age=31536000, immutable' },
      resBody: { mimeType: 'application/javascript', text: 'console.log("app");' } },
    { url: `${site}/static/style.${cssHash}.css`, start: 265, resHeaders: { 'content-type': 'text/css' },
      resBody: { mimeType: 'text/css', text: 'body{font-family:sans-serif}' } },
    { url: `http://cdn.shop.example.com/img/banner.png`, start: 270, resHeaders: { 'content-type': 'image/png', 'cache-control': 'max-age=600' },
      resBody: { mimeType: 'image/png', text: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', encoding: 'base64' } },
    { url: `${api}/v1/login`, method: 'POST', start: 900, reqHeaders: { 'content-type': 'application/json', origin: site, 'x-csrf-token': csrf },
      reqBody: json({ email, password, remember: true }),
      resHeaders: [['content-type', 'application/json'], ['access-control-allow-origin', site], ['access-control-allow-credentials', 'true'],
        ['set-cookie', `sid=${session}; Path=/; Secure; HttpOnly; SameSite=Lax`], ['set-cookie', `tracking=${fakeUuid(rng)}; Path=/; SameSite=None`]],
      resBody: json({ accessToken: goodJwt, user: { id: fakeUuid(rng), email, phone: fakePhone(rng) } }) },
    { url: `${api}/v1/cart`, start: 1500, reqHeaders: { authorization: `Bearer ${goodJwt}`, origin: site, cookie },
      resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': site },
      resBody: json({ items: [{ sku: 'TSHIRT-01', qty: 2 }], requestId: fakeUuid(rng) }) },
    { url: `${api}/v1/payment`, method: 'POST', start: 2600, reqHeaders: { authorization: `Bearer ${goodJwt}`, origin: site, 'content-type': 'application/x-www-form-urlencoded' },
      reqBody: { mimeType: 'application/x-www-form-urlencoded', text: `card=${encodeURIComponent(fakeCard(rng))}&name=Card+Holder&amount=42.00` },
      resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': site },
      resBody: json({ status: 'accepted' }), timings: { wait: 2800, receive: 20 } },
    { url: `${api}/v1/recommendations`, start: 5600, reqHeaders: { authorization: `Bearer ${expiredJwt}`, origin: site },
      status: 401, resHeaders: { 'content-type': 'application/json', 'www-authenticate': 'Bearer error="invalid_token"', 'access-control-allow-origin': site },
      resBody: json({ error: 'token expired' }) },
    { url: `${api}/v1/reviews`, start: 5700, reqHeaders: { authorization: `Bearer ${expiredJwt}`, origin: site },
      status: 401, resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': site }, resBody: json({ error: 'unauthorized' }) },
    { url: 'https://analytics.partner.example/collect', method: 'POST', start: 5800, reqHeaders: { origin: site },
      status: 200, resHeaders: { 'content-type': 'text/plain' }, resBody: { mimeType: 'text/plain', text: 'ok' } },
    { url: `${api}/v1/wishlist`, start: 5900, reqHeaders: { origin: site, accept: 'application/json' },
      resHeaders: { 'content-type': 'application/json' }, resBody: json({ items: [] }) },
    { url: `${api}/v1/search?q=shoes`, start: 6000, status: 429, reqHeaders: { origin: site },
      resHeaders: { 'retry-after': '30', 'access-control-allow-origin': site, 'content-type': 'application/json' }, resBody: json({ error: 'slow down' }) },
    { url: `${site}/account`, start: 6500, status: 302, resHeaders: { location: `${site}/login?next=%2Faccount` } },
    { url: `${site}/login?next=%2Faccount`, start: 6560, status: 302, resHeaders: { location: `${site}/account` } },
    { url: `${site}/account`, start: 6620, status: 302, resHeaders: { location: `${site}/login?next=%2Faccount` } },
    { url: `${site}/login?next=%2Faccount`, start: 6680, status: 302, resHeaders: { location: `${site}/account` } },
  ];
  return buildHar(specs, origin, 'Shop – checkout');
}
