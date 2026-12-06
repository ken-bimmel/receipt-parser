# Receipt to CSV

Photograph or upload a receipt, check the items, and download an itemized CSV. Everything runs in the browser: the text is read on your device (Tesseract compiled to WebAssembly) and receipts are stored in the browser's IndexedDB. Nothing is uploaded.

Requirements are in [REQUIREMENTS.md](REQUIREMENTS.md) and the design in [architecture.md](architecture.md).

## Run it

It is a static site with no build step. Serve the folder over HTTP (camera access and the service worker need `https://` or `localhost`):

```sh
python3 -m http.server 8080     # then open http://localhost:8080
```

## Test it

Use Node 24 (`nvm use`).

```sh
npm ci
npm test            # unit tests: money, tax, parser, CSV, storage, image maths
npm run test:e2e    # browser smoke test (needs Chromium; set CHROME=/path/to/chrome if needed)
```

Private sample receipts go in `testImages/`, and any test that reads them goes in `tests/local/` or is named `*.local.test.js`. Both are gitignored and never published. `tests/local/process.local.js` runs the real image pipeline and Tesseract over `testImages/` in Node and dumps what was read to `out/` (also ignored).

## Deploy (GitHub Pages)

In the repository settings choose Pages, Source: GitHub Actions. Pushing to `main` runs [.github/workflows/pages.yml](.github/workflows/pages.yml): tests, then publishes only the app files. The app uses relative URLs, so it works from `https://<user>.github.io/<repo>/`.

If you change files under `src/`, `css/` or `icons/`, run `npm run gen:sw` so the service worker's cache version changes (the workflow does this for you on deploy).

## CSV columns

`record_id` (the receipt), `item_id` (the row), `date` (ISO), `store`, `item_name`, `quantity`, `unit_price`, `line_total`, `taxable`, `line_total_with_tax`, `purchaser`. Tax is worked out once per receipt and shared across taxable rows so the rows add up exactly to the receipt's tax.

## Known limits

- Reading quality depends on the photo. Flat, well-lit, close-up receipts read well; crumpled or low-resolution ones need corrections in the review screen. Every field is editable and the screen shows whether the items add up to the printed total.
- HEIC photos work only in browsers that can decode them (Safari). Elsewhere, use JPEG or PNG.
- Offline use relies on a service worker and the downloaded text reader (about 15 MB, fetched on first use or from Settings). This has not yet been tested on real devices.
- Browsers can clear site data. The app asks for persistent storage, but download CSVs of anything important.

## License

[MIT](LICENSE). Bundled third-party code in `vendor/` keeps its own licenses (see the files alongside each library).
