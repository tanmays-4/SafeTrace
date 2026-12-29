// Takes docs/screenshot.png from the running production build with Playwright.
// Usage: node scripts/screenshot.ts   (expects `npm run build` to have run)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const server = spawn('npm', ['run', 'preview', '-w', '@safetrace/web'], { stdio: 'ignore', detached: true });
try {
  // Wait for the preview server.
  for (let i = 0; i < 60; i++) {
    try {
      await fetch('http://localhost:4173/');
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const browser = existsSync(chromium.executablePath())
    ? await chromium.launch()
    : await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1500 }, deviceScaleFactor: 1 });
  await page.goto('http://localhost:4173/');
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await page.getByTestId('leak-status').filter({ hasText: 'passed' }).waitFor();
  // Highlight the evidence of the first finding, as a user would.
  await page.getByRole('button', { name: /Expired token sent/ }).click();
  mkdirSync('docs', { recursive: true });
  await page.screenshot({ path: 'docs/screenshot.png', fullPage: true });
  await browser.close();
  console.log('Wrote docs/screenshot.png');
} finally {
  if (server.pid) process.kill(-server.pid);
}
