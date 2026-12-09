# Migration plan: TypeScript, Vite and MUI

MUI is a React library, so this also means rewriting the UI in React. The type conversion is mostly mechanical; the UI rewrite is where the work and risk are. About 900 lines of screen code get rewritten, while the model, parser, CSV, storage and image logic only gain types.

Each phase should end with the unit and browser tests passing, and be deployable.

## Phase 0: make the browser tests a safety net

- [x] Change the end-to-end (e2e) tests from CSS classes and input positions to roles and labels, with `data-testid` where needed. Do this against the current app, because MUI will change the DOM.
- [x] Make [photo.e2e.mjs](tests/e2e/photo.e2e.mjs) exit non-zero when a check fails.

## Phase 1: Vite, still in JavaScript

- [x] Check that the target versions install together: Vite 8, TypeScript 7, React 19, MUI 9, Vitest 5, vite-plugin-pwa 2.
- [x] Set `base: './'` so the app still works under the GitHub Pages subpath.
- [x] Move the manifest, icons and `vendor/tesseract/` into `public/`.
- [x] Import `tesseract.js` and `fflate` from npm. Pin `tesseract.js` to 7.0.0, which matches the vendored files.
- [x] In `src/ocr/tesseract-engine.ts`, resolve the OCR files from `document.baseURI`; `import.meta.url` will point into the bundle.
- [x] Replace `sw.js`, `precache.js` and `tools/gen-sw.mjs` with `vite-plugin-pwa` using a custom service worker (`injectManifest`):
  - Keep the name `sw.js`, so installed copies update.
  - Keep the `engine-v1` cache, so users don't download the OCR files again.
  - Delete the old `shell-*` caches.
  - Reload on `vite:preloadError`, so an open tab survives a deploy that removes old chunks.
- [x] Point the e2e tests and `.github/workflows/pages.yml` at `dist/`, and run the e2e tests in CI.

## Phase 2: TypeScript

- [x] Use `strict`, `erasableSyntaxOnly` and `.ts` import extensions, and add `npm run typecheck` to CI.
- [x] Define the shared types first: `Receipt`, `Item` (a labeled tuple, so the stored format doesn't change), `Settings`, `OcrResult`, `OcrEngine`.
- [x] Convert from the bottom up: `model`, then `csv`, `parse`, `image`, then `storage`, `ocr`, `process`, then `session`.
- [x] Move the unit tests to Vitest.
- [x] Update the import paths in the ignored `tests/local/` scripts.
- [x] Leave the old screen files in JavaScript, since phase 3 replaces them.

## Phase 3: React and MUI

Done. All screens were switched at once, so no wrapper for the old screens was needed. `@vitejs/plugin-react` is left out because its optional peer dependencies conflict with the build tooling; Vite compiles TSX itself, and the dev server reloads the page instead of hot-swapping components.

- **Foundation:** a theme that follows the system light/dark setting, uses the system font, and keeps 44px touch targets and 16px inputs. Keep the small hash router.
- **State:** connect `Session` with `useSyncExternalStore`. It mutates itself, so it needs a version counter, and the review screen should stop setting `session.status` directly.
- **Order:** app shell and dialogs, Settings, Saved, Home, Capture, Review. During the transition, a wrapper component can host the old screens.

| Current | Replacement |
|---|---|
| `modal`, `confirmDialog` | `Dialog` with a promise-based hook |
| `toast` | `Snackbar`, keeping the Undo action |
| Store `datalist` | `Autocomplete` with free text |
| Item name picker | `IconButton` and `Menu` |
| Date and purchaser fields | `TextField`, using the native date and select controls |
| Crop overlay | Custom component with the same pointer logic |

Behaviors in the review screen that are easy to break:

- Fields save on blur or Enter, but React's `onChange` fires on every keystroke. A shared `CommitField` component should handle this.
- Focusing a flagged cell clears its highlight.
- "Add item" focuses the new row.
- Rows should be keyed by item ID, not position.

## Phase 4: cleanup

- [x] Remove `css/app.css`, `src/ui/h.js` and the old vendor files, keeping the license notices.
- [x] Update the README, [architecture.md](architecture.md) and [REQUIREMENTS.md](REQUIREMENTS.md), which currently say "vanilla JS, no framework".
- [ ] Test camera, share, install, offline and upgrade from the current version on real iOS and Android devices.

## Scope

- The database, record format and URLs stay the same, so saved receipts carry over.
- Not included: a redesign, a state library, React Router or MUI X.
- The main cost is a noticeably larger first download from React and MUI. Stopping after phase 2 gives types and a build step without it.
