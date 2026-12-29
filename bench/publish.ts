// Copies the numbers from results/bench.json into the README table and a local CV_NUMBERS.md (gitignored),
// so no number is ever typed by hand.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

interface TypeRow { planted: number; caught: number; missed: number; caughtPct: number }
interface Agg {
  files: number; planted: number; caught: number; caughtPct: number; byType: Record<string, TypeRow>;
  falseAlarmsPerFile: number | null; redactionsPerFile: number; sameDiagnosisPct: number; leakCheckBlockedFiles: number;
  faults?: { injected: number; found: number; recallPct: number; unexpectedFindingsPerFile: number };
  sitesRecorded?: number; sitesAttempted?: number | null; notMeasured?: string;
}
interface Results {
  generatedAt: string; runtime: string;
  generated: { totalFiles: number; heldout: Agg; dev: Agg };
  real: Agg; realPlanted: Agg;
  perf: { bytes: number; entries: number; ms: { total: number; sanitizeAndLeakCheck: number }; peakRssMB: number; leakCheckOk: boolean };
  cv: { stSecrets: number; stCaught: number; stSites: number | null; stSame: number; sameDiagnosisFiles: number };
}

const r = JSON.parse(readFileSync('results/bench.json', 'utf8')) as Results;
const h = r.generated.heldout;
const p = r.realPlanted;
const real = r.real;
const measured = (a: Agg) => !a.notMeasured;

function typeTable(): string {
  const types = [...new Set([...Object.keys(h.byType), ...(measured(p) ? Object.keys(p.byType) : [])])];
  const cell = (a: Agg, t: string) => {
    const row = a.byType?.[t];
    return row ? `${row.caught}/${row.planted} (${row.caughtPct}%)` : '–';
  };
  const lines = ['| Secret type | Held-out generated: caught/planted | Real + planted: caught/planted |', '|---|---|---|'];
  for (const t of types) lines.push(`| ${t} | ${cell(h, t)} | ${measured(p) ? cell(p, t) : 'not measured'} |`);
  lines.push(`| **All** | **${h.caught}/${h.planted} (${h.caughtPct}%)** | **${measured(p) ? `${p.caught}/${p.planted} (${p.caughtPct}%)` : 'not measured'}** |`);
  return lines.join('\n');
}

const summary = [
  '| Measure | Held-out generated | Real sites | Real + planted |',
  '|---|---|---|---|',
  `| Files | ${h.files} | ${measured(real) ? real.files : 'not measured'} | ${measured(p) ? p.files : 'not measured'} |`,
  `| Planted secrets caught | ${h.caughtPct}% of ${h.planted} | n/a (nothing planted) | ${measured(p) ? `${p.caughtPct}% of ${p.planted}` : '–'} |`,
  `| False alarms per file | ${h.falseAlarmsPerFile} | not measurable (unlabelled) | not measurable |`,
  `| Values hidden per file | ${h.redactionsPerFile} | ${measured(real) ? real.redactionsPerFile : '–'} | ${measured(p) ? p.redactionsPerFile : '–'} |`,
  `| Same diagnosis before/after | ${h.sameDiagnosisPct}% | ${measured(real) ? `${real.sameDiagnosisPct}%` : '–'} | ${measured(p) ? `${p.sameDiagnosisPct}%` : '–'} |`,
  `| Files blocked by leak check | ${h.leakCheckBlockedFiles} | ${measured(real) ? real.leakCheckBlockedFiles : '–'} | ${measured(p) ? p.leakCheckBlockedFiles : '–'} |`,
  `| Injected faults found | ${h.faults ? `${h.faults.found}/${h.faults.injected} (${h.faults.recallPct}%)` : '–'} | n/a | n/a |`,
].join('\n');

const perf = `A ${(r.perf.bytes / 1e6).toFixed(0)} MB file (${r.perf.entries} requests): ${(r.perf.ms.total / 1000).toFixed(1)} s end to end ` +
  `(${(r.perf.ms.sanitizeAndLeakCheck / 1000).toFixed(1)} s cleaning + leak check), peak memory ${r.perf.peakRssMB} MB, leak check ${r.perf.leakCheckOk ? 'passed' : 'FAILED'}.`;

const block = `<!-- BENCH:START -->
Produced by \`./run_benchmark.sh\` on ${r.generatedAt.slice(0, 10)} (${r.runtime}); raw numbers in [results/bench.json](results/bench.json).
Real sites recorded: ${measured(real) ? `${real.sitesRecorded} of ${real.sitesAttempted ?? '?'} attempted` : 'not measured'}.

${summary}

${typeTable()}

${perf}
<!-- BENCH:END -->`;

if (existsSync('README.md')) {
  const readme = readFileSync('README.md', 'utf8');
  const updated = readme.replace(/<!-- BENCH:START -->[\s\S]*?<!-- BENCH:END -->/, block);
  writeFileSync('README.md', updated);
}

const cv = r.cv;
const notMeasured = (v: number | null) => (v === null ? 'NOT MEASURED' : String(v));
const cvText = `# CV numbers

Every value below is copied by \`bench/publish.ts\` from [results/bench.json](results/bench.json),
which \`./run_benchmark.sh\` writes. Re-run that command to reproduce them (run on ${r.generatedAt.slice(0, 10)}).

\`\`\`latex
\\newcommand{\\stSecrets}{${cv.stSecrets}}  % planted secrets tested in held-out and real files
\\newcommand{\\stCaught}{${cv.stCaught.toFixed(1)}}   % percent of them caught, one decimal, no % sign
\\newcommand{\\stSites}{${notMeasured(cv.stSites)}}   % real public sites recorded
\\newcommand{\\stSame}{${cv.stSame.toFixed(1)}}   % percent of files with the same diagnosis before and after, no % sign
\`\`\`

| Macro | Value | Where it comes from |
|---|---|---|
| \`\\stSecrets\` | ${cv.stSecrets} | \`cv.stSecrets\` = \`generated.heldout.planted\` (${h.planted}) + \`realPlanted.planted\` (${measured(p) ? p.planted : 0}) |
| \`\\stCaught\` | ${cv.stCaught.toFixed(1)} | \`cv.stCaught\` = caught (${h.caught} + ${measured(p) ? p.caught : 0}) / ${cv.stSecrets}; "caught" means the value appears nowhere in the cleaned file, raw, URL-encoded or base64 |
| \`\\stSites\` | ${notMeasured(cv.stSites)} | \`real.sitesRecorded\`, from \`results/real_sites.json\` written by \`node bench/record.ts\`${cv.stSites === null ? ' — NOT MEASURED because no real files were recorded (recording needs internet)' : ''} |
| \`\\stSame\` | ${cv.stSame.toFixed(1)} | \`cv.stSame\` over ${cv.sameDiagnosisFiles} files (held-out generated + real + real-with-planted): same rules firing on the same requests before and after cleaning |

Command: \`./run_benchmark.sh\` · Results file: \`results/bench.json\`
`;
writeFileSync('CV_NUMBERS.md', cvText);
console.log('Updated README.md benchmark table and CV_NUMBERS.md');
