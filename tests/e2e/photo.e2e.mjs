// The app's files are served to the page by Playwright route interception from disk
// (no listening server), at https://app.test/. The service worker is blocked here.
// Browser smoke test for the whole manual-entry, save, reload and export flow.
// Photo persistence. Run: npm run test:e2e   (needs a Chromium; set CHROME=/path/to/chrome if the default is missing)
import { chromium } from 'playwright-core';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';

const ROOT = new URL('../../', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.gz': 'application/gzip', '.wasm': 'application/wasm' };

const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(exe) ? exe : undefined), args: ['--no-sandbox'] });
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 800 }, acceptDownloads: true });
await context.route('https://app.test/**', (route) => {
  const url = new URL(route.request().url());
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) return route.fulfill({ status: 404, body: 'not found' });
  route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
});

const page = await context.newPage();
const problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/Service Worker registration blocked/.test(m.text())) problems.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));

let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };


const photo = join(tmpdir(), `receipt-e2e-${process.pid}.jpg`);
await sharp({ create: { width: 600, height: 900, channels: 3, background: '#fff' } }).jpeg().toFile(photo);

// upload -> read (blank photo: opens an empty receipt) -> the photo shows, also after a refresh
await page.goto('https://app.test/');
await page.waitForSelector('.home');
await page.setInputFiles('input[type=file]', photo);
await page.waitForSelector('.capture');
await page.click('button:has-text("Read receipt")');
await page.waitForSelector('.review', { timeout: 60000 });
await page.waitForTimeout(1200); // draft autosave
check('photo visible', await page.locator('.image-body img').isVisible());
await page.reload();
await page.waitForSelector('.review');
await page.waitForSelector('.image-body img');
check('photo visible after refresh (unsaved draft)', await page.locator('.image-body img').isVisible());

// save with "keep images" on: still there after opening from the list and refreshing
await page.goto('https://app.test/#/settings');
await page.waitForSelector('.settings');
await page.locator('.settings input[type=checkbox]').first().check();
await page.goBack();
await page.waitForSelector('.review');
await page.click('button:has-text("Save")');
await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved');
await page.goto('https://app.test/#/saved');
await page.waitForSelector('.saved');
await page.click('.list.selectable > li a');
await page.waitForSelector('.review');
await page.reload();
await page.waitForSelector('.review');
await page.waitForSelector('.image-body img');
check('photo visible after refresh (saved receipt)', await page.locator('.image-body img').isVisible());

check('no console errors or warnings', problems.length === 0, problems.join(' | '));
await browser.close();
