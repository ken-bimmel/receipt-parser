// Service worker test: after one visit and one read, the built app reloads and reads a receipt offline.
// Needs a real (localhost) server, because route interception does not cover service worker requests.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';

const ROOT = new URL('../../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.gz': 'application/gzip' };
const BASE_PATH = '/receipt-parser/'; // a subpath, as on GitHub Pages

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  let file = join(ROOT, pathname.slice(BASE_PATH.length));
  if (pathname.endsWith('/')) file = join(file, 'index.html');
  if (!pathname.startsWith(BASE_PATH) || !file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) return response.writeHead(404).end();
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://localhost:${server.address().port}${BASE_PATH}`;

const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(exe) ? exe : undefined), args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
const page = await context.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));

let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const screen = (name) => page.getByTestId(`screen-${name}`).waitFor({ timeout: 60000 });

const photo = join(tmpdir(), `receipt-e2e-offline-${process.pid}.jpg`);
await sharp({ create: { width: 600, height: 900, channels: 3, background: '#fff' } }).jpeg().toFile(photo);

await page.goto(url);
await screen('home');
await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
});

// fetch the OCR engine through the service worker, then cut the network
await page.goto(`${url}#/settings`);
await screen('settings');
await page.getByRole('button', { name: 'Download text reader for offline use' }).click();
await page.getByText('Ready. Receipts can now be read offline.').waitFor({ timeout: 60000 });
await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
await context.setOffline(true);

await page.goto(`${url}#/`);
await page.reload();
await screen('home');
check('app reloads offline', true);
await page.getByTestId('upload-input').setInputFiles(photo);
await screen('capture');
await page.getByRole('button', { name: 'Read receipt' }).click();
await screen('review');
check('reads a photo offline', true);

check('no page errors', problems.length === 0, problems.join(' | '));
await browser.close();
rmSync(photo, { force: true });
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
