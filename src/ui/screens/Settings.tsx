// Settings: purchasers, image storage, default tax rate, storage usage, offline engine.
import { useEffect, useState } from 'react';
import { Box, Button, Checkbox, Chip, FormControlLabel, LinearProgress, List, ListItem, Paper, Radio, TextField, Typography } from '@mui/material';
import { useApp, useSettings } from '../hooks.ts';
import { CommitField, Muted, ScreenHeader } from '../components.tsx';
import { confirmDialog } from '../FeedbackHost.tsx';
import { chooseRecordsToDelete } from '../storage-dialog.tsx';
import { fmtBytes } from '../format.ts';
import { addPurchaser, renamePurchaser, removePurchaser, setDefaultPurchaser } from '../../model/settings.ts';
import { formatRate, parseRate } from '../../model/money.ts';
import { estimateUsage, requestPersistence, WARN_RATIO, type Usage } from '../../storage/quota.ts';
import { getEngine } from '../../ocr/engine.ts';
import type { Purchaser, Settings as SettingsData } from '../../model/types.ts';

export function Settings() {
  const app = useApp();
  const settings = useSettings();
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');

  /** Apply a settings edit; shows its message and returns false if it is refused. */
  const apply = (fn: (s: SettingsData) => SettingsData) => {
    try {
      setError('');
      app.setSettings(fn(app.settings));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const add = () => {
    if (!newName.trim()) return;
    apply((s) => addPurchaser(s, newName));
    setNewName('');
  };
  const remove = async (p: Purchaser) => {
    if (await confirmDialog('Remove purchaser?', `Remove ${p.name}? Saved receipts keep their purchaser name.`, 'Remove', true)) apply((s) => removePurchaser(s, p.id));
  };

  return (
    <section data-testid="screen-settings">
      <ScreenHeader title="Settings" />

      <Typography variant="h2">Purchasers</Typography>
      <Muted>Choose who a receipt belongs to. The default is filled in for new receipts.</Muted>
      <Paper variant="outlined">
        <List aria-label="Purchasers" disablePadding>
          {settings.purchasers.map((p, i) => (
            <ListItem key={p.id} divider={i < settings.purchasers.length - 1} sx={{ gap: 1.25 }}>
              <Radio
                name="default-purchaser"
                checked={p.id === settings.defaultPurchaserId}
                onChange={() => apply((s) => setDefaultPurchaser(s, p.id))}
                slotProps={{ input: { 'aria-label': `Make ${p.name} the default` } }}
              />
              <CommitField value={p.name} onCommit={(name) => apply((s) => renamePurchaser(s, p.id, name))} slotProps={{ htmlInput: { 'aria-label': `Name of purchaser ${p.name}` } }} />
              {p.id === settings.defaultPurchaserId && <Chip color="primary" size="small" label="Default" />}
              <Button variant="outlined" color="inherit" size="small" aria-label={`Remove ${p.name}`} onClick={() => void remove(p)}>Remove</Button>
            </ListItem>
          ))}
          {!settings.purchasers.length && <ListItem sx={{ color: 'text.secondary' }}>No purchasers yet. The first one you add becomes the default.</ListItem>}
        </List>
      </Paper>
      <Box sx={{ display: 'flex', gap: 1, my: 1 }}>
        <TextField
          placeholder="Add a purchaser"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
          slotProps={{ htmlInput: { 'aria-label': 'New purchaser name', enterKeyHint: 'done' } }}
        />
        <Button variant="outlined" color="inherit" onClick={add}>Add</Button>
      </Box>
      <Typography role="alert" sx={{ color: 'error.main' }}>{error}</Typography>

      <Typography variant="h2">Tax</Typography>
      <DefaultRate />
      <Muted>New receipts start with the last rate you used. It can be changed on each receipt.</Muted>

      <Typography variant="h2">Photos</Typography>
      <FormControlLabel
        control={<Checkbox checked={settings.keepImages} onChange={(e) => app.setSettings({ keepImages: e.target.checked })} />}
        label="Keep a small copy of each receipt photo when saving"
      />
      <Muted>Off by default. Photos use more space than the item data, about 100 to 200 KB each.</Muted>

      <Typography variant="h2">Storage</Typography>
      <StorageUsage />

      <Typography variant="h2">Offline</Typography>
      <Muted>The first time you read a receipt, the app downloads its text reader (about 15 MB) once. After that it works without a connection.</Muted>
      <OfflineDownload />

      <Typography variant="h2">Privacy</Typography>
      <Muted>Photos are read on this device. Nothing is uploaded, and the app contacts no servers after it loads.</Muted>
    </section>
  );
}

function DefaultRate() {
  const app = useApp();
  const { lastTaxRate } = useSettings();
  return (
    <CommitField
      label="Default tax rate (%)"
      value={formatRate(lastTaxRate)}
      onCommit={(text) => {
        const v = parseRate(text);
        if (v === null || v < 0) return false;
        app.setSettings({ lastTaxRate: v });
        return true;
      }}
      sx={{ maxWidth: '14rem', mt: 1 }}
      slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': 'Default tax rate percent' } }}
    />
  );
}

function StorageUsage() {
  const app = useApp();
  const [usage, setUsage] = useState<Usage | null | undefined>(undefined);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    void (async () => {
      const u = await estimateUsage();
      setUsage(u);
      if (u) setPersisted(await requestPersistence());
    })();
  }, [revision]);

  return (
    <>
      {usage === undefined && <p>Checking storage…</p>}
      {usage === null && <p>Storage information is not available in this browser.</p>}
      {usage && (
        <>
          <LinearProgress variant="determinate" aria-label="Storage used" color={usage.ratio >= WARN_RATIO ? 'warning' : 'primary'} value={Math.min(100, usage.ratio * 100)} />
          <p>{`${fmtBytes(usage.usage)} used of about ${fmtBytes(usage.quota)} (${Math.round(usage.ratio * 100)}%)`}</p>
        </>
      )}
      {persisted !== null && (
        <Muted>
          {persisted
            ? 'This browser has agreed to keep your data. It will not be cleared automatically.'
            : 'This browser has not promised to keep your data. Safari in particular can clear it after a few weeks of not using the app, so download CSVs of anything important.'}
        </Muted>
      )}
      <Button variant="outlined" color="inherit" onClick={async () => { if (await chooseRecordsToDelete(app)) setRevision((n) => n + 1); }}>Delete saved receipts…</Button>
    </>
  );
}

function OfflineDownload() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const download = async () => {
    setBusy(true);
    setStatus('Downloading…');
    try {
      await import('../../ocr/tesseract-engine.ts');
      await (await getEngine('tesseract')).warmup!();
      setStatus('Ready. Receipts can now be read offline.');
    } catch (e) {
      setStatus(`Failed: ${(e as Error).message}`);
    }
    setBusy(false);
  };
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
      <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void download()}>Download text reader for offline use</Button>
      <Typography component="span" sx={{ color: 'text.secondary' }}>{status}</Typography>
    </Box>
  );
}
