// Web Worker: parse, clean, check and diagnose here so a 100 MB file never freezes the page.
import { makeSampleHar, parseHar, sanitize, type Har, type SanitizeResult } from '@safetrace/core';
import { diagnose, renderReport, sameDiagnosis, type Finding } from '@safetrace/diagnose';
import type { FromWorker, RowView, ToWorker, View } from './protocol.ts';

const MAX_ROWS = 2000; // the waterfall shows the first rows; the download always has everything

let original: Har | null = null;
let fileName = '';
let sizeBytes = 0;
let before: Finding[] = [];
let last: { result: SanitizeResult; findings: Finding[] } | null = null;

const post = (msg: FromWorker) => postMessage(msg);

function rowsOf(har: Har): RowView[] {
  const entries = har.log.entries;
  const t0 = Math.min(...entries.slice(0, MAX_ROWS).map((e) => Date.parse(e.startedDateTime)));
  return entries.slice(0, MAX_ROWS).map((e, index) => ({
    index,
    method: e.request.method,
    url: e.request.url,
    status: e.response.status,
    start: Date.parse(e.startedDateTime) - t0,
    time: Math.max(0, e.time || 0),
    size: e.response.content.size ?? 0,
    mime: e.response.content.mimeType ?? '',
  }));
}

function runClean(keep: string[], started: number): View {
  if (!original) throw new Error('No file loaded');
  post({ type: 'progress', message: 'Finding and replacing secrets…' });
  const result = sanitize(original, { keep });
  post({ type: 'progress', message: 'Diagnosing…' });
  const findings = diagnose(result.clean);
  last = { result, findings };
  return {
    fileName,
    sizeBytes,
    rows: rowsOf(result.clean),
    totalRows: result.clean.log.entries.length,
    findings,
    findingsBefore: before.length,
    same: sameDiagnosis(before, findings),
    redactions: result.redactions.map((r) => ({ ...r })),
    leakCount: result.leaks.length,
    ok: result.ok,
    millis: Math.round(performance.now() - started),
  };
}

async function handle(msg: ToWorker): Promise<void> {
  const started = performance.now();
  if (msg.type === 'open' || msg.type === 'sample') {
    if (msg.type === 'open') {
      post({ type: 'progress', message: `Reading ${msg.file.name}…` });
      const text = await msg.file.text();
      fileName = msg.file.name;
      sizeBytes = msg.file.size;
      post({ type: 'progress', message: 'Parsing…' });
      original = parseHar(text);
    } else {
      original = makeSampleHar();
      fileName = 'sample-shop.har';
      sizeBytes = JSON.stringify(original).length;
    }
    before = diagnose(original);
    post({ type: 'view', view: runClean([], started) });
  } else if (msg.type === 'update') {
    post({ type: 'view', view: runClean(msg.keep, started) });
  } else if (msg.type === 'export') {
    if (!last) throw new Error('Nothing to export');
    if (!last.result.ok) throw new Error('Leak check failed: export blocked.');
    const har = new Blob([JSON.stringify(last.result.clean, null, 2)], { type: 'application/json' });
    const report = new Blob([renderReport({
      fileName, clean: last.result.clean, findings: last.findings,
      sameBeforeAfter: sameDiagnosis(before, last.findings), leakCheckPassed: last.result.ok,
    })], { type: 'text/html' });
    post({ type: 'export', har, report, baseName: fileName.replace(/\.har$/i, '') });
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  handle(event.data).catch((err: unknown) => post({ type: 'error', message: (err as Error).message }));
};
