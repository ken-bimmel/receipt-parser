# Receipt-to-CSV: Technical Design

Companion to [REQUIREMENTS.md](REQUIREMENTS.md). Requirement IDs (FR-n, MR-n) refer to that file.

## 1. Principles
- **Static and client-only.** TypeScript (strict), React and MUI, built with Vite. No router or state library.
- **Pure core, thin shell.** Money, tax, parsing, CSV and record logic are DOM-free pure modules that run unchanged in Node, so they can be unit-tested without a browser. Browser APIs (camera, canvas, IndexedDB, service worker) live in a few shell modules.
- **Swappable OCR.** The parser depends only on an `OcrResult` shape, never on Tesseract (see 4).
- **Integer money.** Amounts are integers, never floats, so rounding is explicit and testable.
- **Self-hosted assets.** The OCR worker, WASM core and language data are vendored in the repo; the Tesseract.js and fflate libraries come from npm and are bundled at build time. There are no CDN or network calls (FR section 8).

## 2. Layout
```
index.html
vite.config.js             build; fills in the service worker's file list
public/                    copied as is: manifest, icons, vendor/tesseract (worker, core, eng traineddata)
src/
  main.tsx                 boot and browser-level wiring
  sw.js                    service worker (precache + update flow)
  model/
    types.ts               shared data shapes
    money.ts               parse/format, cents and mills helpers
    receipt.ts             record factory, schema version, migrations
    compute.ts             derived values: row totals, tax, reconciliation
    tax.ts                 total-tax allocation (largest remainder)
  process.ts               pipeline: crop, orient, scale, chunk, OCR (pure)
  image/
    load.ts                File -> ImageData (EXIF orientation), JPEG encode
    ops.ts                 pure pixel ops: crop, rotate, scale, contrast, threshold
    analyze.ts             paper box, text axis, skew
  ocr/
    engine.ts              OcrEngine interface docs + engine registry
    tesseract-engine.ts    Tesseract.js adapter (worker, idle shutdown, abort)
  parse/
    lines.ts               group/sort OCR output into text lines + columns
    patterns.ts            regexes, keyword lists, OCR digit fix-ups
    parser.ts              OcrResult -> ParsedReceipt
  csv/
    csv.ts                 RFC 4180 writer, injection-safe text cells
    export.ts              file naming, ZIP (fflate), download/share
  storage/
    db.ts                  IndexedDB open/upgrade, typed transactions
    repo.ts                receipts, drafts, images, settings API
    quota.ts               estimate, persist(), QuotaExceeded handling
  ui/
    App.tsx                theme provider, hash router, error boundary
    app.ts, hooks.ts       shared app object (repo, settings, session, navigation) and React access to it
    session.ts             in-memory current receipt, draft autosave, save
    components.tsx         shared pieces, including fields that commit on blur or Enter
    feedback.ts, FeedbackHost.tsx   toasts and dialogs
    storage-dialog.tsx, format.ts, theme.ts
    screens/               Home, Capture, Review (with ItemRow), Saved, Settings
tests/                     committed tests, synthetic inputs only
tests/local/               private tests using testImages/ (gitignored)
testImages/                private sample receipts (gitignored)
```

## 3. Data model

### 3.1 Units
| Quantity | Stored as | Why |
|---|---|---|
| Line totals, tax, printed totals | integer **cents** | exact sums |
| Unit price | integer **mills** (1/1000 $) | handles prices like $0.899/lb |
| Quantity | integer **thousandths** | handles weights like 1.305 lb |
| Tax rate | integer **thousandths of a percent** (`8250` = 8.25%, `8253` = 8.253%) | derived rates aren't round |
| Date | ISO string `YYYY-MM-DD`, or `""` if unknown/invalid | FR-5b |

### 3.2 Receipt record (one per receipt)
```js
{
  v: 1,                       // schema version
  id: "uuid",                 // = CSV record_id
  date: "2026-12-06",
  store: "Corner Market",
  purchaser: "Sam",           // stored as text
  taxRate: 8250,              // 8.25%
  taxTotal: null,             // cents; set from the printed tax, null = compute from rate (FR-10a)
  printed: { subtotal: 1234, tax: 102, total: 1336 },   // cents, null where absent
  flags: 0,                   // receipt-level review flags: 1 = date, 2 = store
  items: [ Item, ... ],
  created: 1765000000000, updated: 1765000100000,
  size: 812                   // approx bytes, for the delete list (FR-16)
}
```
`Item` is stored as an array rather than an object (FR-14):
```js
//   0      1     2          3         4           5       6      7
// [ id, "name", qtyMilli, unitMills, totalCents, taxable, edited, flags ]
```
- `id` is the CSV `item_id` (a UUID, stable across edits and re-saves).
- `taxable` is 0 or 1, and new rows default to 1.
- `edited` is a bitmask of cells the user changed by hand (name = 1, qty = 2, unit = 4, total = 8). It drives the visible "edited" mark (FR-10) and nothing else.
- `flags` is a bitmask of review flags using the same cell bits, plus 16 = the whole row failed to parse. A cell's bit is cleared when the user edits it.

Derived values (row tax share, `line_total_with_tax`, reconciliation) are never stored. `compute.ts` recomputes them from the record (FR-10, FR-10a).

### 3.3 Edit rules for qty, unit price and total
Editing quantity or unit price recomputes `total = round(qty × unit)`. Editing the total recomputes `unit = total / qty`. This keeps the three consistent, and the `edited` bit shows which one the user set. Discount rows use qty 1 and a negative total (FR-12a).

## 4. OCR layer

```js
// ocr/engine.ts
// recognize(image, { onProgress, signal }) -> Promise<OcrResult>
OcrResult = {
  width, height,                       // pixels of the image that was recognized
  lines: [{
    text, conf,                        // 0-100
    bbox: { x0, y0, x1, y1 },
    words: [{ text, conf, bbox }]
  }]
}
```
- **Tesseract adapter:** `Tesseract.createWorker` with self-hosted `workerPath`, `corePath` and `langPath` (all relative, so they work under `/<repo>/`). Tesseract spawns its own Web Worker, so recognition doesn't block the UI (FR-4). The worker is created on first use, reused, and terminated after an idle period to free memory on phones (MR-7).
- **Settings to start with:** page segmentation mode 4 (single column of variable-size text) with `preserve_interword_spaces=1`, because receipts are column-aligned. The tessdata "fast" English model is used for size. Both are expected to be tuned against the sample receipts.
- **Replacing the engine:** write a new adapter returning `OcrResult` and register it in `engine.ts`. Nothing else changes.

## 5. Image pipeline (`src/process.ts`, `src/image/`)
Built and tuned against real phone photos of crumpled receipts on a table (see 12). Each step is a pure function on `ImageData`-like objects, so it runs in Node tests and in the browser.
1. **Load (`image/load.ts`):** `createImageBitmap(file, { imageOrientation: 'from-image' })` applies EXIF rotation. HEIC works only where the browser decodes it (Safari). Elsewhere the user sees a clear "format not supported" message (FR-1). The image is capped at 3000 px on its long side before any pixel work (MR-7).
2. **Find the paper (`analyze.findPaperBox`):** receipt paper photographs bluish-white while wooden or warm tables have red well above blue. The mask is closed morphologically, and the largest connected component's bounding box is the suggested crop. The user can drag the corners to change it, or choose "Whole photo".
3. **Orient:** the user can rotate by 90° (this fixes the orientation). Otherwise `detectTextAxis` guesses whether lines run horizontally or vertically, and the engine reads a strip from the middle of each candidate rotation (two, or all four if neither reads as text). The rotation whose strip has the most confident real words wins. The ink-profile heuristic alone proved unreliable, so OCR is the judge.
4. **Scale:** the receipt is scaled to 1500 px wide (about the smallest size where thermal print is reliably legible) and its contrast is stretched.
5. **Chunk:** images taller than about 4000 px are cut into overlapping chunks of 3200 px. Each line is kept from the chunk that owns its centre, so lines are never duplicated or split.
6. **Read:** Tesseract page-segmentation mode 6 (one uniform block) keeps an item and its price on one line. If that finds fewer than 3 price-like lines, mode 4 is tried too and the better result kept.

Tried and rejected on the sample photos, but left available as options in `prepareChunk`: global or per-chunk **deskew** (`estimateSkew`) and **local binarization** (`binarizeLocal`). Both made OCR *worse* on crumpled receipts (the skew estimate was often wrong, and thresholding eroded thin print), and Tesseract copes with a few degrees of tilt itself. Perspective correction is not in v1.

## 6. Parser (`parse/parser.ts`)
`parse(ocrResult, { today }) -> ParsedReceipt`, a pure function that produces the same shape as the record in 3.2, plus per-cell confidence and the source line's bbox (kept in memory only, to highlight a row on the image).

Stages:
1. **Lines and columns (`lines.ts`):** re-sort OCR lines by y, then merge pieces that share a baseline. Find the price column: cluster the right edges of tokens that look like money. Anything right-aligned in that column is a price.
2. **Classification (`patterns.ts` keyword lists):** each line becomes one of: store header, date/time, item, subtotal, tax, total, payment/change, discount, quantity modifier, or noise (barcodes, "thank you", addresses and phone numbers).
3. **Store:** the first plausible header line, preferring larger text height and all caps, skipping addresses, phone numbers and dates.
4. **Date:** found by pattern and read as US `MM/DD/YY(YY)`. If invalid, leave it as entered and flag it (FR-5b). Output is ISO.
5. **Item assembly:**
   - A line with trailing price is an item.
   - A following `N @ price` or `1.3 lb @ 2.00/lb` line sets qty and unit on the previous item.
   - A name-only line followed by a price-only line is merged.
   - Lines with a trailing `-`, parentheses, or words like DISC/COUPON/SAVE become negative rows.
   - Trailing tax codes (`T`, `F`, `N`, and similar) set `taxable` when the receipt uses them. The default is taxable.
6. **Totals:** subtotal, tax and total are read into `printed`. Items are taken only from the region between the header and the first total line.
7. **Money normalization:** fix common OCR confusions only inside numeric tokens (`O→0`, `l/I→1`, `S→5`, `1 99→1.99`), and never in item names.
8. **Confidence and flags:** a cell's confidence is the minimum of its words' confidences. Cells below a threshold (starting at 70, tunable), or whose parse failed, are flagged (FR-12). If no items are found, return an empty receipt for manual entry (FR-5a).
9. **Reconciliation:** sum of items against the printed subtotal and total. Results are reported to the UI and never silently corrected (FR-11).

Because the parser takes plain JSON, its tests use hand-written `OcrResult` fixtures and need no images.

## 7. Tax (`model/tax.ts`, `model/compute.ts`)
Implements FR-10a:
1. `taxableSum = Σ total` over rows with `taxable = 1`.
2. `T = receipt.taxTotal ?? round(taxRate × taxableSum)`. It is rounded once, and `T = 0` if `taxableSum ≤ 0`.
3. For each taxable row, `exact_i = T × total_i / taxableSum`. Set `share_i = floor(exact_i)`.
4. `leftover = T − Σ share_i`, which is a whole number of cents with `0 ≤ leftover < n`. Give one extra cent to each of the `leftover` rows with the largest `exact_i − floor(exact_i)`. Ties go to the lower row index, so the result is deterministic.
5. `line_total_with_tax_i = total_i + share_i`. Non-taxable rows get 0.

The shares sum exactly to `T`. Floor and the remainder rule stay correct with negative weights from discount rows. When the user edits the tax rate, `taxTotal` resets to null so the rate takes over. When the printed tax exists, the displayed rate is `taxTotal / taxableSum` and is marked as derived.

## 8. CSV and export
- **Columns, in order:** `record_id, item_id, date, store, item_name, quantity, unit_price, line_total, taxable, line_total_with_tax, purchaser`.
- **Formatting:** money as `0.00`, unit price with 2 to 3 decimals, quantity with up to 3 decimals and trailing zeros trimmed, `taxable` as `true` or `false`, dates as ISO.
- **Safety:** only free-text columns (`store`, `item_name`, `purchaser`) are guarded against formula injection, by prefixing a `'` when they begin with `= + - @`, tab or CR. Numeric columns aren't touched, so negative amounts stay valid numbers. Fields containing `,`, `"` or newlines are quoted, with CRLF line endings and a UTF-8 BOM (FR-6).
- **Combined CSV:** one header, then all rows of all selected receipts, ordered by date then record (FR-6, FR-19).
- **ZIP:** `fflate` (small, ESM, bundled) builds the archive in memory. File names follow FR-20, with a numeric suffix on collisions.
- **Delivery:** a `Blob` plus an `<a download>` click. Where `navigator.canShare({ files })` is true, also offer Share (MR-6). The `Blob` URL is revoked after use.

## 9. Storage (IndexedDB)

### 9.1 Database `receipt-parser`, version 1
| Object store | Key | Contents | Indexes |
|---|---|---|---|
| `receipts` | `id` | saved receipt records | `date`, `store`, `updated` |
| `drafts` | `id` | in-progress copy of a receipt (new or reloaded) | `updated` |
| `images` | `recordId` | `{ recordId, blob, size }`, only when "Keep receipt images" is on | none |
| `settings` | `key` | purchasers (`{id, name}` list), default purchaser id, keep-images flag, last tax rate | none |

Upgrades go through a `onupgradeneeded` step table keyed by version. Records carry `v` for record-level migrations in `receipt.ts`.

### 9.2 Draft and save flow
- Every edit updates the in-memory receipt and schedules a debounced (about 500 ms) write to `drafts`. It is flushed immediately on `visibilitychange` and `pagehide` (FR-13).
- **Save** writes the receipt (and image, if enabled) to `receipts` and removes the draft in **one transaction**. Loading a saved receipt creates a draft copy, so the saved record doesn't change until Save, and the user chooses overwrite or Save as copy, which assigns new `id` and `item_id`s (FR-17).
- The home screen lists leftover drafts so they can be resumed or discarded.

### 9.3 Quota (`quota.ts`, FR-15 and FR-16)
- On startup call `navigator.storage.persist()` and tell the user if it is refused. Show usage from `navigator.storage.estimate()` in Settings and warn at 80%.
- Writes catch `QuotaExceededError` (it can surface as a transaction abort). The pending write is held in memory, a delete dialog lists receipts (date, store, total, size including any image) with multi-select, and the write is retried after deletion. The user's work is never discarded without their action. If a draft autosave can't be written, a persistent banner says so.
- The delete dialog is reachable manually from Settings too.

## 10. UI

### 10.1 State and routing
- Hash routes (`#/`, `#/scan`, `#/review/:id`, `#/saved`, `#/settings`) because GitHub Pages has no server-side routing.
- One in-memory "current receipt" store with `subscribe`, read by React through `useSyncExternalStore`. Screens render from `compute(receipt)`, and edits go through functions that apply the rules in 3.3 and 7. No screen mutates the record directly.

### 10.2 Screens
- **Home:** large Scan button (rear camera, `capture="environment"`), Upload, resume drafts, saved receipts, settings (MR-4).
- **Capture and crop:** crop and rotate, then Process.
- **Processing:** progress from `onProgress`, with Cancel (`AbortSignal`).
- **Review:** receipt header fields (date, store, purchaser select, tax rate), item list, totals and reconciliation, image pane (when available), Save and Download.
- **Saved:** search, sort, multi-select, per-receipt and bulk download (single CSV, combined CSV, or ZIP), delete.
- **Settings:** purchaser list (add, rename, delete, one default), keep-images toggle, storage usage.

### 10.3 Mobile (MR-1 to MR-8)
- Review items render as cards in a single column below 720 px and as a table above. The same item component handles both, switched by media queries.
- The header fields and the totals/reconciliation bar are sticky (MR-5), with `env(safe-area-inset-*)` padding.
- Inputs: `inputmode="decimal"` for money and quantity, `type="date"` for the date, and a 16 px minimum font size.
- Light and dark MUI colour schemes that follow `prefers-color-scheme` (`theme.ts`).

## 11. PWA and GitHub Pages
- All URLs are relative. `manifest.webmanifest` has `start_url: "./"` and `scope: "./"`. The service worker is registered as `./sw.js`, so it works under `/<repo>/`.
- `src/sw.js` precaches every built file except the OCR engine in a cache versioned by the file list. The engine files (a few MB each) go into a separate cache on first use or from Settings, which survives app updates. Later runs work offline. A new service worker triggers an "Update available, reload" toast, and old caches are removed on activate.
- Deploy: GitHub Actions builds the default branch and publishes `dist/`. `testImages/` and `tests/local/` are gitignored, so they are never published.

## 12. Testing
- **Runner:** Vitest on the pure modules. `npm run typecheck` checks the TypeScript separately, since neither Vite nor Vitest does.
- **Unit tests (committed):** `money` (parse/format, negatives, OCR fix-ups), `tax` (allocation sums to total, ties, negative rows, no taxable rows), `compute` (edit rules), `csv` (quoting, injection guard, BOM, one header on combined output), and `parser` using hand-written `OcrResult` fixtures for each receipt style we want to support.
- **Local tests (not committed):** `tests/local/` runs the real image pipeline and Tesseract over `testImages/` in Node and prints a report: store, date, item count, and whether items reconcile with the printed totals. It is a harness to tune preprocessing and parser rules, and to decide whether Tesseract is good enough.
- **Browser smoke test (committed):** `npm run test:e2e` drives Chromium through manual entry, autosave and reload, save, reopen and edit, save as copy, combined CSV and ZIP download, delete, and the storage-full recovery dialog. It runs against `dist/` through Playwright route interception with the service worker blocked. A separate test serves `dist/` on localhost and checks that the app reloads and reads a photo offline.
- **Manual checks still needed:** iOS Safari and Android Chrome for camera capture, share, install and offline use.

## 13. Risks
| Risk | Mitigation |
|---|---|
| Tesseract accuracy on thermal paper and phone photos | Crop and contrast tools, tuned preprocessing and PSM, flag and review UI, and the swappable `OcrEngine` |
| Parser brittleness across store layouts | Rule-based but data-driven (keyword lists in `patterns.ts`), fixtures for each layout, reconciliation shows when it fails |
| Memory on phones (WASM plus large bitmaps) | Downscale first, one reused worker, terminate when idle |
| Safari evicting data | `persist()` request, user notice, easy CSV export |
| First-load download size | Vendor only the needed OCR core and English fast model, precache with visible progress |
| HEIC on non-Safari browsers | Clear message to convert or use the camera, no heavy decoder in v1 |

## 14. Suggested build order
1. Pure core: `money`, `tax`, `compute`, `csv`, with tests.
2. Storage (`db`, `repo`, `quota`) and the draft/save flow.
3. UI shell with manual entry, review and saved screens, which gives a usable app before OCR exists.
4. OCR adapter and image pipeline, run first as the local harness against `testImages/`.
5. Parser, iterated against the harness report.
6. Mobile polish, PWA and offline, GitHub Pages deploy.
