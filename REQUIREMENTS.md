# Receipt-to-CSV: Requirements (draft)

## 1. Scope
A static, single-page web app. All processing runs in the browser, with no server calls after the page loads. OCR runs through WASM (for example Tesseract.js), and the parsing and CSV logic is plain JavaScript. All assets, including the OCR model, are bundled or cached so the app works offline after the first load.

## 2. Capture and processing
- **FR-1** The user can take a photo (a file input with `capture`, which opens the camera on phones) or upload an image (JPEG and PNG everywhere; HEIC only where the browser can decode it, otherwise a clear message).
- **FR-2** Preprocessing before OCR: downscale, automatic crop to the paper, automatic orientation, scaling and contrast. The user can drag the crop frame and rotate the image. (Deskew and thresholding were tried and made results worse on crumpled receipts; see architecture.md section 5.)
- **FR-3** OCR plus a receipt parser extract:
  - store name
  - purchase date
  - line items (name, quantity, unit price, line total)
  - subtotal, tax and grand total, where printed
- **FR-4** Show progress during processing. Processing must not block the UI (run it in a Web Worker).
- **FR-5** If OCR can't parse something, leave the field blank and flag it. Never invent values.
- **FR-5a** If OCR yields no usable items, open an empty, editable receipt for manual entry (with the image shown if there is one) instead of an error.
- **FR-5b** Dates on receipts are read as US format (`MM/DD/YY` or `MM/DD/YYYY`). If that reading is invalid (for example month 13), leave the date as entered, flag it for review, and don't guess a different format. Dates are stored and exported in ISO 8601 (`YYYY-MM-DD`).

## 3. Output record
One CSV row per receipt item, with these columns:

| Column | Notes |
|---|---|
| `record_id` | Identifies the receipt (the saved record). Shared by all rows of that receipt (UUID). |
| `item_id` | Unique per row (UUID). |
| `date` | ISO 8601 (`YYYY-MM-DD`). |
| `store` | |
| `item_name` | As printed on the receipt. |
| `quantity` | |
| `unit_price` | |
| `line_total` | Pre-tax. |
| `taxable` | `true` or `false`. |
| `line_total_with_tax` | `line_total` plus the row's share of the receipt's total tax (see FR-10a). |
| `purchaser` | |

- **FR-6** Every CSV, including combined ones, has exactly one header row and no separators or blank lines between receipts. CSV output follows RFC 4180: quoting, UTF-8 with BOM for Excel, and CRLF line endings. Cells starting with `= + - @` are escaped to prevent formula injection.

## 4. Review and edit
- **FR-7** After processing, show an editable table next to the receipt image.
- **FR-8** Receipt-level fields (date, store, purchaser, tax rate) apply to all rows. Changing them updates every row. There is one tax rate per receipt.
- **FR-8a** Each row has a "taxable" checkbox, checked by default. Tax applies only to checked rows; for unchecked rows `line_total_with_tax` equals `line_total`.
- **FR-8b** Purchasers are a managed list in settings: add, rename and delete. Exactly one is marked default (if the list is non-empty). A new receipt starts with the default purchaser, and the user can pick any other from the list per receipt. Deleting a purchaser doesn't alter saved receipts, which keep the name as text.
- **FR-9** Every cell is editable. Rows can be added and deleted.
- **FR-10** Derived values recalculate live: `line_total = qty × unit_price`, and tax-inclusive totals follow the tax rate. A manual override on a cell is respected and visibly marked.
- **FR-10a** Tax is computed per receipt, not per row. Receipt total tax = `round(tax rate × sum of taxable line totals)`, rounded once to cents. If the receipt prints a tax amount, that amount is used as the total tax until the user edits the tax rate, and the rate is shown as derived. The total tax is then distributed over the taxable rows in proportion to their line totals, using the largest-remainder method so the row amounts sum exactly to the total tax. Each row's `line_total_with_tax` is its `line_total` plus its share. Non-taxable rows get no tax.
- **FR-11** Show a reconciliation check: sum of line totals against the receipt's printed subtotal and total, with a warning on mismatch.
- **FR-11a** The receipt's printed grand total is extracted (FR-3), stored on the receipt as its own field, shown in the receipt-level fields, and editable. It is blank and flagged if it can't be read; it is never calculated from the items and then presented as printed.
- **FR-11b** The check compares the total of the items to the printed total. "Total of the items" means the sum of `line_total_with_tax` over all rows (equivalently, subtotal plus the receipt's tax), because the printed total includes tax. If the two differ by even one cent, show a prominent warning that states both amounts and the difference (for example "Items add up to $41.20; receipt says $42.05 (short by $0.85)"). The warning updates live on every edit and disappears when they match. If no printed total exists, say the check could not be done instead of showing a pass.
- **FR-11c** The warning never blocks saving or downloading. The saved list shows a badge with the difference on receipts that don't match, and has a filter to show only those.
- **FR-11d** Merging (FR-12c) leaves the total of the items unchanged, so merging never changes the result of the check.
- **FR-12** Flag low-confidence cells for the user to check.
- **FR-12a** Discounts, coupons, deposits and tips are their own rows, with negative amounts where applicable.
- **FR-12c** Merging duplicates. A "Merge duplicates" button sits at the bottom of the item list, next to "Add item".
  - Duplicates are rows with the same name (compared ignoring case, surrounding and repeated spaces) and the same unit price.
  - Merging replaces each group with one row. Its quantity is the sum of the quantities, and its line total is the sum of the line totals, so the receipt total stays exactly the same. The row keeps the first row's position, name, taxable flag and `item_id`. The other rows' `item_id`s are retired and never reused.
  - All duplicate groups are merged at once (decided).
  - Before merging, show what will be merged (which rows, and the resulting quantity and total) and let the user confirm or cancel. After merging, a toast offers Undo.
  - Rows that match on name but differ in unit price, or in taxable flag, are not merged automatically. They are listed as "similar, not merged", and the user can pick them to be merged by hand.
  - If no duplicates are found, say so.
- **FR-12d** Item name picker. Each item name is a text field. Clicking in the field edits the name by hand, exactly as now. A small button beside the field (at least 44×44 px touch target, labelled "Choose from this receipt's items" for screen readers) opens a dropdown of the other item names on the same receipt, with each name appearing once. Picking one fills in the name. It changes only the name, and does not offer to merge; quantity, price and the taxable flag stay as they are. The user can then merge the rows with FR-12c.
- **FR-12b** For weighed items, quantity is the weight and unit price is the per-unit price (for example 1.3 lb @ $2.00/lb).

## 5. Persistence
- **FR-13** Use IndexedDB for all persistence (receipts, drafts and settings, including the purchaser list). Autosave on every edit, debounced and written asynchronously, including mid-review drafts, so a refresh or crash loses nothing.
- **FR-14** Store space-efficiently:
  - Keep one record per receipt, with items as arrays rather than keyed objects. Index only what the saved list needs (date, store, receipt id).
  - Store dates as ints and money as integer cents.
  - By default, don't store the source image. It exists only in memory during the capture and review session, so a receipt reloaded from storage has no image beside it.
  - An opt-in setting ("Keep receipt images", off by default) stores a downscaled copy (about 1000 px, JPEG or WebP) in a separate object store, keyed by `record_id`. The image is deleted with its receipt, counts toward the size shown in the delete list (FR-16), and is shown beside the receipt when it is reloaded.
- **FR-15** Track usage with `navigator.storage.estimate()`. Catch `QuotaExceededError` (including on transaction abort) and warn before the quota is reached (for example at 80%). Request persistent storage (`navigator.storage.persist()`) so the browser is less likely to evict data, and tell the user if it isn't granted. Safari can evict script-written data after a period of non-use.
- **FR-16** When storage is full, show a list of saved receipts (date, store, total, size) with multi-select delete. The pending save completes only after space is freed. The user's current work is never silently dropped.
- **FR-17** A "Saved receipts" view lists, searches and sorts saved receipts. Opening one loads it into the review screen. Saving overwrites it (same `record_id`) or saves it as a copy.

## 6. Export
- **FR-18** Download the current receipt as a CSV.
- **FR-19** From the saved list, download one receipt, a selection, or all receipts as individual files or one combined CSV. Individual files are delivered together as a single ZIP (using a small bundled JS library). Combined CSVs use one header row (FR-6).
- **FR-20** Filenames are descriptive, for example `2026-12-06_StoreName_<shortid>.csv`.

## 7. Mobile
- **MR-1** Mobile-first responsive layout. Every feature is usable on a phone-width screen (about 360 px) in portrait, and the layout scales up for tablet and desktop.
- **MR-2** Touch targets are at least 44×44 px. Inputs use the right mobile keyboards (`inputmode="decimal"` for money and quantity, date picker for dates) and font sizes of at least 16 px so iOS doesn't zoom on focus.
- **MR-3** The item table must not need horizontal scrolling for the main fields. On narrow screens each item renders as a stacked card (or a compact row that expands to edit), not a squeezed table.
- **MR-4** Camera capture is the primary action on the start screen and opens the rear camera directly, with upload as the alternative.
- **MR-5** Receipt-level fields (date, store, purchaser, tax rate) and the reconciliation total stay easy to reach while editing a long list, for example in a sticky header or footer.
- **MR-6** Downloads work on iOS Safari and Android Chrome. Where the Web Share API is available, offer "Share/Save" as well.
- **MR-7** OCR and image preprocessing stay within mobile memory limits (downscale large camera images before OCR), and the app doesn't crash on 12 MP+ photos.
- **MR-8** Respects safe-area insets and works in both light and dark system themes.
- **MR-9** Installable as a PWA (manifest plus service worker), which also provides the offline caching from section 1.

## 8. Non-functional
- Hosted as a static site on GitHub Pages (HTTPS, which camera access and the service worker need). The app is served from a subpath (`/<repo>/`), so all asset URLs and the service worker scope are relative, and there is no server-side routing. Third-party assets (OCR engine, language data, ZIP lib) are self-hosted in the repo, not loaded from a CDN.
- Works on current Chrome, Safari and Firefox, desktop and mobile.
- Nothing leaves the device. State this in the UI and use no analytics or external requests.
- OCR of a typical receipt finishes in under about 15 seconds on a mid-range phone.
- Accessible: keyboard-navigable table, labels, and sufficient contrast.

## 9. Decisions and open questions
1. **OCR accuracy:** RESOLVED. Start with Tesseract.js. Replace it if accuracy is unsatisfactory. Consequence: the OCR engine sits behind a small interface (image in, text lines with bounding boxes and confidences out), so the receipt parser doesn't depend on Tesseract and the engine can be swapped.
2. **Storage:** RESOLVED. IndexedDB (changed from `localStorage`), compact records, no images stored (see FR-13 to FR-15).
3. **Purchaser:** RESOLVED. Managed list of purchasers with exactly one default (see FR-8b).
4. **Tax:** RESOLVED. One rate per receipt, per-row "taxable" checkbox, checked by default (see FR-8, FR-8a).
5. **Discounts, coupons, deposits, tips:** RESOLVED. Own rows, negative where applicable (FR-12a).
6. **Weighed items:** RESOLVED. Quantity is the weight, unit price is per unit (FR-12b).
7. **Locale:** RESOLVED. USD and `.` decimals for v1.
8. **Stack:** RESOLVED. TypeScript and Tesseract.js, built with Vite; the screens are still vanilla JS. Moving them to React and MUI (see MIGRATION.md).
9. **Multi-page or long receipts:** RESOLVED. Out of scope for v1. One image per receipt.

## 10. Testing
- Real sample receipts live in `testImages/` and are private: they, and any test that references them, are never committed. This is enforced in `.gitignore` (`testImages/`, `tests/local/`, `*.local.test.*`, `*.local.spec.*`). Tests that need the images go in `tests/local/` or use the `.local.test.js` suffix.
- Committed tests use only synthetic inputs (hand-written OCR text and generated images), so they run without the private images.
