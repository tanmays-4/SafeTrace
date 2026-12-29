// One-page HTML report: diagnosis plus a summary of what was hidden. Built only from the CLEAN file,
// so it is as safe to share as the clean HAR itself.
import type { Har, RedactionFacts } from '@safetrace/core';
import type { Finding } from './types.ts';

export interface ReportInput {
  fileName: string;
  clean: Har;
  findings: Finding[];
  sameBeforeAfter: boolean;
  leakCheckPassed: boolean;
  generatedAt?: Date;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function factsText(r: RedactionFacts): string {
  const parts = [`${r.length} chars`];
  if (r.jwt?.alg) parts.push(`alg ${r.jwt.alg}`);
  if (r.jwt?.exp) parts.push(`exp ${new Date(r.jwt.exp * 1000).toISOString()}`);
  return parts.join(', ');
}

export function renderReport(input: ReportInput): string {
  const { clean, findings } = input;
  const entries = clean.log.entries;
  const redactions = clean.log._safetrace?.redactions ?? [];
  const byType = new Map<string, number>();
  for (const r of redactions) byType.set(r.type, (byType.get(r.type) ?? 0) + 1);
  const findingRows = findings.map((f) => {
    const ev = f.evidence.slice(0, 5).map((i) => {
      const e = entries[i];
      return e ? `<li>#${i} ${esc(e.request.method)} ${esc(e.request.url.slice(0, 120))} → ${e.response.status}</li>` : '';
    }).join('');
    const more = f.evidence.length > 5 ? `<li>… and ${f.evidence.length - 5} more</li>` : '';
    return `<section><h3>[${f.severity}] ${esc(f.title)}</h3><p>${esc(f.summary)}</p><ul>${ev}${more}</ul><p><b>Next step:</b> ${esc(f.nextStep)}</p></section>`;
  }).join('');
  const redactionRows = redactions.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.type)}</td><td>${esc(factsText(r))}</td></tr>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>SafeTrace report – ${esc(input.fileName)}</title>
<style>body{font:14px/1.45 system-ui,sans-serif;max-width:800px;margin:2rem auto;color:#000;background:#fff}
h1{font-size:20px}h2{font-size:16px;border-bottom:1px solid #000}h3{font-size:14px;margin:.8rem 0 .2rem}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:2px 6px;text-align:left;font-size:12px}
ul{margin:.2rem 0;font-size:12px;word-break:break-all}@media print{body{margin:0}}</style></head><body>
<h1>SafeTrace report: ${esc(input.fileName)}</h1>
<p>${entries.length} requests · ${redactions.length} distinct secrets hidden (${[...byType].map(([t, n]) => `${t} ${n}`).join(', ') || 'none'}) ·
leak check ${input.leakCheckPassed ? 'PASSED' : 'FAILED'} · diagnosis ${input.sameBeforeAfter ? 'identical' : 'DIFFERENT'} before and after cleaning ·
generated ${(input.generatedAt ?? new Date()).toISOString()}</p>
<h2>Diagnosis (${findings.length})</h2>${findingRows || '<p>No problems found by the rules.</p>'}
<h2>Hidden values</h2><table><tr><th>Label</th><th>Type</th><th>Safe facts</th></tr>${redactionRows}</table>
</body></html>`;
}
