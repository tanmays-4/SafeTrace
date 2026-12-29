import { describe, expect, it } from 'vitest';
import { HarParseError, parseHar } from '@safetrace/core';

describe('parseHar', () => {
  it('rejects non-JSON and non-HAR input with a readable error', () => {
    expect(() => parseHar('nope')).toThrow(HarParseError);
    expect(() => parseHar('{"foo":1}')).toThrow(/log/);
    expect(() => parseHar('{"log":{"entries":[{}]}}')).toThrow(/Entry 0/);
  });

  it('fills in missing header arrays', () => {
    const har = parseHar(JSON.stringify({ log: { entries: [{ startedDateTime: '2026-01-01T00:00:00Z', time: 1, request: { method: 'GET', url: 'https://a/' }, response: { status: 200 } }] } }));
    expect(har.log.entries[0]!.request.headers).toEqual([]);
    expect(har.log.entries[0]!.response.content).toEqual({});
  });
});
