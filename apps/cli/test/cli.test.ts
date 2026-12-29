import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeSampleHar, sanitize } from '@safetrace/core';
import { EXIT, run } from '../src/main.ts';

function quietRun(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(args, (s) => out.push(s), (s) => err.push(s));
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('safetrace CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'safetrace-'));
  const input = join(dir, 'in.har');
  writeFileSync(input, JSON.stringify(makeSampleHar()));

  it('clean writes a file with no original secrets and exits 0', () => {
    const output = join(dir, 'out.har');
    const report = join(dir, 'report.html');
    const r = quietRun(['clean', input, '-o', output, '--report', report]);
    expect(r.code).toBe(EXIT.OK);
    const cleanText = readFileSync(output, 'utf8');
    for (const red of sanitize(makeSampleHar()).redactions) expect(cleanText).not.toContain(red.original);
    expect(readFileSync(report, 'utf8')).toContain('SafeTrace report');
  });

  it('diagnose exits 1 when it finds errors, with the findings printed', () => {
    const r = quietRun(['diagnose', input]);
    expect(r.code).toBe(EXIT.PROBLEMS);
    expect(r.out).toContain('Expired token');
  });

  it('diagnose --json prints parseable findings', () => {
    const r = quietRun(['diagnose', input, '--json']);
    expect(JSON.parse(r.out).length).toBeGreaterThan(3);
  });

  it('exits 2 on bad usage or an invalid file', () => {
    expect(quietRun([]).code).toBe(EXIT.USAGE);
    expect(quietRun(['clean', input]).code).toBe(EXIT.USAGE);
    const bad = join(dir, 'bad.har');
    writeFileSync(bad, '{"not":"a har"}');
    const r = quietRun(['diagnose', bad]);
    expect(r.code).toBe(EXIT.USAGE);
    expect(r.err).toContain('Invalid HAR');
  });
});
