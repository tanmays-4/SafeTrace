// End to end: load a HAR with planted secrets into the production build, clean it, download it,
// and prove (1) the page made no network request and (2) no planted secret is in the download.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Request } from '@playwright/test';
import { base64Fragments, buildHar, makeRng, textVariants } from '@safetrace/core';
import { PLACES, plantSecrets, type Planted } from '../../bench/plant.ts';

function makePlantedHar(): { text: string; planted: Planted[] } {
  const t0 = Date.UTC(2026, 2, 3, 10, 0, 0);
  const har = buildHar(
    Array.from({ length: 12 }, (_, i) => ({
      url: `https://shop.example.com/api/${i}?page=${i}`,
      start: i * 50,
      reqHeaders: { accept: 'application/json', origin: 'https://shop.example.com' },
      resHeaders: { 'content-type': 'application/json', 'access-control-allow-origin': 'https://shop.example.com' },
      resBody: { mimeType: 'application/json', text: JSON.stringify({ ok: true, i }) },
    })),
    t0,
  );
  // Secrets are generated now, at test time, and never stored in the repository.
  // Free-text HTML and URL-path placements are left out on purpose: they are known detection gaps that the
  // benchmark measures. This test checks the pipeline end to end (worker, replacement, leak check, download).
  const places = PLACES.filter((p) => p !== 'html' && p !== 'path');
  const planted = plantSecrets(har, makeRng(2026), 25, t0, places);
  return { text: JSON.stringify(har), planted };
}

test('cleans a planted file with zero network requests and zero leaks', async ({ page }, testInfo) => {
  const { text, planted } = makePlantedHar();
  const input = testInfo.outputPath('planted.har');
  writeFileSync(input, text);

  const requests: Request[] = [];
  page.on('request', (r) => requests.push(r));
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  // Everything needed to run the app was loaded from the app's own origin.
  for (const r of requests) expect(new URL(r.url()).origin).toBe('http://localhost:4173');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("connect-src 'none'");

  const afterLoad = requests.length;
  await page.getByTestId('file-input').setInputFiles(input);
  await expect(page.getByTestId('leak-status')).toContainText('passed', { timeout: 60_000 });

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-har').click();
  const download = await downloadPromise;
  const cleanText = readFileSync((await download.path())!, 'utf8');

  // 1. No request of any kind after the app loaded: dropping, cleaning and downloading are all local.
  expect(requests.slice(afterLoad).map((r) => r.url())).toEqual([]);

  // 2. No planted secret survives in raw, URL-encoded or base64 form.
  expect(planted.length).toBe(25);
  const leaked = planted.filter((p) => [...textVariants(p.value), ...base64Fragments(p.value)].some((v) => cleanText.includes(v)));
  // Report which ones leaked if any (types and places only, never the value).
  expect(leaked.map((p) => `${p.type}/${p.place}/${p.encoding}`)).toEqual([]);
  expect(cleanText).toContain('_safetrace');
});

test('the CSP blocks any attempt to send data out', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    try {
      await fetch('https://example.com/upload', { method: 'POST', body: 'x' });
      return 'sent';
    } catch {
      return 'blocked';
    }
  });
  expect(result).toBe('blocked');
});

test('built-in sample shows diagnosis and hidden values', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await expect(page.getByTestId('leak-status')).toContainText('passed');
  await expect(page.getByText('Expired token sent')).toBeVisible();
  await expect(page.getByTestId('same-status')).toContainText('identical');
  // Untick a value: it is kept and the table says so.
  // The box changes once the worker has re-cleaned the file, so click and wait for the result.
  await page.getByRole('checkbox', { name: 'Hide <EMAIL_1>' }).click();
  await expect(page.getByText('(kept as is)')).toBeVisible();
});
