import { describe, expect, it } from 'vitest';
import {
  base64Fragments, classifyKey, decodeBase64Text, fakeApiKey, fakeCard, fakeJwt, isJwt, looksRandom, luhnValid,
  makeRng, Matcher, parseJwt, scanFormats, toBase64, type ApiKeyKind,
} from '@safetrace/core';

const rng = () => makeRng(42);

describe('format detectors', () => {
  it('finds every vendor API key format', () => {
    const kinds: ApiKeyKind[] = ['aws', 'github', 'stripe', 'slack', 'google', 'openai', 'gitlab', 'sendgrid'];
    for (const kind of kinds) {
      const key = fakeApiKey(rng(), kind);
      const hits = scanFormats(`config = "${key}";`);
      expect(hits.map((h) => h.value), kind).toContain(key);
    }
  });

  it('reads JWT algorithm and expiry without verifying', () => {
    const token = fakeJwt(rng(), { exp: 1_800_000_000, alg: 'RS256' });
    expect(isJwt(token)).toBe(true);
    expect(parseJwt(token)).toMatchObject({ alg: 'RS256', exp: 1_800_000_000 });
    expect(scanFormats(`Bearer ${token}`)[0]).toMatchObject({ type: 'JWT', value: token });
  });

  it('accepts Luhn-valid card numbers and rejects digit runs inside hashes', () => {
    const card = fakeCard(rng());
    expect(luhnValid(card.replace(/\D/g, ''))).toBe(true);
    expect(scanFormats(`card: ${card}`).some((h) => h.type === 'CARD')).toBe(true);
    expect(scanFormats('checksum a2381770876397459b').some((h) => h.type === 'CARD')).toBe(false);
    expect(luhnValid('4111111111111112')).toBe(false);
  });

  it('finds emails but not retina image names', () => {
    expect(scanFormats('mail alice@example.org now').map((h) => h.type)).toEqual(['EMAIL']);
    expect(scanFormats('/img/logo@2x.png')).toEqual([]);
  });

  it('finds formatted phone numbers but not timestamps', () => {
    expect(scanFormats('call (415) 555-0123').map((h) => h.type)).toEqual(['PHONE']);
    expect(scanFormats('ts=1735450000000')).toEqual([]);
  });
});

describe('entropy and names', () => {
  it('treats random tokens as random, but not UUIDs, hex hashes or words', () => {
    expect(looksRandom('q8Zt3LxP0vN7aR2mK9sBwE4y')).toBe(true);
    expect(looksRandom('3f1c2b9e-8d7a-4c1b-9e2f-0a1b2c3d4e5f')).toBe(false);
    expect(looksRandom('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08')).toBe(false);
    expect(looksRandom('addEventListenerForWindow')).toBe(false);
  });

  it('classifies key names', () => {
    expect(classifyKey('accessToken', 'json')).toBe('TOKEN');
    expect(classifyKey('PHPSESSID', 'cookie')).toBe('SESSION');
    expect(classifyKey('x-api-key', 'header')).toBe('API_KEY');
    expect(classifyKey('token_type', 'json')).toBe('NEUTRAL');
    expect(classifyKey('requestId', 'json')).toBe('SAFE');
    expect(classifyKey('code', 'query')).toBe('OAUTH');
    expect(classifyKey('code', 'json')).toBe('NEUTRAL');
  });
});

describe('encodings', () => {
  it('round-trips base64 text and refuses binary', () => {
    expect(decodeBase64Text(toBase64('{"a":"hello world"}'))).toBe('{"a":"hello world"}');
    expect(decodeBase64Text('iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB')).toBeNull();
  });

  it('base64 fragments find a value inside a larger base64 blob at any alignment', () => {
    const secret = 'S3cr3tValue-12345';
    for (const prefix of ['', 'x', 'xy', 'xyz']) {
      const blob = toBase64(`${prefix}{"k":"${secret}"}`);
      expect(base64Fragments(secret).some((f) => blob.includes(f)), prefix).toBe(true);
    }
  });
});

describe('Matcher (Aho-Corasick)', () => {
  it('finds overlapping patterns and picks leftmost-longest for replacement', () => {
    const m = new Matcher(['abc', 'abcdef', 'cde', 'zz']);
    expect(m.findAll('xxabcdefyy').map((x) => m.patterns[x.pattern])).toEqual(['abc', 'cde', 'abcdef']);
    expect(m.findReplaceable('xxabcdefyy zz').map((x) => m.patterns[x.pattern])).toEqual(['abcdef', 'zz']);
  });

  it('handles non-ASCII text', () => {
    const m = new Matcher(['café', 'é!']);
    expect(m.findAll('un café! oui').length).toBe(2);
  });
});
