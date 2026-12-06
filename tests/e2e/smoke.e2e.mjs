// The app's files are served to the page by Playwright route interception from disk
// (no listening server), at https://app.test/. The service worker is blocked here.
// Browser smoke test for the whole manual-entry, save, reload and export flow.
// Run: npm run test:e2e   (needs a Chromium; set CHROME=/path/to/chrome if the default is missing)
import { chromium } from 'playwright-core';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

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

await page.goto('https://app.test/');
await page.waitForSelector('.home');
check('home renders', await page.locator('h1').innerText() === 'Receipt to CSV');

// settings: add purchasers, change default
await page.click('text=Settings');
await page.waitForSelector('.settings');
await page.fill('input[aria-label="New purchaser name"]', 'Sam');
await page.click('button:has-text("Add")');
await page.fill('input[aria-label="New purchaser name"]', 'Alex');
await page.click('button:has-text("Add")');
check('two purchasers listed', (await page.locator('.purchasers li').count()) === 2);
await page.locator('input[name="default-purchaser"]').nth(1).check();
check('default is Alex', (await page.locator('.purchasers .badge').count()) === 1 && (await page.locator('.purchasers li').nth(1).locator('.badge').count()) === 1);
await page.fill('input[aria-label="Default tax rate percent"]', '7');
await page.locator('input[aria-label="Default tax rate percent"]').blur();

// manual entry
await page.goto('https://app.test/#/');
await page.click('text=Enter manually');
await page.waitForSelector('.review');
check('purchaser defaults to Alex', (await page.inputValue('#f-purchaser')) === 'Alex');
check('tax rate defaults to 7', (await page.inputValue('#f-rate')) === '7.00');
await page.fill('#f-store', 'Test Mart');
await page.fill('#f-date', '2026-12-06');
await page.click('text=+ Add item');
const row = page.locator('.item').first();
await row.locator('input').nth(0).fill('Milk');
await row.locator('input').nth(1).fill('2');
await row.locator('input').nth(2).fill('1.50');
await row.locator('input').nth(2).blur();
check('total recalculated to 3.00', (await row.locator('input').nth(3).inputValue()) === '3.00');
check('with-tax 3.21', (await row.locator('.with-tax').innerText()) === '3.21');
await page.click('text=+ Add item');
const row2 = page.locator('.item').nth(1);
await row2.locator('input').nth(0).fill('Bread');
await row2.locator('input').nth(3).fill('2.00');
await row2.locator('input').nth(3).blur();
await row2.locator('input[type=checkbox]').uncheck();
check('non-taxable row has no tax', (await row2.locator('.with-tax').innerText()) === '2.00');
const foot = await page.locator('.totals-line').innerText();
check('totals line', /\$5\.00/.test(foot) && /\$0\.21/.test(foot) && /\$5\.21/.test(foot), foot.replace(/\n/g, ' '));
// a flagged cell stops being highlighted as soon as it is focused (value unchanged)
check('blank new printed total is not flagged by hand entry', !(await page.locator('#f-printed').evaluate((e) => e.classList.contains('flag'))));
// total check (FR-11a/b)
check('no printed total: check not done', /not done/.test(await page.locator('.recon').innerText()));
await page.fill('#f-printed', '6.00');
await page.locator('#f-printed').blur();
const warn = await page.locator('.recon').innerText();
check('mismatch warning with both amounts', /\$5\.21/.test(warn) && /\$6\.00/.test(warn) && /short by \$0\.79/.test(warn), warn);
// name picker (FR-12d): add a row, choose Milk from the dropdown, then merge (FR-12c)
await page.click('text=+ Add item');
const row3 = page.locator('.item').nth(2);
await row3.locator('.name-pick').click();
check('picker lists other names', (await row3.locator('.name-menu button').allInnerTexts()).join() === 'Milk,Bread');
await row3.locator('.name-menu button', { hasText: 'Milk' }).click();
check('picker fills name only', (await row3.locator('input').nth(0).inputValue()) === 'Milk' && (await row3.locator('input').nth(3).inputValue()) === '0.00');
await row3.locator('input').nth(1).fill('2');
await row3.locator('input').nth(2).fill('1.50');
await row3.locator('input').nth(2).blur();
await page.click('button:has-text("Merge duplicates")');
await page.click('dialog button:has-text("Merge")');
check('merged to two rows', (await page.locator('.item').count()) === 2);
check('merged qty and total', (await page.locator('.item').first().locator('input').nth(1).inputValue()) === '4' && (await page.locator('.item').first().locator('input').nth(3).inputValue()) === '6.00');
await page.click('#toast button:has-text("Undo")');
check('undo restores three rows', (await page.locator('.item').count()) === 3);
await page.click('button:has-text("Merge duplicates")');
await page.click('dialog button:has-text("Merge")');
const foot2 = await page.locator('.recon').innerText();
check('total check updated after merge', /\$8\.\d\d/.test(foot2) || /short|over|✓/.test(foot2), foot2);
await page.fill('#f-printed', '8.42');
await page.locator('#f-printed').blur();
check('matches printed total', /✓/.test(await page.locator('.recon').innerText()), await page.locator('.recon').innerText());
await page.waitForTimeout(800);
check('draft autosaved', /Draft saved/.test(await page.locator('.status').innerText()));

// reload: draft is restored from IndexedDB
const url = page.url();
await page.reload();
await page.waitForSelector('.review');
check('draft restored after reload', (await page.inputValue('#f-store')) === 'Test Mart' && (await page.locator('.item').count()) === 2);

// save, then download CSV
await page.click('button:has-text("Save")');
await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved');
check('saved', true);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download CSV")')]);
const csv = readFileSync(await dl.path(), 'utf8');
console.log('--- CSV ---\n' + csv.replace(/\r/g, '').replace('﻿', '<BOM>'));
check('csv header + 2 rows', csv.split('\r\n').filter(Boolean).length === 3);
check('csv filename', /^2026-12-06_Test-Mart_[0-9a-f]{8}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());

// saved list, reopen, edit, save changes
await page.goto('https://app.test/#/saved');
await page.waitForSelector('.saved');
check('saved list has one receipt', (await page.locator('.list.selectable > li a').count()) === 1);
await page.click('.list.selectable > li a');
await page.waitForSelector('.review');
await page.fill('#f-store', 'Test Mart 2');
await page.locator('#f-store').blur();
await page.click('button:has-text("Save changes")');
await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved');
await page.goto('https://app.test/#/saved');
await page.waitForSelector('.saved');
check('edit persisted', (await page.locator('.list.selectable').innerText()).includes('Test Mart 2'));
// save as copy -> two receipts
await page.click('.list.selectable > li a');
await page.waitForSelector('.review');
await page.click('button:has-text("Save as copy")');
await page.click('button:has-text("Save")');
await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved');
await page.goto('https://app.test/#/saved');
await page.waitForSelector('.saved');
check('two receipts after save-as-copy', (await page.locator('.list.selectable > li a').count()) === 2);
// combined + zip downloads
await page.locator('input[aria-label="Select all shown"]').check();
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download CSV (one file)")')]);
const csv2 = readFileSync(await dl2.path(), 'utf8');
check('combined csv has one header and 4 rows', csv2.split('\r\n').filter(Boolean).length === 5 && csv2.split('record_id').length === 2);
const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download ZIP")')]);
check('zip download', dl3.suggestedFilename().endsWith('.zip'), dl3.suggestedFilename());
// delete selected
await page.click('button.danger:has-text("Delete")');
await page.click('dialog button:has-text("Delete")');
await page.waitForFunction(() => document.querySelector('.empty'));
check('delete removed all', true);

// storage full: the user is asked which records to delete, then the pending save completes
async function manualReceipt(store) {
  await page.goto('https://app.test/#/');
  await page.click('text=Enter manually');
  await page.waitForSelector('.review');
  await page.fill('#f-store', store);
  await page.click('text=+ Add item');
  await page.locator('.item').first().locator('input').nth(0).fill('Thing');
  await page.locator('.item').first().locator('input').nth(3).fill('1.00');
  await page.locator('.item').first().locator('input').nth(3).blur();
}
await manualReceipt('Old Shop');
await page.click('button:has-text("Save")');
await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved');
await manualReceipt('New Shop');
await page.evaluate(() => {
  const orig = app.repo.saveReceipt.bind(app.repo);
  let n = 0;
  app.repo.saveReceipt = async (...a) => { if (n++ === 0) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); return orig(...a); };
});
await page.click('button:has-text("Save")');
await page.waitForSelector('dialog.modal');
check('quota dialog lists saved receipts', (await page.locator('dialog .pick').count()) === 1);
await page.locator('dialog .pick input').check();
await page.click('dialog button:has-text("Delete 1 record")');
await page.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved');
await page.goto('https://app.test/#/saved');
await page.waitForSelector('.saved');
const names = await page.locator('.list.selectable').innerText();
check('after freeing space the pending receipt was saved and the old one deleted', names.includes('New Shop') && !names.includes('Old Shop'));

check('no console errors or warnings', problems.length === 0, problems.join(' | '));
await browser.close();
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
