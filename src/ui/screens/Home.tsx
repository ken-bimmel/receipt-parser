import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Alert, Box, Button, List, ListItem, Paper, Typography } from '@mui/material';
import { useApp, useLoad } from '../hooks.ts';
import { Muted } from '../components.tsx';
import { chooseRecordsToDelete } from '../storage-dialog.tsx';
import { fmtDate, fmtMoney } from '../format.ts';
import { WIDE } from '../theme.ts';
import { createReceipt } from '../../model/receipt.ts';
import { defaultPurchaserName } from '../../model/settings.ts';
import { estimateUsage, WARN_RATIO } from '../../storage/quota.ts';

const BIG = { minHeight: 64, fontSize: '1.15rem' };

export function Home() {
  const app = useApp();
  const camera = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [fullPercent, setFullPercent] = useState<number | null>(null);
  const data = useLoad(async () => ({ drafts: await app.repo.listDrafts(), savedCount: (await app.repo.listReceipts()).length }));

  useEffect(() => {
    void estimateUsage().then((u) => { if (u && u.ratio >= WARN_RATIO) setFullPercent(Math.round(u.ratio * 100)); });
  }, []);

  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    app.pending = { file };
    app.nav('#/capture');
  };
  const startManual = () => {
    const s = app.settings;
    const receipt = createReceipt({ purchaser: defaultPurchaserName(s), taxRate: s.lastTaxRate });
    app.session.open(receipt, { dirty: true });
    app.nav(`#/review/${receipt.id}`);
  };

  if (!data) return null;
  return (
    <section data-testid="screen-home">
      <Box sx={{ mt: 1, mb: 2 }}>
        <Typography variant="h1">Receipt to CSV</Typography>
        <Muted>Photograph a receipt, check the items, and download a CSV. Everything stays on this device.</Muted>
      </Box>
      <Box sx={{ display: 'grid', gap: 1.25, maxWidth: '28rem', [WIDE]: { gridTemplateColumns: 'repeat(3, 1fr)', maxWidth: '48rem' } }}>
        <Button variant="contained" sx={BIG} onClick={() => camera.current?.click()}>Take photo</Button>
        <Button variant="outlined" color="inherit" sx={BIG} onClick={() => upload.current?.click()}>Upload image</Button>
        <Button variant="outlined" color="inherit" sx={BIG} onClick={startManual}>Enter manually</Button>
        <input ref={camera} type="file" accept="image/*" capture="environment" data-testid="camera-input" hidden onChange={picked} />
        <input ref={upload} type="file" accept="image/*" data-testid="upload-input" hidden onChange={picked} />
      </Box>

      {fullPercent !== null && (
        <Alert severity="warning" sx={{ mt: 1 }} action={<Button color="inherit" onClick={async () => { if (await chooseRecordsToDelete(app)) app.nav('#/'); }}>Free up space</Button>}>
          {`Storage is ${fullPercent}% full.`}
        </Alert>
      )}

      {data.drafts.length > 0 && (
        <>
          <Typography variant="h2">Unsaved drafts</Typography>
          <Paper variant="outlined">
            <List disablePadding>
              {data.drafts.map((d, i) => (
                <ListItem key={d.id} divider={i < data.drafts.length - 1} sx={{ gap: 1.25 }}>
                  <Box component="a" href={`#/review/${d.id}`} sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, color: 'inherit', textDecoration: 'none' }}>
                    <strong>{d.store || 'Untitled receipt'}</strong>
                    <Typography component="span" sx={{ color: 'text.secondary' }}>{`${fmtDate(d.date)} · ${d.itemCount} items · ${fmtMoney(d.total)}`}</Typography>
                  </Box>
                  <Button variant="outlined" color="inherit" size="small" aria-label={`Discard draft ${d.store}`} onClick={async () => { await app.repo.deleteDraft(d.id); app.rerender(); }}>Discard</Button>
                </ListItem>
              ))}
            </List>
          </Paper>
        </>
      )}

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2.5 }}>
        <Button variant="outlined" color="inherit" href="#/saved">{`Saved receipts (${data.savedCount})`}</Button>
        <Button variant="outlined" color="inherit" href="#/settings">Settings</Button>
      </Box>
    </section>
  );
}
