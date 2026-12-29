// Benchmark runner. Three data sets, reported separately:
//   generated  - 240 synthetic files, split dev / held-out with a fixed seed; held-out is reported
//   real       - HAR files recorded from public home pages (real_hars/), no planted secrets
//   planted    - copies of the real files with fake secrets inserted, so the answer is known
// plus time and peak memory for a 100 MB file. Writes results/bench.json.
//
//   node bench/run.ts               full run, writes results/bench.json
//   node bench/run.ts --split dev   development run: prints dev-set misses, writes nothing
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { makeRng, parseHar, type Har } from '@safetrace/core';
import { scoreFile, type FileScore } from './evaluate.ts';
import { FAULTS, generateFile, splitOf } from './generate.ts';
import { PLANT_TYPES, plantSecrets } from './plant.ts';
import { makeBigHar } from './bigfile.ts';

const GENERATED_FILES = 240;
const SEED_BASE = 1000; // file i uses seed SEED_BASE + i
const PLANTS_PER_REAL_FILE = 10;
const BIG_MB = 100;

interface Aggregate {
  files: number;
  planted: number;
  caught: number;
  caughtPct: number;
  byType: Record<string, { planted: number; caught: number; missed: number; caughtPct: number }>;
  byEncoding: Record<string, { planted: number; caught: number }>;
  falseAlarmsPerFile: number | null;
  redactionsPerFile: number;
  sameDiagnosisPct: number;
  leakCheckBlockedFiles: number;
  faults?: { injected: number; found: number; recallPct: number; byFault: Record<string, { injected: number; found: number }>; unexpectedFindingsPerFile: number };
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const pct = (a: number, b: number) => (b === 0 ? 0 : round1((100 * a) / b));

function aggregate(scores: FileScore[], countFalseAlarms: boolean): Aggregate {
  const byType: Aggregate['byType'] = {};
  const byEncoding: Aggregate['byEncoding'] = {};
  let planted = 0;
  let caught = 0;
  for (const s of scores) {
    for (const p of s.planted) {
      planted++;
      if (p.caught) caught++;
      const t = (byType[p.type] ??= { planted: 0, caught: 0, missed: 0, caughtPct: 0 });
      t.planted++;
      if (p.caught) t.caught++;
      else t.missed++;
      const e = (byEncoding[p.encoding] ??= { planted: 0, caught: 0 });
      e.planted++;
      if (p.caught) e.caught++;
    }
  }
  for (const t of Object.values(byType)) t.caughtPct = pct(t.caught, t.planted);
  const agg: Aggregate = {
    files: scores.length,
    planted,
    caught,
    caughtPct: pct(caught, planted),
    byType: Object.fromEntries(PLANT_TYPES.filter((t) => byType[t]).map((t) => [t, byType[t]!])),
    byEncoding,
    falseAlarmsPerFile: countFalseAlarms ? round2(scores.reduce((n, s) => n + s.falseAlarms, 0) / Math.max(1, scores.length)) : null,
    redactionsPerFile: round1(scores.reduce((n, s) => n + s.redactions, 0) / Math.max(1, scores.length)),
    sameDiagnosisPct: pct(scores.filter((s) => s.same).length, scores.length),
    leakCheckBlockedFiles: scores.filter((s) => !s.leakCheckOk).length,
  };
  if (scores.some((s) => s.faults)) {
    const byFault: Record<string, { injected: number; found: number }> = {};
    let injected = 0;
    let found = 0;
    let unexpected = 0;
    for (const s of scores) {
      unexpected += s.unexpectedFindings?.length ?? 0;
      for (const f of s.faults ?? []) {
        injected++;
        const b = (byFault[f.fault] ??= { injected: 0, found: 0 });
        b.injected++;
        if (f.found) {
          found++;
          b.found++;
        }
      }
    }
    agg.faults = {
      injected, found, recallPct: pct(found, injected),
      byFault: Object.fromEntries(FAULTS.filter((f) => byFault[f]).map((f) => [f, byFault[f]!])),
      unexpectedFindingsPerFile: round2(unexpected / Math.max(1, scores.length)),
    };
  }
  return agg;
}

function runGenerated(split: 'dev' | 'heldout', printMisses: boolean): Aggregate {
  const scores: FileScore[] = [];
  const misses = new Map<string, number>();
  for (let id = 0; id < GENERATED_FILES; id++) {
    if (splitOf(id) !== split) continue;
    const file = generateFile(id, SEED_BASE + id);
    const score = scoreFile(file.har, file.planted, file.faults);
    scores.push(score);
    if (printMisses) {
      for (const p of score.planted) if (!p.caught) misses.set(`${p.type} in ${p.place} (${p.encoding})`, (misses.get(`${p.type} in ${p.place} (${p.encoding})`) ?? 0) + 1);
      for (const f of score.faults ?? []) if (!f.found) misses.set(`fault ${f.fault} not found`, (misses.get(`fault ${f.fault} not found`) ?? 0) + 1);
      for (const u of score.unexpectedFindings ?? []) misses.set(`unexpected finding ${u}`, (misses.get(`unexpected finding ${u}`) ?? 0) + 1);
    }
  }
  if (printMisses) {
    console.log('Dev-set misses (never printed for the held-out set):');
    for (const [k, n] of [...misses].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)}  ${k}`);
  }
  return aggregate(scores, true);
}

function realFiles(): { name: string; har: Har }[] {
  if (!existsSync('real_hars')) return [];
  return readdirSync('real_hars').filter((f) => f.endsWith('.har')).sort().map((name) => ({
    name, har: parseHar(readFileSync(`real_hars/${name}`, 'utf8')),
  }));
}

function runPerf(): Record<string, unknown> {
  mkdirSync('.bench-data', { recursive: true });
  const file = '.bench-data/big.har';
  const { text, secrets } = makeBigHar(BIG_MB * 1_000_000);
  writeFileSync(file, text);
  // Fresh process so peak memory only reflects SafeTrace's work on this one file.
  const out = execFileSync(process.execPath, ['bench/perf-child.ts', file], { encoding: 'utf8', maxBuffer: 1 << 20 });
  return { ...JSON.parse(out), plantedSecrets: secrets, where: 'Node.js CLI pipeline (parse + clean + leak check + diagnose twice + serialize)' };
}

function main(): void {
  if (process.argv.includes('--split') && process.argv[process.argv.indexOf('--split') + 1] === 'dev') {
    const dev = runGenerated('dev', true);
    console.log(JSON.stringify(dev, null, 2));
    return;
  }
  const started = Date.now();
  console.log('Generated files (held-out half)…');
  const heldout = runGenerated('heldout', false);
  const dev = runGenerated('dev', false);

  console.log('Real files…');
  const real = realFiles();
  const sites = existsSync('results/real_sites.json') ? JSON.parse(readFileSync('results/real_sites.json', 'utf8')) as { recorded: number; attempted: number } : null;
  let realAgg: Aggregate | null = null;
  let plantedAgg: Aggregate | null = null;
  if (real.length > 0) {
    realAgg = aggregate(real.map((r) => scoreFile(r.har, [])), false);
    console.log('Real files with planted secrets…');
    mkdirSync('planted_hars', { recursive: true });
    const plantedScores = real.map((r, i) => {
      const copy = structuredClone(r.har);
      const rng = makeRng(777 + i);
      const t0 = Date.parse(copy.log.entries[0]?.startedDateTime ?? '2026-01-01T00:00:00Z');
      const planted = plantSecrets(copy, rng, PLANTS_PER_REAL_FILE, t0);
      writeFileSync(`planted_hars/${r.name}`, JSON.stringify(copy));
      return scoreFile(copy, planted);
    });
    plantedAgg = aggregate(plantedScores, false);
  }

  console.log(`Performance on a ${BIG_MB} MB file…`);
  const perf = runPerf();

  // Headline numbers for the CV: held-out generated + real-with-planted secrets.
  const secrets = heldout.planted + (plantedAgg?.planted ?? 0);
  const caught = heldout.caught + (plantedAgg?.caught ?? 0);
  const sameFiles = [heldout, realAgg, plantedAgg].filter((a): a is Aggregate => a !== null);
  const totalFiles = sameFiles.reduce((n, a) => n + a.files, 0);
  const sameCount = sameFiles.reduce((n, a) => n + (a.sameDiagnosisPct / 100) * a.files, 0);

  const results = {
    generatedAt: new Date().toISOString(),
    command: './run_benchmark.sh',
    runtime: `node ${process.version}`,
    seconds: Math.round((Date.now() - started) / 1000),
    generated: { totalFiles: GENERATED_FILES, seedBase: SEED_BASE, splitSeed: 20261229, heldout, dev },
    real: realAgg ? { sitesRecorded: sites?.recorded ?? real.length, sitesAttempted: sites?.attempted ?? null, ...realAgg } : { notMeasured: 'real_hars/ is empty: run `node bench/record.ts` (needs internet)' },
    realPlanted: plantedAgg ? { plantsPerFile: PLANTS_PER_REAL_FILE, ...plantedAgg } : { notMeasured: 'no real files recorded' },
    perf,
    cv: {
      stSecrets: secrets,
      stCaught: pct(caught, secrets),
      stSites: realAgg ? (sites?.recorded ?? real.length) : null,
      stSame: pct(Math.round(sameCount), totalFiles),
      sameDiagnosisFiles: totalFiles,
    },
  };
  mkdirSync('results', { recursive: true });
  writeFileSync('results/bench.json', JSON.stringify(results, null, 2) + '\n');
  console.log('Wrote results/bench.json');
}

main();
