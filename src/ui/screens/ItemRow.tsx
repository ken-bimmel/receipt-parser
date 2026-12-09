// One item: a stacked card on phones, a table row on wide screens (MR-3).
import { useState, type ReactNode } from 'react';
import { Box, Checkbox, IconButton, Menu, MenuItem, Paper, Typography } from '@mui/material';
import { CommitField, mark, markSx } from '../components.tsx';
import { TAP, WIDE } from '../theme.ts';
import { I, CELL, ROW_PARSE_FAIL, acknowledgeItemFlag, removeItem, setItemField } from '../../model/receipt.ts';
import { formatCents, formatMills, formatQty, parseCents, parseMills, parseQty } from '../../model/money.ts';
import type { Item, Receipt } from '../../model/types.ts';

export const ITEM_COLUMNS = 'minmax(10rem, 1fr) 6rem 7rem 7rem 3.5rem 7rem 44px';

const NUMBERS = [
  { field: 'qty', bit: CELL.QTY, index: I.QTY, label: 'Qty', parse: parseQty, format: formatQty },
  { field: 'unit', bit: CELL.UNIT, index: I.UNIT, label: 'Price each', parse: parseMills, format: formatMills },
  { field: 'total', bit: CELL.TOTAL, index: I.TOTAL, label: 'Total', parse: parseCents, format: formatCents },
] as const;

/** A small caption above the control on phones; visually hidden where the table has a header. */
function Cell({ label, children, sx }: { label: string; children: ReactNode; sx?: object }) {
  return (
    <Box sx={{ display: 'grid', gap: 0.25, minWidth: 0, alignContent: 'start', ...sx }}>
      <Typography component="span" aria-hidden sx={{ fontSize: '.75rem', color: 'text.secondary', [WIDE]: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' } }}>{label}</Typography>
      {children}
    </Box>
  );
}

interface ItemRowProps {
  item: Item;
  index: number;
  totalWithTax: number;
  update: (fn: (r: Receipt) => Receipt) => void;
  /** The item names on the receipt, for the picker. */
  names: () => string[];
}

export function ItemRow({ item, index, totalWithTax, update, names }: ItemRowProps) {
  const n = index + 1;
  const flags = item[I.FLAGS];
  const edited = item[I.EDITED];
  const acknowledge = (bit: number) => update((r) => acknowledgeItemFlag(r, index, bit));

  return (
    <Paper
      variant="outlined"
      role="row"
      data-testid="item-row"
      sx={{
        display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, p: 1.25, position: 'relative',
        ...(flags & ROW_PARSE_FAIL && { borderColor: 'var(--flag-line)' }),
        [WIDE]: { gridTemplateColumns: ITEM_COLUMNS, alignItems: 'center', py: 0.75 },
        ...markSx,
      }}
    >
      <Cell label="Item" sx={{ gridColumn: '1 / -1', pr: '52px', [WIDE]: { gridColumn: 'auto', pr: 0 } }}>
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          <CommitField
            autoComplete="off"
            value={item[I.NAME]}
            onCommit={(text) => update((r) => setItemField(r, index, 'name', text.trim()))}
            onFocus={() => acknowledge(CELL.NAME)}
            slotProps={{ htmlInput: { 'aria-label': `Item name for item ${n}`, ...mark(flags & CELL.NAME, edited & CELL.NAME) } }}
          />
          <NamePicker number={n} own={item[I.NAME]} names={names} onPick={(name) => update((r) => setItemField(r, index, 'name', name))} />
        </Box>
      </Cell>
      {NUMBERS.map(({ field, bit, index: at, label, parse, format }) => (
        <Cell key={field} label={label}>
          <CommitField
            value={format(item[at])}
            onCommit={(text) => {
              const v = parse(text);
              if (v === null) return false;
              update((r) => setItemField(r, index, field, v));
              return true;
            }}
            onFocus={() => acknowledge(bit)}
            slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': `${label} for item ${n}`, style: { textAlign: 'right' }, ...mark(flags & bit, edited & bit) } }}
          />
        </Cell>
      ))}
      <Cell label="Taxable" sx={{ justifyItems: 'start', [WIDE]: { justifyItems: 'center' } }}>
        <Checkbox checked={item[I.TAXABLE] === 1} onChange={(e) => update((r) => setItemField(r, index, 'taxable', e.target.checked))} slotProps={{ input: { 'aria-label': `Taxable, item ${n}` } }} />
      </Cell>
      <Cell label="Total + tax" sx={{ [WIDE]: { justifyItems: 'end' } }}>
        <Box component="output" data-testid="with-tax" sx={{ display: 'flex', alignItems: 'center', minHeight: TAP, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatCents(totalWithTax)}</Box>
      </Cell>
      <Box sx={{ position: 'absolute', top: 6, right: 6, [WIDE]: { position: 'static' } }}>
        <IconButton aria-label={`Delete item ${n}`} onClick={() => update((r) => removeItem(r, index))}>✕</IconButton>
      </Box>
    </Paper>
  );
}

/** FR-12d: the field edits by hand; this button offers the other names on the receipt. */
function NamePicker({ number, own, names, onPick }: { number: number; own: string; names: () => string[]; onPick: (name: string) => void }) {
  const [open, setOpen] = useState<{ anchor: HTMLElement; options: string[] } | null>(null);
  const others = () => [...new Set(names().map((s) => s.trim()).filter(Boolean))].filter((s) => s !== own.trim());
  return (
    <>
      <IconButton
        aria-haspopup="menu"
        aria-expanded={!!open}
        aria-label={`Choose from this receipt's items, for item ${number}`}
        title="Choose from this receipt's items"
        onClick={(e) => setOpen({ anchor: e.currentTarget, options: others() })}
        sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}
      >▾</IconButton>
      {open && (
        <Menu open anchorEl={open.anchor} onClose={() => setOpen(null)} slotProps={{ list: { 'aria-label': 'Other items on this receipt' } }}>
          {open.options.map((name) => <MenuItem key={name} data-testid="name-option" onClick={() => { setOpen(null); onPick(name); }}>{name}</MenuItem>)}
          {!open.options.length && <MenuItem disabled>No other items yet</MenuItem>}
        </Menu>
      )}
    </>
  );
}
