// Review and edit a receipt (FR-7 to FR-12, FR-17, FR-18).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { Alert, Autocomplete, Box, Button, Paper, TextField, Typography } from '@mui/material';
import { useApp, useLoad, useSettings } from '../hooks.ts';
import { CommitField, ScreenHeader, Actions, Muted, mark, markSx, useCommit } from '../components.tsx';
import { modal, toast } from '../feedback.ts';
import { chooseRecordsToDelete } from '../storage-dialog.tsx';
import { fmtMoney } from '../format.ts';
import { WIDE, XWIDE } from '../theme.ts';
import { ITEM_COLUMNS, ItemRow } from './ItemRow.tsx';
import { compute, totalCheck } from '../../model/compute.ts';
import { I, RFLAG, addItem, setHeader, setPrintedTotal, acknowledgeHeaderFlag, setTaxRate, createItem, cloneAsCopy } from '../../model/receipt.ts';
import { formatCents, formatQty, formatRate, parseCents, parseRate } from '../../model/money.ts';
import { csvBlob, downloadBlob, canShareFiles, shareBlob } from '../../csv/export.ts';
import { csvFileName } from '../../csv/csv.ts';
import { knownStoreNames } from '../../parse/stores.ts';
import { findDuplicates, mergeDuplicates } from '../../model/merge.ts';
import type { Receipt } from '../../model/types.ts';
import type { SessionStatus } from '../session.ts';

const STATUS_TEXT: Record<SessionStatus, string> = {
  idle: '', dirty: 'Saving draft…', draft: 'Draft saved on this device', saved: 'Saved',
  quota: 'Storage full: draft not saved', error: 'Could not save draft',
};

/** Make sure the session holds receipt `id`, restoring it from storage if needed. */
export function Review({ id }: { id: string }) {
  const app = useApp();
  const ready = useLoad(async (isLive) => {
    const { session, repo } = app;
    if (session.receipt?.id === id) return true;
    const draft = await repo.getDraft(id);
    const saved = await repo.getReceipt(id);
    const stored = draft ?? saved;
    const imageBlob = await repo.getImage(id);
    if (!isLive()) return false;
    if (!stored) { toast('That receipt no longer exists'); app.nav('#/'); return false; }
    session.open(stored, { saved: !!saved, imageBlob, draft: !!draft });
    if (draft) toast('Restored your unsaved changes');
    return true;
  });
  return ready ? <Editor /> : null;
}

function Editor() {
  const app = useApp();
  const { session } = app;
  const settings = useSettings();
  const subscribe = useCallback((onChange: () => void) => session.subscribe(onChange), [session]);
  useSyncExternalStore(subscribe, () => session.version);
  useEffect(() => () => { void session.flush(); }, [session]); // write the draft on the way out

  const rows = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [canShare] = useState(() => canShareFiles(new Blob(['x'], { type: 'text/csv' }), 'x.csv'));

  const r = session.receipt;
  if (!r) return null;
  const c = compute(r);
  // Handlers read the session, not this render's `r`: a field commits on blur just before a button's click.
  const update = (fn: (receipt: Receipt) => Receipt) => session.update(fn);
  const flagged = r.items.filter((it) => it[I.FLAGS]).length;

  const addRow = () => {
    flushSync(() => update((x) => addItem(x, createItem({ name: '', total: 0, taxable: 1 }))));
    // focused within the click itself, so that phones open the keyboard
    rows.current?.querySelector<HTMLInputElement>('[data-testid=item-row]:last-child input')?.focus();
  };

  const merge = async () => {
    const { groups, similar } = findDuplicates(session.receipt!);
    if (!groups.length) {
      toast(similar.length ? 'No exact duplicates. Some items have the same name but a different price or tax setting.' : 'No duplicate items found.');
      return;
    }
    const ok = await modal<boolean>('Merge duplicate items?', (close) => (
      <>
        <ul>
          {groups.map((g) => <li key={g.indexes[0]}><strong>{g.name}</strong>{` (${g.indexes.length} rows): quantity ${formatQty(g.qty)}, total ${fmtMoney(g.total)}`}</li>)}
        </ul>
        {similar.length > 0 && <Muted>{`Not merged (different price or tax setting): ${similar.map((s) => s.name).join(', ')}.`}</Muted>}
        <Muted>The receipt total stays the same.</Muted>
        <Actions>
          <Button variant="outlined" color="inherit" onClick={() => close(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => close(true)}>Merge</Button>
        </Actions>
      </>
    ));
    if (!ok) return;
    const before = session.receipt!;
    update((x) => mergeDuplicates(x));
    toast(`Merged ${groups.length} item${groups.length > 1 ? 's' : ''}.`, { action: 'Undo', onAction: () => update(() => before), ms: 10000 });
  };

  const save = async () => {
    setSaving(true);
    try {
      await session.save(() => chooseRecordsToDelete(app, { reason: 'Your device has no room left for this receipt. Pick saved receipts to delete (download them first if you want to keep the data).' }));
      toast('Saved');
    } catch (e) {
      const { name, message } = e as Error;
      toast(name === 'QuotaCancelled' ? 'Not saved: no space was freed. Your draft is kept.' : `Could not save: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  const saveAsCopy = async () => {
    session.replaceReceipt(cloneAsCopy(session.receipt!));
    await session.flush();
    history.replaceState(null, '', `#/review/${session.receipt!.id}`);
    toast('Now editing a copy. Press Save to keep it.');
  };

  const currentCsv = () => ({ blob: csvBlob([session.receipt!]), name: csvFileName(session.receipt!) });
  const download = () => { const { blob, name } = currentCsv(); downloadBlob(blob, name); };
  const share = async () => {
    const { blob, name } = currentCsv();
    try { await shareBlob(blob, name); }
    catch (e) { if ((e as Error).name !== 'AbortError') toast('Sharing failed'); }
  };
  const freeSpace = async () => { if (await chooseRecordsToDelete(app)) await session.retry(); };

  const bad = session.status === 'quota' || session.status === 'error';
  const purchasers = new Set(settings.purchasers.map((p) => p.name));
  if (r.purchaser) purchasers.add(r.purchaser);

  return (
    <section data-testid="screen-review">
      <ScreenHeader title="Review receipt">
        {/* Takes the leftover width and wraps within itself: if the status changed the header's height,
            the page would jump under the user's finger just as a field is saved. */}
        <Typography component="span" role="status" data-testid="save-status" sx={{ flex: '1 1 0', minWidth: 0, textAlign: 'right', fontSize: '.8rem', lineHeight: 1.3, color: bad ? 'error.main' : 'text.secondary' }}>{STATUS_TEXT[session.status]}</Typography>
        {session.status === 'quota' && <Button variant="outlined" color="inherit" size="small" onClick={() => void freeSpace()}>Free up space</Button>}
      </ScreenHeader>

      <Box sx={{ display: 'grid', gap: 1.5, pb: '150px', [XWIDE]: { gridTemplateColumns: 'minmax(0, 1fr) 22rem', alignItems: 'start', pb: '110px' } }}>
        <Box sx={{ minWidth: 0 }}>
          <Header receipt={r} effectiveRate={c.effectiveRate} rateDerived={c.rateDerived} purchasers={[...purchasers]} update={update} />

          {flagged > 0 && <Alert severity="warning" role="note" sx={{ mt: 1 }}>{`${flagged} item${flagged > 1 ? 's' : ''} may need checking (highlighted).`}</Alert>}

          <Box role="table" aria-label="Items" sx={{ mt: 1.25 }}>
            <Box role="row" aria-hidden sx={{ display: 'none', [WIDE]: { display: 'grid', gridTemplateColumns: ITEM_COLUMNS, gap: 1, px: 1.25, py: 0.5, fontSize: '.8rem', color: 'text.secondary' } }}>
              {['Item', 'Qty', 'Price each', 'Total', 'Taxable?', 'Total + tax', ''].map((t, i) => <Box component="span" key={i} sx={{ textAlign: [1, 2, 3, 5].includes(i) ? 'right' : 'left' }}>{t}</Box>)}
            </Box>
            <Box ref={rows} sx={{ display: 'grid', gap: 1.25, [WIDE]: { gap: 0.75 } }}>
              {r.items.map((item, i) => (
                <ItemRow key={item[I.ID]} item={item} index={i} totalWithTax={c.rows[i].totalWithTax} update={update} names={() => session.receipt!.items.map((it) => it[I.NAME])} />
              ))}
            </Box>
          </Box>

          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', mt: 1.25 }}>
            <Button variant="outlined" color="inherit" onClick={addRow}>+ Add item</Button>
            <Button variant="outlined" color="inherit" onClick={() => void merge()}>Merge duplicates</Button>
          </Box>
        </Box>
        <PhotoPane imageUrl={session.imageUrl} saved={session.saved} keepImages={settings.keepImages} />
      </Box>

      <Paper
        component="footer"
        square
        elevation={0}
        sx={{
          position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 5, borderTop: 1, borderColor: 'divider', display: 'grid', gap: 1,
          p: '10px max(12px, env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
          [XWIDE]: { gridTemplateColumns: '1fr auto', alignItems: 'center' },
        }}
      >
        <Box sx={{ display: 'grid', gap: 0.25 }}>
          <Box data-testid="totals" sx={{ display: 'flex', gap: 1.75, flexWrap: 'wrap', fontVariantNumeric: 'tabular-nums' }}>
            <span>Items <strong>{fmtMoney(c.subtotal)}</strong></span>
            <span>Tax <strong>{fmtMoney(c.taxTotal)}</strong></span>
            <span>Total <strong>{fmtMoney(c.total)}</strong></span>
          </Box>
          <Reconciliation receipt={r} />
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', '& > button': { flex: '1 1 auto' }, [XWIDE]: { '& > button': { flex: '0 0 auto' } } }}>
          <Button variant="contained" disabled={saving} onClick={() => void save()}>{session.saved ? 'Save changes' : 'Save'}</Button>
          {session.saved && <Button variant="outlined" color="inherit" onClick={() => void saveAsCopy()}>Save as copy</Button>}
          <Button variant="outlined" color="inherit" onClick={download}>Download CSV</Button>
          {canShare && <Button variant="outlined" color="inherit" onClick={() => void share()}>Share…</Button>}
        </Box>
      </Paper>
    </section>
  );
}

/** FR-11: items against the printed total. */
function Reconciliation({ receipt }: { receipt: Receipt }) {
  const chk = totalCheck(receipt);
  const text = chk.ok ? '✓ Items add up to the total on the receipt'
    : chk.checked ? `⚠ Items add up to ${fmtMoney(chk.items)}; receipt says ${fmtMoney(chk.printed)} (${chk.diff < 0 ? 'short' : 'over'} by ${fmtMoney(Math.abs(chk.diff))})`
      : 'Total check not done: enter the total printed on the receipt.';
  return (
    <Box role="status" data-testid="recon" sx={{ fontSize: '.9rem', color: chk.ok ? 'success.main' : chk.checked ? 'error.main' : 'text.secondary', fontWeight: !chk.ok && chk.checked ? 600 : 400 }}>{text}</Box>
  );
}

interface HeaderProps {
  receipt: Receipt;
  effectiveRate: number;
  rateDerived: boolean;
  purchasers: string[];
  update: (fn: (r: Receipt) => Receipt) => void;
}

/** The receipt-level fields (FR-8). */
function Header({ receipt, effectiveRate, rateDerived, purchasers, update }: HeaderProps) {
  const app = useApp();
  const acknowledge = (bit: number) => update((r) => acknowledgeHeaderFlag(r, bit));
  return (
    <Paper variant="outlined" sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25, p: 1.25, pt: 2, alignItems: 'start', [WIDE]: { gridTemplateColumns: '11rem 1fr 11rem 8rem' }, ...markSx }}>
      <TextField
        type="date"
        label="Date"
        value={receipt.date}
        onChange={(e) => update((r) => setHeader(r, 'date', e.target.value))}
        onFocus={() => acknowledge(RFLAG.DATE)}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: mark(receipt.flags & RFLAG.DATE) }}
      />
      <StoreField value={receipt.store} flagged={receipt.flags & RFLAG.STORE} onCommit={(store) => update((r) => setHeader(r, 'store', store))} onFocus={() => acknowledge(RFLAG.STORE)} />
      <TextField
        select
        label="Purchaser"
        value={receipt.purchaser}
        onChange={(e) => update((r) => setHeader(r, 'purchaser', e.target.value))}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="">(none)</option>
        {purchasers.map((name) => <option key={name} value={name}>{name}</option>)}
      </TextField>
      <CommitField
        label="Tax rate %"
        value={formatRate(effectiveRate)}
        onCommit={(text) => {
          const v = parseRate(text);
          if (v === null || v < 0) return false;
          app.setSettings({ lastTaxRate: v });
          update((r) => setTaxRate(r, v));
          return true;
        }}
        helperText={rateDerived ? 'Worked out from the tax printed on the receipt. Edit to override.' : undefined}
        slotProps={{ htmlInput: { inputMode: 'decimal' } }}
      />
      <CommitField
        label="Total on receipt"
        placeholder="from the receipt"
        value={receipt.printed.total === null ? '' : formatCents(receipt.printed.total)}
        onCommit={(text) => {
          const t = text.trim();
          const v = t === '' ? null : parseCents(t);
          if (t !== '' && v === null) return false;
          update((r) => setPrintedTotal(r, v));
          return true;
        }}
        onFocus={() => acknowledge(RFLAG.TOTAL)}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: 'decimal', ...mark(receipt.flags & RFLAG.TOTAL) } }}
      />
    </Paper>
  );
}

/** Free text, with the store names from saved receipts offered as you type. */
function StoreField({ value, flagged, onCommit, onFocus }: { value: string; flagged: number; onCommit: (store: string) => void; onFocus: () => void }) {
  const app = useApp();
  const [known, setKnown] = useState<string[]>([]);
  const { text, setDraft, commit } = useCommit(value, (store) => onCommit(store.trim()));
  useEffect(() => {
    app.repo.listReceipts().then((all) => setKnown(knownStoreNames(all.map((r) => r.store)))).catch(() => {});
  }, [app]);
  return (
    <Autocomplete
      freeSolo
      disableClearable
      options={known}
      inputValue={text}
      onInputChange={(_, next, reason) => { if (reason === 'input') setDraft(next); }}
      onChange={(_, picked) => commit(picked)}
      onBlur={() => commit()}
      onFocus={onFocus}
      renderInput={(params) => (
        <TextField {...params} label="Store" slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, ...mark(flagged) } }} />
      )}
    />
  );
}

function PhotoPane({ imageUrl, saved, keepImages }: { imageUrl: string | null; saved: boolean; keepImages: boolean }) {
  // Open by default so the photo is visible after a refresh; remember if the user closes it.
  const [open, setOpen] = useState(() => sessionStorage.getItem('photoPane') !== 'closed');
  if (!imageUrl && !saved) return null;
  return (
    <Paper
      component="details"
      variant="outlined"
      open={open}
      onToggle={(e: { currentTarget: EventTarget }) => {
        const next = (e.currentTarget as HTMLDetailsElement).open;
        sessionStorage.setItem('photoPane', next ? 'open' : 'closed');
        setOpen(next);
      }}
      sx={{ px: 1.5, py: 1, [XWIDE]: { position: 'sticky', top: 8 } }}
    >
      <Box component="summary" sx={{ cursor: 'pointer', minHeight: 44, lineHeight: '44px', fontWeight: 600 }}>Receipt photo</Box>
      {imageUrl
        ? <Box component="img" src={imageUrl} alt="Photo of the receipt" sx={{ width: '100%', height: 'auto', borderRadius: 1 }} />
        : <Muted>{keepImages ? 'No photo for this receipt.' : 'Photos are not kept by default. You can turn this on in Settings.'}</Muted>}
    </Paper>
  );
}
