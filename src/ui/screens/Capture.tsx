// Crop/rotate preview, then OCR with progress (FR-1 to FR-4).
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
import { useApp, useLoad } from '../hooks.ts';
import { toast } from '../feedback.ts';
import { loadImage, imageToDomCanvas, imageToJpeg } from '../../image/load.ts';
import { rotateQuarter } from '../../image/ops.ts';
import { findPaperBox } from '../../image/analyze.ts';
import { processImage } from '../../process.ts';
import { getEngine } from '../../ocr/engine.ts';
import { parseReceipt } from '../../parse/parser.ts';
import { defaultPurchaserName } from '../../model/settings.ts';
import type { Box as CropBox, RgbaImage } from '../../model/types.ts';

const MIN_BOX = 40; // px, in image coordinates
const HINT = 'Drag the corners so only the receipt is inside the frame. Text should read left to right; use rotate if it does not (or leave it and the app will try to work it out).';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const whole = (img: RgbaImage): CropBox => ({ x: 0, y: 0, w: img.width, h: img.height });
const suggest = (img: RgbaImage) => findPaperBox(img) ?? whole(img);

export function Capture() {
  const app = useApp();
  const [file] = useState(() => app.pending?.file); // kept: app.pending is cleared once the photo is read
  useEffect(() => { if (!file) app.nav('#/'); }, [app, file]);
  return file ? <Loader file={file} /> : null;
}

function Loader({ file }: { file: File }) {
  const loaded = useLoad(async (): Promise<{ img: RgbaImage } | { error: string }> => {
    try { return { img: await loadImage(file) }; }
    catch (e) { return { error: (e as Error).message }; }
  });
  if (loaded && 'img' in loaded) return <Cropper initial={loaded.img} />;
  return (
    <section data-testid="screen-capture">
      <Typography variant="h1">Check the photo</Typography>
      <p>{loaded ? loaded.error : 'Loading image…'}</p>
      {loaded && <Button variant="outlined" color="inherit" href="#/">Back</Button>}
    </section>
  );
}

const HANDLE = { position: 'absolute', width: 32, height: 32, bgcolor: 'primary.main', border: '3px solid #fff', borderRadius: '50%', touchAction: 'none' } as const;
const CORNERS = {
  nw: { left: -16, top: -16, cursor: 'nwse-resize' },
  ne: { right: -16, top: -16, cursor: 'nesw-resize' },
  sw: { left: -16, bottom: -16, cursor: 'nesw-resize' },
  se: { right: -16, bottom: -16, cursor: 'nwse-resize' },
} as const;

function Cropper({ initial }: { initial: RgbaImage }) {
  const app = useApp();
  const [img, setImg] = useState(initial);
  const [box, setBox] = useState(() => suggest(initial));
  const [rotated, setRotated] = useState(false);
  const [progress, setProgress] = useState<{ label: string; value: number } | null>(null);
  const [error, setError] = useState('');
  const holder = useRef<HTMLDivElement>(null);
  const drag = useRef<{ corner: string; sx: number; sy: number; box: CropBox; k: number } | null>(null);
  const controller = useRef<AbortController | null>(null);

  useLayoutEffect(() => { holder.current?.replaceChildren(imageToDomCanvas(img)); }, [img]);

  const rotate = (turns: number) => {
    const next = rotateQuarter(img, turns);
    setImg(next);
    setRotated(true);
    setBox(suggest(next));
  };

  // dragging: corner handles resize, the box body moves
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const rect = holder.current!.getBoundingClientRect();
    const corner = (e.target as HTMLElement).dataset.corner ?? 'move';
    drag.current = { corner, sx: e.clientX, sy: e.clientY, box: { ...box }, k: img.width / rect.width };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) * d.k;
    const dy = (e.clientY - d.sy) * d.k;
    let { x, y, w, h } = d.box;
    const c = d.corner;
    if (c === 'move') { x = clamp(x + dx, 0, img.width - w); y = clamp(y + dy, 0, img.height - h); }
    else {
      if (c.includes('w')) { x += dx; w -= dx; }
      if (c.includes('e')) { w += dx; }
      if (c.includes('n')) { y += dy; h -= dy; }
      if (c.includes('s')) { h += dy; }
      x = clamp(x, 0, img.width - MIN_BOX); y = clamp(y, 0, img.height - MIN_BOX);
      w = clamp(w, MIN_BOX, img.width - x); h = clamp(h, MIN_BOX, img.height - y);
    }
    setBox({ x, y, w, h });
  };
  const endDrag = () => { drag.current = null; };

  const run = async () => {
    setProgress({ label: 'Starting…', value: 0 });
    controller.current = new AbortController();
    try {
      await import('../../ocr/tesseract-engine.ts');
      setProgress({ label: 'Loading the text reader (first time may take a moment)…', value: 0 });
      const engine = await getEngine('tesseract');
      const result = await processImage(img, engine, {
        crop: box, turns: rotated ? 0 : 'auto', signal: controller.current.signal,
        onProgress: ({ stage, progress: value }) => setProgress({ label: stage, value }),
      });
      const s = app.settings;
      const knownStores = (await app.repo.listReceipts()).map((r) => r.store);
      const { receipt, warnings } = parseReceipt(result.ocr, { taxRate: s.lastTaxRate, purchaser: defaultPurchaserName(s), knownStores });
      const imageBlob = await imageToJpeg(result.image);
      app.session.open(receipt, { imageBlob, dirty: true });
      app.pending = null;
      if (warnings.length) toast(warnings[0]);
      app.nav(`#/review/${receipt.id}`);
    } catch (e) {
      setProgress(null);
      const { name, message } = e as Error;
      if (name !== 'AbortError') setError(`Could not read the receipt: ${message}. You can try again or enter it manually.`);
    }
  };

  const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;
  return (
    <section data-testid="screen-capture">
      <Typography variant="h1">Check the photo</Typography>
      <Typography component="p" sx={{ color: error ? 'error.main' : 'text.secondary', my: 1 }}>{error || HINT}</Typography>

      <Box sx={{ position: 'relative', maxWidth: '100%', my: 1.5, touchAction: 'none', userSelect: 'none', ...(progress && { opacity: 0.6, pointerEvents: 'none' }) }}>
        {/* The crop box dims everything outside it with a huge box-shadow. Clip that to the picture (plus room for the corner handles). */}
        <Box sx={{ position: 'relative', lineHeight: 0, width: 'fit-content', maxWidth: '100%', margin: '20px auto', clipPath: 'inset(-20px)' }}>
          <Box ref={holder} sx={{ '& canvas': { maxWidth: '100%', maxHeight: '62vh', width: 'auto', height: 'auto', display: 'block' } }} />
          <Box
            data-testid="crop-box"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            style={{ left: percent(box.x, img.width), top: percent(box.y, img.height), width: percent(box.w, img.width), height: percent(box.h, img.height) }}
            sx={{ position: 'absolute', border: 2, borderColor: 'primary.main', boxShadow: '0 0 0 9999px rgba(0, 0, 0, .45)', cursor: 'move', touchAction: 'none' }}
          >
            {Object.entries(CORNERS).map(([corner, position]) => <Box component="span" key={corner} data-corner={corner} sx={{ ...HANDLE, ...position }} />)}
          </Box>
        </Box>
      </Box>

      {progress ? (
        <Box sx={{ display: 'grid', gap: 1.25, maxWidth: '28rem', mt: 1.5 }}>
          <p>{progress.label}</p>
          <LinearProgress variant="determinate" aria-label="Reading progress" value={progress.value * 100} />
          <Button variant="outlined" color="inherit" onClick={() => controller.current?.abort()}>Cancel</Button>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button variant="outlined" color="inherit" aria-label="Rotate left" onClick={() => rotate(3)}>⟲ Rotate left</Button>
          <Button variant="outlined" color="inherit" aria-label="Rotate right" onClick={() => rotate(1)}>⟳ Rotate right</Button>
          <Button variant="outlined" color="inherit" onClick={() => setBox(whole(img))}>Whole photo</Button>
          <Button variant="contained" onClick={() => void run()}>Read receipt</Button>
          <Button variant="outlined" color="inherit" href="#/" onClick={() => { app.pending = null; }}>Cancel</Button>
        </Box>
      )}
    </section>
  );
}
