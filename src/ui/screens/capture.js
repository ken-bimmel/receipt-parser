// Crop/rotate preview, then OCR with progress (FR-1 to FR-4).
import { h } from '../h.js';
import { loadImage, imageToDomCanvas, imageToJpeg } from '../../image/load.js';
import { rotateQuarter } from '../../image/ops.js';
import { findPaperBox } from '../../image/analyze.js';
import { processImage } from '../../process.js';
import { parseReceipt } from '../../parse/parser.js';
import { defaultPurchaserName } from '../../model/settings.js';

const MIN_BOX = 40; // px, in image coordinates

export async function capture(app) {
  const file = app.pending?.file;
  if (!file) { app.nav('#/'); return h('div'); }

  const root = h('section', { class: 'screen capture', 'data-testid': 'screen-capture' });
  const status = h('p', { class: 'muted' }, 'Loading image…');
  root.append(h('h1', null, 'Check the photo'), status);

  let img;
  try { img = await loadImage(file); } catch (e) {
    status.textContent = e.message;
    root.append(h('a', { class: 'btn', href: '#/' }, 'Back'));
    return root;
  }

  let rotated = false;
  let box = findPaperBox(img) ?? { x: 0, y: 0, w: img.width, h: img.height };
  const stage = h('div', { class: 'crop-stage' });
  const canvasHolder = h('div', { class: 'crop-canvas' });
  stage.append(canvasHolder);
  const controls = h('div', { class: 'crop-controls' });
  const progress = h('div', { class: 'progress', hidden: true });
  status.textContent = 'Drag the corners so only the receipt is inside the frame. Text should read left to right; use rotate if it does not (or leave it and the app will try to work it out).';

  const overlay = h('div', { class: 'crop-box' });
  const handles = ['nw', 'ne', 'sw', 'se'].map((c) => h('span', { class: `handle ${c}`, dataset: { corner: c } }));
  overlay.append(...handles);

  function draw() {
    canvasHolder.replaceChildren(imageToDomCanvas(img), overlay);
    place();
  }
  function place() {
    overlay.style.left = `${(box.x / img.width) * 100}%`;
    overlay.style.top = `${(box.y / img.height) * 100}%`;
    overlay.style.width = `${(box.w / img.width) * 100}%`;
    overlay.style.height = `${(box.h / img.height) * 100}%`;
  }

  // dragging: corner handles resize, the box body moves
  let drag = null;
  overlay.addEventListener('pointerdown', (e) => {
    const rect = canvasHolder.getBoundingClientRect();
    drag = { corner: e.target.dataset.corner ?? 'move', sx: e.clientX, sy: e.clientY, box: { ...box }, k: img.width / rect.width };
    overlay.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  overlay.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.sx) * drag.k;
    const dy = (e.clientY - drag.sy) * drag.k;
    let { x, y, w, h: hh } = drag.box;
    const c = drag.corner;
    if (c === 'move') { x += dx; y += dy; }
    if (c.includes('w')) { x += dx; w -= dx; }
    if (c.includes('e')) { w += dx; }
    if (c.includes('n')) { y += dy; hh -= dy; }
    if (c.includes('s')) { hh += dy; }
    if (c === 'move') { x = clamp(x, 0, img.width - w); y = clamp(y, 0, img.height - hh); }
    else {
      x = clamp(x, 0, img.width - MIN_BOX); y = clamp(y, 0, img.height - MIN_BOX);
      w = clamp(w, MIN_BOX, img.width - x); hh = clamp(hh, MIN_BOX, img.height - y);
    }
    box = { x, y, w, h: hh };
    place();
  });
  const endDrag = () => { drag = null; };
  overlay.addEventListener('pointerup', endDrag);
  overlay.addEventListener('pointercancel', endDrag);

  function rotate(turns) {
    img = rotateQuarter(img, turns);
    rotated = true;
    box = findPaperBox(img) ?? { x: 0, y: 0, w: img.width, h: img.height };
    draw();
  }

  let controller = null;
  async function run() {
    controls.hidden = true;
    stage.classList.add('busy');
    progress.hidden = false;
    const bar = h('progress', { max: 1, value: 0 });
    const label = h('p', null, 'Starting…');
    progress.replaceChildren(label, bar, h('button', { class: 'btn', onClick: () => controller?.abort() }, 'Cancel'));
    controller = new AbortController();
    try {
      await import('../../ocr/tesseract-engine.js');
      const { getEngine } = await import('../../ocr/engine.js');
      label.textContent = 'Loading the text reader (first time may take a moment)…';
      const engine = await getEngine('tesseract');
      const result = await processImage(img, engine, {
        crop: box, turns: rotated ? 0 : 'auto', signal: controller.signal,
        onProgress: ({ stage: s, progress: p }) => { label.textContent = s; bar.value = p; },
      });
      const s = app.settings;
      const knownStores = (await app.repo.listReceipts()).map((r) => r.store);
      const { receipt, warnings } = parseReceipt(result.ocr, { taxRate: s.lastTaxRate, purchaser: defaultPurchaserName(s), knownStores });
      const imageBlob = await imageToJpeg(result.image);
      app.session.open(receipt, { imageBlob, dirty: true });
      app.pending = null;
      if (warnings.length) app.toast(warnings[0]);
      app.nav(`#/review/${receipt.id}`);
    } catch (e) {
      controls.hidden = false;
      stage.classList.remove('busy');
      progress.hidden = true;
      if (e.name !== 'AbortError') {
        status.textContent = `Could not read the receipt: ${e.message}. You can try again or enter it manually.`;
        status.classList.add('error');
      }
    }
  }

  controls.append(
    h('button', { class: 'btn', onClick: () => rotate(3), 'aria-label': 'Rotate left' }, '⟲ Rotate left'),
    h('button', { class: 'btn', onClick: () => rotate(1), 'aria-label': 'Rotate right' }, '⟳ Rotate right'),
    h('button', { class: 'btn', onClick: () => { box = { x: 0, y: 0, w: img.width, h: img.height }; place(); } }, 'Whole photo'),
    h('button', { class: 'btn primary', onClick: run }, 'Read receipt'),
    h('a', { class: 'btn', href: '#/', onClick: () => { app.pending = null; } }, 'Cancel'));

  draw();
  root.append(stage, controls, progress);
  return root;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
