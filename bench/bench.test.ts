// Sanity checks on the benchmark machinery itself (not on the scores).
import { describe, expect, it } from 'vitest';
import { generateFile, splitOf } from './generate.ts';
import { scoreFile } from './evaluate.ts';

describe('benchmark machinery', () => {
  it('generation is deterministic for a seed', () => {
    expect(JSON.stringify(generateFile(3, 1003))).toBe(JSON.stringify(generateFile(3, 1003)));
  });

  it('the split is fixed and roughly half/half', () => {
    const held = Array.from({ length: 240 }, (_, i) => splitOf(i)).filter((s) => s === 'heldout').length;
    expect(held).toBeGreaterThan(90);
    expect(held).toBeLessThan(150);
  });

  it('a planted secret left in the file counts as missed', () => {
    const file = generateFile(5, 1005);
    const fake = { value: 'NotASecretPattern', type: 'SECRET' as const, place: 'html' as const, encoding: 'raw' as const, key: 'x', entry: 0 };
    file.har.log.entries[0]!.response.content.text += ` ${fake.value}`;
    const score = scoreFile(file.har, [...file.planted, fake]);
    expect(score.planted.at(-1)!.caught).toBe(false);
  });
});
