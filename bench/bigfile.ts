// Builds a large HAR file (default 100 MB) for the time and memory measurement.
// Mostly JavaScript, HTML and JSON bodies, as in real recordings, with a fake secret every ~40 entries.
import { writeFileSync } from 'node:fs';
import { buildHar, fakeAssetHash, fakeUuid, makeRng, type EntrySpec, type Rng } from '@safetrace/core';
import { makeSecret, PLANT_TYPES } from './plant.ts';

function jsBody(rng: Rng, bytes: number): string {
  const parts: string[] = [];
  let size = 0;
  while (size < bytes) {
    const name = `f${rng.chars('abcdefghijklmnopqrstuvwxyz', 4)}${rng.int(0, 999)}`;
    const line = `function ${name}(e,t){var n=e.${rng.pick(['map', 'filter', 'reduce'])}(function(r){return r.id===t||"${fakeAssetHash(rng, 8)}"===r.key});return n.length?n:null}window.addEventListener("load",${name});`;
    parts.push(line);
    size += line.length;
  }
  return parts.join('\n');
}

export function makeBigHar(targetBytes: number, seed = 99): { text: string; secrets: number } {
  const rng = makeRng(seed);
  const origin = Date.UTC(2026, 5, 1, 12, 0, 0);
  const specs: EntrySpec[] = [];
  let size = 0;
  let secrets = 0;
  let clock = 0;
  for (let i = 0; size < targetBytes; i++) {
    clock += rng.int(1, 50);
    const kind = rng.pick(['js', 'js', 'json', 'html', 'img']);
    const headers: Record<string, string> = { 'x-request-id': fakeUuid(rng) };
    if (i % 40 === 0) {
      headers.authorization = `Bearer ${makeSecret(rng, rng.pick(PLANT_TYPES), origin)}`;
      secrets++;
    }
    let body: string;
    let mimeType: string;
    if (kind === 'js') {
      body = jsBody(rng, rng.int(50_000, 400_000));
      mimeType = 'application/javascript';
    } else if (kind === 'json') {
      body = JSON.stringify({ items: Array.from({ length: rng.int(50, 400) }, () => ({ id: fakeUuid(rng), hash: fakeAssetHash(rng, 32), n: rng.int(0, 1e6) })) });
      mimeType = 'application/json';
    } else if (kind === 'html') {
      body = `<html><body>${'<div class="c">Lorem ipsum dolor sit amet</div>'.repeat(rng.int(500, 3000))}</body></html>`;
      mimeType = 'text/html';
    } else {
      body = Buffer.from(Array.from({ length: rng.int(20_000, 200_000) }, () => rng.int(0, 255))).toString('base64');
      mimeType = 'image/png';
    }
    specs.push({
      url: `https://big.example.com/r/${i}.${kind}`, start: clock, reqHeaders: headers,
      resHeaders: { 'content-type': mimeType, 'cache-control': 'max-age=60' },
      resBody: { mimeType, text: body, ...(kind === 'img' ? { encoding: 'base64' } : {}) },
    });
    size += body.length + 600;
  }
  return { text: JSON.stringify(buildHar(specs, origin, 'big')), secrets };
}

// CLI: node bench/bigfile.ts <out.har> [megabytes]
if (import.meta.main) {
  const out = process.argv[2] ?? '.bench-data/big.har';
  const mb = Number(process.argv[3] ?? 100);
  const { text, secrets } = makeBigHar(mb * 1_000_000);
  writeFileSync(out, text);
  console.log(JSON.stringify({ file: out, bytes: Buffer.byteLength(text), plantedSecrets: secrets }));
}
