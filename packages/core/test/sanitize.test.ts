import { describe, expect, it } from 'vitest';
import {
  buildHar, fakeApiKey, fakeEmail, fakeJwt, fakeSession, findLeaks, makeRng, makeSampleHar, sanitize, toBase64,
} from '@safetrace/core';

function fixture() {
  const rng = makeRng(1);
  const jwt = fakeJwt(rng, { exp: 1_700_000_000 });
  const session = fakeSession(rng);
  const key = fakeApiKey(rng, 'github');
  const email = fakeEmail(rng);
  const har = buildHar([
    { url: `https://a.example/api?access_token=${jwt}`, start: 0, reqHeaders: { cookie: `sid=${session}; theme=dark` } },
    { url: 'https://a.example/api/2', start: 10, reqHeaders: { authorization: `Bearer ${jwt}` },
      resBody: { mimeType: 'application/json', text: JSON.stringify({ nested: { deeper: { apiKey: key } }, user: email }) } },
    { url: 'https://a.example/form', method: 'POST', start: 20,
      reqBody: { mimeType: 'application/x-www-form-urlencoded', text: `email=${encodeURIComponent(email)}&blob=${encodeURIComponent(toBase64(JSON.stringify({ token: key })))}` } },
  ]);
  return { har, jwt, session, key, email };
}

describe('sanitize', () => {
  it('replaces the same secret with the same label everywhere', () => {
    const { har, jwt } = fixture();
    const { clean, redactions, ok } = sanitize(har);
    expect(ok).toBe(true);
    const r = redactions.find((x) => x.original === jwt)!;
    expect(r.label).toMatch(/^<JWT_\d+>$/);
    expect(clean.log.entries[0]!.request.url).toContain(r.label);
    expect(clean.log.entries[1]!.request.headers[0]!.value).toBe(`Bearer ${r.label}`);
  });

  it('uses counters, never hashes, and keeps safe facts', () => {
    const { har } = fixture();
    const { clean } = sanitize(har);
    const facts = clean.log._safetrace!.redactions;
    expect(facts.map((f) => f.label)).toContain('<JWT_1>');
    const jwt = facts.find((f) => f.type === 'JWT')!;
    expect(jwt.jwt).toMatchObject({ alg: 'HS256', exp: 1_700_000_000 });
    expect(jwt.length).toBeGreaterThan(100);
  });

  it('finds secrets in nested JSON, form bodies and base64 inside form bodies', () => {
    const { har, key, email, session } = fixture();
    const { clean } = sanitize(har);
    const text = JSON.stringify(clean);
    for (const v of [key, email, session]) expect(text).not.toContain(v);
    expect(text).toContain('theme=dark'); // harmless cookie untouched
    // base64 blob was decoded, cleaned and re-encoded
    expect(findLeaks(clean, [{ label: 'k', value: key }])).toEqual([]);
  });

  it('leaves values the user unticked, and the leak check ignores them', () => {
    const { har, session } = fixture();
    const first = sanitize(har);
    const label = first.redactions.find((r) => r.original === session)!.label;
    const second = sanitize(har, { keep: [label] });
    expect(JSON.stringify(second.clean)).toContain(session);
    expect(second.ok).toBe(true);
    // other labels are unchanged
    expect(second.redactions.map((r) => r.label)).toEqual(first.redactions.map((r) => r.label));
  });

  it('leak check catches a secret in raw, URL-encoded and base64 form', () => {
    const secret = 'Zx9-Secret+Value/123';
    for (const form of [secret, encodeURIComponent(secret), toBase64(`pre ${secret} post`)]) {
      const har = buildHar([{ url: 'https://a.example/', start: 0, resBody: { mimeType: 'text/plain', text: `x ${form} y` } }]);
      expect(findLeaks(har, [{ label: '<S_1>', value: secret }]).length, form).toBeGreaterThan(0);
    }
  });

  it('cleans the built-in sample with zero leaks and keeps look-alikes', () => {
    const har = makeSampleHar();
    const { clean, ok, redactions } = sanitize(har);
    expect(ok).toBe(true);
    expect(redactions.length).toBeGreaterThanOrEqual(8);
    const html = clean.log.entries[0]!.response.content.text!;
    expect(html).toMatch(/"buildId":"[A-Za-z0-9_-]{21}"/); // build id is not a secret
  });

  it('does not touch base64 image bodies', () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const har = buildHar([{ url: 'https://a.example/i.png', start: 0, resBody: { mimeType: 'image/png', text: png, encoding: 'base64' } }]);
    expect(sanitize(har).clean.log.entries[0]!.response.content.text).toBe(png);
  });
});
