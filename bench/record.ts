// Records one HAR per public home page with a fresh, logged-out browser context.
// Output: real_hars/<host>.har (git-ignored) and results/real_sites.json (list + totals, committed).
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { chromium, type Browser } from '@playwright/test';

const SITES = readFileSync('bench/sites.txt', 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const OUT = 'real_hars';

async function launch(): Promise<Browser> {
  // Prefer Playwright's own Chromium; fall back to the system Chrome if it is not installed.
  try {
    return await chromium.launch({ headless: true });
  } catch {
    return await chromium.launch({ headless: true, channel: 'chrome' });
  }
}

interface SiteResult {
  url: string;
  status: 'recorded' | 'skipped';
  reason?: string;
  entries?: number;
  bytes?: number;
}

async function recordSite(browser: Browser, url: string): Promise<SiteResult> {
  const file = `${OUT}/${new URL(url).host}.har`;
  // A new context is a fresh profile: no cookies, no storage, not logged in.
  const context = await browser.newContext({ recordHar: { path: file, content: 'embed' }, locale: 'en-US' });
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForTimeout(3000);
    const status = response?.status() ?? 0;
    await context.close();
    if (status >= 400 || status === 0) {
      rmSync(file, { force: true });
      return { url, status: 'skipped', reason: `HTTP ${status} (site blocked the visit)` };
    }
    const har = JSON.parse(readFileSync(file, 'utf8')) as { log: { entries: unknown[] } };
    return { url, status: 'recorded', entries: har.log.entries.length, bytes: statSync(file).size };
  } catch (err) {
    await context.close().catch(() => {});
    rmSync(file, { force: true });
    return { url, status: 'skipped', reason: (err as Error).message.split('\n')[0] };
  }
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  mkdirSync('results', { recursive: true });
  const browser = await launch();
  const results: SiteResult[] = [];
  for (const url of SITES) {
    const host = new URL(url).host;
    if (existsSync(`${OUT}/${host}.har`) && !process.argv.includes('--force')) {
      const har = JSON.parse(readFileSync(`${OUT}/${host}.har`, 'utf8')) as { log: { entries: unknown[] } };
      results.push({ url, status: 'recorded', entries: har.log.entries.length, bytes: statSync(`${OUT}/${host}.har`).size });
      continue;
    }
    const r = await recordSite(browser, url);
    console.log(`${r.status.padEnd(8)} ${url} ${r.entries ?? ''} ${r.reason ?? ''}`);
    results.push(r);
  }
  await browser.close();
  const recorded = results.filter((r) => r.status === 'recorded');
  const summary = {
    recordedAt: new Date().toISOString(),
    attempted: results.length,
    recorded: recorded.length,
    totalEntries: recorded.reduce((n, r) => n + (r.entries ?? 0), 0),
    totalBytes: recorded.reduce((n, r) => n + (r.bytes ?? 0), 0),
    sites: results,
  };
  writeFileSync('results/real_sites.json', JSON.stringify(summary, null, 2) + '\n');
  console.log(`Recorded ${summary.recorded}/${summary.attempted} sites.`);
}

await main();
