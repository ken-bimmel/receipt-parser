// "Pick records to delete" dialog (FR-16). Used when storage is full and from Settings.
import { useState } from 'react';
import { Box, Button, Checkbox, Typography } from '@mui/material';
import { modal } from './feedback.ts';
import { Actions, Muted } from './components.tsx';
import { fmtBytes, fmtDate, fmtMoney } from './format.ts';
import type { App } from './app.ts';
import type { ReceiptSummary } from '../storage/repo.ts';

interface PickerProps {
  records: ReceiptSummary[];
  reason: string;
  onDelete: (ids: string[]) => Promise<void>;
  onCancel: () => void;
}

function Picker({ records, reason, onDelete, onCancel }: PickerProps) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const size = records.filter((r) => checked.has(r.id)).reduce((a, r) => a + r.size, 0);
  const toggle = (id: string, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(id); else next.delete(id);
    setChecked(next);
  };
  return (
    <>
      <p>{reason}</p>
      {records.length ? (
        <Box sx={{ maxHeight: '50vh', overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
          {records.map((r) => (
            <Box component="label" key={r.id} data-testid="pick-record" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, p: 1, borderBottom: 1, borderColor: 'divider' }}>
              <Checkbox checked={checked.has(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} />
              <Box component="span" sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <strong>{r.store || 'Unknown store'}</strong>
                <Typography component="span" sx={{ color: 'text.secondary' }}>{`${fmtDate(r.date)} · ${r.itemCount} items · ${fmtMoney(r.total)}`}</Typography>
              </Box>
              <Typography component="span" sx={{ color: 'text.secondary' }}>{fmtBytes(r.size)}</Typography>
            </Box>
          ))}
        </Box>
      ) : <Muted>There are no saved receipts to delete.</Muted>}
      <Actions>
        <Typography component="span" sx={{ flex: 1, color: 'text.secondary' }}>{checked.size ? `Frees about ${fmtBytes(size)}` : ''}</Typography>
        <Button variant="outlined" color="inherit" onClick={onCancel}>Cancel</Button>
        <Button variant="contained" color="error" disabled={!checked.size || busy} onClick={() => { setBusy(true); void onDelete([...checked]); }}>
          {checked.size ? `Delete ${checked.size} record${checked.size > 1 ? 's' : ''}` : 'Delete selected'}
        </Button>
      </Actions>
    </>
  );
}

const DEFAULT_REASON = 'Choose saved receipts to delete. This cannot be undone, so download a CSV first if you want to keep the data.';

/** Resolves true if records were deleted, false if the user cancelled. */
export async function chooseRecordsToDelete(app: App, { reason = DEFAULT_REASON } = {}): Promise<boolean> {
  const records = (await app.repo.listReceipts()).sort((a, b) => a.updated - b.updated);
  const result = await modal<boolean>('Free up storage', (close) => (
    <Picker
      records={records}
      reason={reason}
      onCancel={() => close(false)}
      onDelete={async (ids) => { await app.repo.deleteReceipts(ids); close(true); }}
    />
  ));
  return result === true;
}
