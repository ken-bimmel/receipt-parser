// The built app (dist/) is served to the page by Playwright route interception from disk
// (no listening server), at https://app.test/. The service worker is blocked here.
// Browser smoke test for the whole manual-entry, save, reload and export flow.
// Photo persistence. Run: npm run test:e2e   (needs a Chromium; set CHROME=/path/to/chrome if the default is missing)
import { chromium } from 'playwright-core';
import { readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';

const ROOT = new URL('../../dist/', import.meta.url).pathname;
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

const screen = (name, options) => page.getByTestId(`screen-${name}`).waitFor(options);
const button = (name) => page.getByRole('button', { name, exact: true });
const receiptPhoto = page.getByRole('img', { name: 'Photo of the receipt' });

const photo = join(tmpdir(), `receipt-e2e-${process.pid}.jpg`);
await sharp({ create: { width: 600, height: 900, channels: 3, background: '#fff' } }).jpeg().toFile(photo);

// upload -> read (blank photo: opens an empty receipt) -> the photo shows, also after a refresh
await page.goto('https://app.test/');
await screen('home');
await page.getByTestId('upload-input').setInputFiles(photo);
await screen('capture');
// dragging the body of the crop box moves it without resizing it
const cropBox = page.getByTestId('crop-box');
const before = await cropBox.boundingBox();
await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
await page.mouse.down();
await page.mouse.move(before.x + before.width / 2 + 30, before.y + before.height / 2, { steps: 3 });
await page.mouse.up();
check('moving the crop box keeps its size', Math.abs((await cropBox.boundingBox()).width - before.width) < 1);
await button('Read receipt').click();
await screen('review', { timeout: 60000 });
await page.waitForTimeout(1200); // draft autosave
check('photo visible', await receiptPhoto.isVisible());
// FR-11a/FR-12: an unread total is flagged, and focusing the field clears the flag
const printed = page.getByLabel('Total on receipt', { exact: true });
check('unread total is flagged', (await printed.getAttribute('data-flagged')) !== null);
await printed.focus();
check('focusing a flagged field clears the flag', (await printed.getAttribute('data-flagged')) === null);
await printed.blur();
await page.waitForTimeout(800); // draft autosave
await page.reload();
await screen('review');
await receiptPhoto.waitFor();
check('photo visible after refresh (unsaved draft)', await receiptPhoto.isVisible());

// save with "keep images" on: still there after opening from the list and refreshing
await page.goto('https://app.test/#/settings');
await screen('settings');
await page.getByLabel('Keep a small copy of each receipt photo when saving').check();
await page.goBack();
await screen('review');
await button('Save').click();
await page.getByTestId('save-status').filter({ hasText: /^Saved$/ }).waitFor();
await page.goto('https://app.test/#/saved');
await screen('saved');
await page.getByTestId('saved-link').first().click();
await screen('review');
await page.reload();
await screen('review');
await receiptPhoto.waitFor();
check('photo visible after refresh (saved receipt)', await receiptPhoto.isVisible());

check('no console errors or warnings', problems.length === 0, problems.join(' | '));
await browser.close();
rmSync(photo, { force: true });
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
