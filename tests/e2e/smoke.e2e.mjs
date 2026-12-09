// The built app (dist/) is served to the page by Playwright route interception from disk
// (no listening server), at https://app.test/. The service worker is blocked here.
// Browser smoke test for the whole manual-entry, save, reload and export flow.
// Run: npm run test:e2e   (needs a Chromium; set CHROME=/path/to/chrome if the default is missing)
import { chromium } from 'playwright-core';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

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

const screen = (name) => page.getByTestId(`screen-${name}`).waitFor();
const button = (name, within = page) => within.getByRole('button', { name, exact: true });
const label = (text, within = page) => within.getByLabel(text, { exact: true });
const itemRows = () => page.getByTestId('item-row');
/** The controls of item n (1-based), found by their accessible names. */
const item = (n) => {
  const row = itemRows().nth(n - 1);
  return {
    name: label(`Item name for item ${n}`),
    qty: label(`Qty for item ${n}`),
    unit: label(`Price each for item ${n}`),
    total: label(`Total for item ${n}`),
    taxable: label(`Taxable, item ${n}`),
    withTax: row.getByTestId('with-tax'),
    pick: button(`Choose from this receipt's items, for item ${n}`),
  };
};
const waitSaved = () => page.getByTestId('save-status').filter({ hasText: /^Saved$/ }).waitFor();

await page.goto('https://app.test/');
await screen('home');
check('home renders', await page.getByRole('heading', { level: 1 }).innerText() === 'Receipt to CSV');

// settings: add purchasers, change default
await page.getByRole('link', { name: 'Settings' }).click();
await screen('settings');
await label('New purchaser name').fill('Sam');
await button('Add').click();
await label('New purchaser name').fill('Alex');
await button('Add').click();
const purchasers = page.getByRole('list', { name: 'Purchasers' }).getByRole('listitem');
check('two purchasers listed', (await purchasers.count()) === 2);
await label('Make Alex the default').check();
check('default is Alex', (await purchasers.getByText('Default', { exact: true }).count()) === 1 && (await purchasers.nth(1).getByText('Default', { exact: true }).count()) === 1);
await label('Default tax rate percent').fill('7');
await label('Default tax rate percent').blur();

// manual entry
await page.goto('https://app.test/#/');
await button('Enter manually').click();
await screen('review');
check('purchaser defaults to Alex', (await label('Purchaser').inputValue()) === 'Alex');
check('tax rate defaults to 7', (await label('Tax rate %').inputValue()) === '7.00');
await label('Store').fill('Test Mart');
await label('Date').fill('2026-12-06');
await button('+ Add item').click();
const row = item(1);
await row.name.fill('Milk');
await row.qty.fill('2');
await row.unit.fill('1.50');
await row.unit.blur();
check('total recalculated to 3.00', (await row.total.inputValue()) === '3.00');
check('with-tax 3.21', (await row.withTax.innerText()) === '3.21');
await button('+ Add item').click();
const row2 = item(2);
await row2.name.fill('Bread');
await row2.total.fill('2.00');
await row2.total.blur();
await row2.taxable.uncheck();
check('non-taxable row has no tax', (await row2.withTax.innerText()) === '2.00');
const foot = await page.getByTestId('totals').innerText();
check('totals line', /\$5\.00/.test(foot) && /\$0\.21/.test(foot) && /\$5\.21/.test(foot), foot.replace(/\n/g, ' '));
const printed = label('Total on receipt');
const recon = page.getByTestId('recon');
check('blank new printed total is not flagged by hand entry', (await printed.getAttribute('data-flagged')) === null);
// total check (FR-11a/b)
check('no printed total: check not done', /not done/.test(await recon.innerText()));
await printed.fill('6.00');
await printed.blur();
const warn = await recon.innerText();
check('mismatch warning with both amounts', /\$5\.21/.test(warn) && /\$6\.00/.test(warn) && /short by \$0\.79/.test(warn), warn);
// name picker (FR-12d): add a row, choose Milk from the dropdown, then merge (FR-12c)
await button('+ Add item').click();
const row3 = item(3);
await row3.pick.click();
const options = page.getByTestId('name-option');
check('picker lists other names', (await options.allInnerTexts()).join() === 'Milk,Bread');
await options.filter({ hasText: 'Milk' }).click();
check('picker fills name only', (await row3.name.inputValue()) === 'Milk' && (await row3.total.inputValue()) === '0.00');
await row3.qty.fill('2');
await row3.unit.fill('1.50');
await row3.unit.blur();
const confirmMerge = async () => {
  await button('Merge duplicates').click();
  await button('Merge', page.getByRole('dialog')).click();
};
await confirmMerge();
check('merged to two rows', (await itemRows().count()) === 2);
check('merged qty and total', (await item(1).qty.inputValue()) === '4' && (await item(1).total.inputValue()) === '6.00');
await button('Undo').click();
check('undo restores three rows', (await itemRows().count()) === 3);
await confirmMerge();
const foot2 = await recon.innerText();
check('total check updated after merge', /\$8\.\d\d/.test(foot2) || /short|over|✓/.test(foot2), foot2);
await printed.fill('8.42');
await printed.blur();
check('matches printed total', /✓/.test(await recon.innerText()), await recon.innerText());
await page.waitForTimeout(800);
check('draft autosaved', /Draft saved/.test(await page.getByTestId('save-status').innerText()));

// reload: draft is restored from IndexedDB
await page.reload();
await screen('review');
check('draft restored after reload', (await label('Store').inputValue()) === 'Test Mart' && (await itemRows().count()) === 2);

// save, then download CSV
await button('Save').click();
await waitSaved();
check('saved', true);
const [dl] = await Promise.all([page.waitForEvent('download'), button('Download CSV').click()]);
const csv = readFileSync(await dl.path(), 'utf8');
console.log('--- CSV ---\n' + csv.replace(/\r/g, '').replace('﻿', '<BOM>'));
check('csv header + 2 rows', csv.split('\r\n').filter(Boolean).length === 3);
check('csv filename', /^2026-12-06_Test-Mart_[0-9a-f]{8}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());

// saved list, reopen, edit, save changes
const savedLinks = page.getByTestId('saved-link');
const openSaved = async () => {
  await page.goto('https://app.test/#/saved');
  await screen('saved');
};
await openSaved();
check('saved list has one receipt', (await savedLinks.count()) === 1);
await savedLinks.first().click();
await screen('review');
// saving a field must not move the page, or a tap made right after editing misses
const rowTop = async () => (await itemRows().first().boundingBox()).y;
const topBefore = await rowTop();
await label('Store').fill('Test Mart 2');
await label('Store').blur();
check('status change does not shift the page', (await rowTop()) === topBefore, `${topBefore} -> ${await rowTop()}`);
await button('Save changes').click();
await waitSaved();
await openSaved();
check('edit persisted', (await page.getByTestId('saved-list').innerText()).includes('Test Mart 2'));
// save as copy -> two receipts
await savedLinks.first().click();
await screen('review');
await button('Save as copy').click();
await button('Save').click();
await waitSaved();
await openSaved();
check('two receipts after save-as-copy', (await savedLinks.count()) === 2);
// combined + zip downloads
await label('Select all shown').check();
const [dl2] = await Promise.all([page.waitForEvent('download'), button('Download CSV (one file)').click()]);
const csv2 = readFileSync(await dl2.path(), 'utf8');
check('combined csv has one header and 4 rows', csv2.split('\r\n').filter(Boolean).length === 5 && csv2.split('record_id').length === 2);
const [dl3] = await Promise.all([page.waitForEvent('download'), button('Download ZIP (file per receipt)').click()]);
check('zip download', dl3.suggestedFilename().endsWith('.zip'), dl3.suggestedFilename());
// delete selected
await button('Delete').click();
await button('Delete', page.getByRole('dialog')).click();
await page.getByText('No saved receipts yet.').waitFor();
check('delete removed all', true);

// storage full: the user is asked which records to delete, then the pending save completes
async function manualReceipt(store) {
  await page.goto('https://app.test/#/');
  await button('Enter manually').click();
  await screen('review');
  await label('Store').fill(store);
  await button('+ Add item').click();
  await item(1).name.fill('Thing');
  await item(1).total.fill('1.00');
  await item(1).total.blur();
}
await manualReceipt('Old Shop');
await button('Save').click();
await waitSaved();
await manualReceipt('New Shop');
// window.app is the app's debugging handle; this test relies on it to fake a full disk.
await page.evaluate(() => {
  const orig = app.repo.saveReceipt.bind(app.repo);
  let n = 0;
  app.repo.saveReceipt = async (...a) => { if (n++ === 0) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); return orig(...a); };
});
await button('Save').click();
const dialog = page.getByRole('dialog');
await dialog.waitFor();
check('quota dialog lists saved receipts', (await dialog.getByTestId('pick-record').count()) === 1);
await dialog.getByRole('checkbox').check();
await button('Delete 1 record', dialog).click();
await waitSaved();
await openSaved();
const names = await page.getByTestId('saved-list').innerText();
check('after freeing space the pending receipt was saved and the old one deleted', names.includes('New Shop') && !names.includes('Old Shop'));

check('no console errors or warnings', problems.length === 0, problems.join(' | '));
await browser.close();
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
