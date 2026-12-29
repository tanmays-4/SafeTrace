#!/usr/bin/env node
// safetrace command line: clean or diagnose a HAR file without it leaving the machine.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { HarParseError, makeSampleHar, parseHar, sanitize, type Har } from '@safetrace/core';
import { diagnose, renderReport, sameDiagnosis } from '@safetrace/diagnose';

/** Exit codes, so scripts and CI can react. */
export const EXIT = {
  OK: 0, // clean: file written. diagnose: no errors found.
  PROBLEMS: 1, // diagnose: at least one error-severity finding.
  USAGE: 2, // bad arguments or unreadable / invalid HAR.
  LEAK: 3, // clean: leak check found a secret in the output; nothing written.
} as const;

const USAGE = `Usage:
  safetrace clean <in.har> -o <out.har> [--report report.html] [--keep LABEL,LABEL] [--json]
  safetrace diagnose <in.har> [--json]
  safetrace sample -o <file.har>

Exit codes: 0 ok, 1 problems found (diagnose), 2 usage or input error, 3 leak detected (nothing written).`;

interface Args {
  command: string;
  input?: string;
  output?: string;
  report?: string;
  keep: string[];
  json: boolean;
}

export function parseArgs(argv: string[]): Args {
  const args: Args = { command: argv[0] ?? '', keep: [], json: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-o' || a === '--output') args.output = argv[++i];
    else if (a === '--report') args.report = argv[++i];
    else if (a === '--keep') args.keep.push(...(argv[++i] ?? '').split(',').filter(Boolean));
    else if (a === '--json') args.json = true;
    else if (!a.startsWith('-') && !args.input) args.input = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function load(path: string): Har {
  return parseHar(readFileSync(path, 'utf8'));
}

export function run(argv: string[], out: (s: string) => void = console.log, err: (s: string) => void = console.error): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    err(`${(e as Error).message}\n\n${USAGE}`);
    return EXIT.USAGE;
  }
  try {
    switch (args.command) {
      case 'clean':
        return clean(args, out, err);
      case 'diagnose':
        return diagnoseCmd(args, out, err);
      case 'sample':
        if (!args.output) throw new Error('sample needs -o <file>');
        writeFileSync(args.output, JSON.stringify(makeSampleHar(), null, 2));
        out(`Wrote sample HAR to ${args.output}`);
        return EXIT.OK;
      default:
        err(USAGE);
        return EXIT.USAGE;
    }
  } catch (e) {
    const msg = e instanceof HarParseError ? `Invalid HAR: ${e.message}` : (e as Error).message;
    err(msg);
    return EXIT.USAGE;
  }
}

function clean(args: Args, out: (s: string) => void, err: (s: string) => void): number {
  if (!args.input || !args.output) {
    err(`clean needs an input file and -o <output>\n\n${USAGE}`);
    return EXIT.USAGE;
  }
  const har = load(args.input);
  const result = sanitize(har, { keep: args.keep });
  if (!result.ok) {
    err(`LEAK CHECK FAILED: ${result.leaks.length} secret occurrence(s) still in the output (first: ${result.leaks[0]!.label} as ${result.leaks[0]!.encoding} at ${result.leaks[0]!.path}). Nothing was written.`);
    return EXIT.LEAK;
  }
  writeFileSync(args.output, JSON.stringify(result.clean, null, 2));
  const before = diagnose(har);
  const after = diagnose(result.clean);
  if (args.report) {
    writeFileSync(args.report, renderReport({
      fileName: basename(args.input), clean: result.clean, findings: after,
      sameBeforeAfter: sameDiagnosis(before, after), leakCheckPassed: true,
    }));
  }
  const active = result.redactions.filter((r) => !r.kept);
  if (args.json) {
    out(JSON.stringify({ output: args.output, hidden: active.map(({ original: _o, ...r }) => r), sameDiagnosis: sameDiagnosis(before, after) }, null, 2));
  } else {
    out(`Hid ${active.length} distinct secret(s) in ${har.log.entries.length} requests; leak check passed.`);
    for (const r of active) out(`  ${r.label.padEnd(14)} ${String(r.length).padStart(4)} chars  x${r.occurrences}  ${r.reason} (${r.where})`);
    out(`Diagnosis ${sameDiagnosis(before, after) ? 'identical' : 'DIFFERENT'} before and after cleaning.`);
    out(`Wrote ${args.output}${args.report ? ` and ${args.report}` : ''}`);
  }
  return EXIT.OK;
}

function diagnoseCmd(args: Args, out: (s: string) => void, err: (s: string) => void): number {
  if (!args.input) {
    err(`diagnose needs an input file\n\n${USAGE}`);
    return EXIT.USAGE;
  }
  const findings = diagnose(load(args.input));
  if (args.json) {
    out(JSON.stringify(findings, null, 2));
  } else if (findings.length === 0) {
    out('No problems found by the rules.');
  } else {
    for (const f of findings) {
      out(`[${f.severity.toUpperCase()}] ${f.title}: ${f.summary}`);
      out(`    evidence: request #${f.evidence.slice(0, 10).join(', #')}${f.evidence.length > 10 ? ' …' : ''}`);
      out(`    next step: ${f.nextStep}`);
    }
  }
  return findings.some((f) => f.severity === 'error') ? EXIT.PROBLEMS : EXIT.OK;
}

// Run only when executed directly, not when imported by tests.
if (import.meta.main) {
  process.exitCode = run(process.argv.slice(2));
}
