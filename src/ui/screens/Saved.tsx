// Saved receipts: search, sort, open, download (single, combined, ZIP), delete (FR-17 to FR-20).
import { useState } from 'react';
import { Box, Button, Checkbox, Chip, FormControlLabel, List, ListItem, Paper, TextField, Typography } from '@mui/material';
import { useApp, useLoad } from '../hooks.ts';
import { ScreenHeader } from '../components.tsx';
import { confirmDialog } from '../FeedbackHost.tsx';
import { toast } from '../feedback.ts';
import { fmtBytes, fmtDate, fmtMoney } from '../format.ts';
import { WIDE } from '../theme.ts';
import { csvBlob, zipBlob, downloadBlob, combinedName, zipName } from '../../csv/export.ts';
import { csvFileName } from '../../csv/csv.ts';
import type { ReceiptSummary } from '../../storage/repo.ts';

type Sort = 'newest' | 'oldest' | 'store' | 'recent';

const SORTS: Record<Sort, [label: string, compare: (a: ReceiptSummary, b: ReceiptSummary) => number]> = {
  newest: ['Purchase date, newest', (a, b) => (b.date || '').localeCompare(a.date || '') || b.updated - a.updated],
  oldest: ['Purchase date, oldest', (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.updated - b.updated],
  store: ['Store A to Z', (a, b) => a.store.localeCompare(b.store)],
  recent: ['Recently edited', (a, b) => b.updated - a.updated],
};

const mismatched = (r: ReceiptSummary) => r.totalDiff != null && r.totalDiff !== 0;

export function Saved() {
  const app = useApp();
  const loaded = useLoad(() => app.repo.listReceipts());
  return loaded ? <SavedList initial={loaded} /> : null;
}

function SavedList({ initial }: { initial: ReceiptSummary[] }) {
  const app = useApp();
  const [all, setAll] = useState(initial);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const [onlyMismatch, setOnlyMismatch] = useState(false);

  const q = query.trim().toLowerCase();
  const rows = all
    .filter((r) => !onlyMismatch || mismatched(r))
    .filter((r) => !q || `${r.store} ${r.purchaser} ${r.date}`.toLowerCase().includes(q))
    .sort(SORTS[sort][1]);

  const select = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    setSelected(next);
  };

  const download = async (kind: 'csv' | 'zip' | 'all') => {
    const receipts = await app.repo.getReceipts(kind === 'all' ? all.map((r) => r.id) : [...selected]);
    if (!receipts.length) return;
    if (kind === 'zip') downloadBlob(zipBlob(receipts), zipName());
    else if (receipts.length === 1) downloadBlob(csvBlob(receipts), csvFileName(receipts[0]));
    else downloadBlob(csvBlob(receipts), combinedName());
  };

  const deleteSelected = async () => {
    const n = selected.size;
    if (!(await confirmDialog('Delete receipts?', `Delete ${n} saved receipt${n > 1 ? 's' : ''}? This cannot be undone.`, 'Delete', true))) return;
    await app.repo.deleteReceipts([...selected]);
    setAll(all.filter((r) => !selected.has(r.id)));
    setSelected(new Set());
    toast('Deleted');
  };

  const n = selected.size;
  const emptyText = !all.length ? 'No saved receipts yet.'
    : onlyMismatch && !query ? 'Every saved receipt matches its printed total (or has none).'
      : 'No receipts match your search.';

  return (
    <section data-testid="screen-saved">
      <ScreenHeader title="Saved receipts" />
      <Box sx={{ display: 'grid', gap: 1, mb: 1, [WIDE]: { gridTemplateColumns: '1fr 16rem' } }}>
        <TextField type="search" placeholder="Search store, person or date" value={query} onChange={(e) => setQuery(e.target.value)} slotProps={{ htmlInput: { 'aria-label': 'Search receipts' } }} />
        <TextField select value={sort} onChange={(e) => setSort(e.target.value as Sort)} slotProps={{ select: { native: true }, htmlInput: { 'aria-label': 'Sort' } }}>
          {Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </TextField>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}>
        <FormControlLabel
          label="Select all"
          control={<Checkbox checked={rows.length > 0 && rows.every((r) => selected.has(r.id))} onChange={(e) => select(rows.map((r) => r.id), e.target.checked)} slotProps={{ input: { 'aria-label': 'Select all shown' } }} />}
        />
        <FormControlLabel label="Only totals that don't match" control={<Checkbox checked={onlyMismatch} onChange={(e) => setOnlyMismatch(e.target.checked)} />} />
        <Typography component="span" sx={{ color: 'text.secondary' }}>{n ? `${n} selected` : `${rows.length} receipt${rows.length === 1 ? '' : 's'}`}</Typography>
      </Box>
      <Paper variant="outlined">
        <List data-testid="saved-list" disablePadding>
          {rows.map((r, i) => (
            <ListItem key={r.id} divider={i < rows.length - 1} sx={{ gap: 0.5, px: 0.5, [WIDE]: { gap: 1.25, px: 1 } }}>
              <Checkbox checked={selected.has(r.id)} onChange={(e) => select([r.id], e.target.checked)} slotProps={{ input: { 'aria-label': `Select ${r.store || 'receipt'} ${r.date}` } }} />
              <Box component="a" data-testid="saved-link" href={`#/review/${r.id}`} sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, color: 'inherit', textDecoration: 'none' }}>
                <Box component="strong" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.store || 'Unknown store'}</Box>
                <Typography component="span" sx={{ color: 'text.secondary' }}>{`${fmtDate(r.date)}${r.purchaser ? ` · ${r.purchaser}` : ''} · ${r.itemCount} items`}</Typography>
              </Box>
              {mismatched(r) && <Chip color="error" size="small" title="Items do not add up to the total printed on the receipt" label={`⚠ ${r.totalDiff! < 0 ? '−' : '+'}${fmtMoney(Math.abs(r.totalDiff!))}`} />}
              <Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', minWidth: '5.5em', textAlign: 'right' }}>{fmtMoney(r.total)}</Box>
              <Typography component="span" sx={{ color: 'text.secondary', fontSize: '.85rem', minWidth: '4.5em', textAlign: 'right' }}>{fmtBytes(r.size)}</Typography>
            </ListItem>
          ))}
          {!rows.length && <ListItem sx={{ justifyContent: 'center', py: 3, color: 'text.secondary' }}>{emptyText}</ListItem>}
        </List>
      </Paper>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5 }}>
        <Button variant="outlined" color="inherit" disabled={!n} onClick={() => void download('csv')}>Download CSV (one file)</Button>
        <Button variant="outlined" color="inherit" disabled={!n} onClick={() => void download('zip')}>Download ZIP (file per receipt)</Button>
        <Button variant="outlined" color="inherit" disabled={!all.length} onClick={() => void download('all')}>Download all</Button>
        <Button variant="contained" color="error" disabled={!n} onClick={() => void deleteSelected()}>Delete</Button>
      </Box>
    </section>
  );
}
