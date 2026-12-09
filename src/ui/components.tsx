import { useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Box, Button, TextField, Typography, type TextFieldProps } from '@mui/material';

export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 1, flexWrap: 'wrap' }}>
      <Button variant="outlined" color="inherit" size="small" href="#/">← Home</Button>
      <Typography variant="h1">{title}</Typography>
      {children}
    </Box>
  );
}

export function Actions({ children }: { children: ReactNode }) {
  return <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', mt: 1.5 }}>{children}</Box>;
}

export function Muted({ children, id }: { children: ReactNode; id?: string }) {
  return <Typography id={id} component="p" sx={{ color: 'text.secondary', my: 1 }}>{children}</Typography>;
}

/** Cell highlighting: data-flagged = please check, data-edited = changed by hand. */
export const markSx = {
  '& .MuiOutlinedInput-root:has([data-edited])': { boxShadow: 'inset 3px 0 0 var(--mui-palette-primary-main)' },
  '& .MuiOutlinedInput-root:has([data-flagged])': { backgroundColor: 'var(--flag)' },
  '& .MuiOutlinedInput-root:has([data-flagged]) fieldset': { borderColor: 'var(--flag-line)' },
} as const;

export const mark = (flagged: unknown, edited?: unknown) => ({
  'data-flagged': flagged ? '' : undefined,
  'data-edited': edited ? '' : undefined,
});

/**
 * Text that is saved when the user leaves the field or presses Enter, not on
 * every keystroke. `onCommit` returns false to reject the text, which then
 * stays in the field, marked invalid.
 */
export function useCommit(value: string, onCommit: (text: string) => boolean | void) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [shown, setShown] = useState(value);
  if (shown !== value) { // the stored value changed: it replaces whatever was typed
    setShown(value);
    setDraft(null);
    setInvalid(false);
  }
  const commit = (text = draft) => {
    if (text === null) return;
    if (text !== value && onCommit(text) === false) { setDraft(text); setInvalid(true); return; }
    setDraft(null);
    setInvalid(false);
  };
  return { text: draft ?? value, setDraft, commit, invalid };
}

type CommitFieldProps = Omit<TextFieldProps, 'value' | 'onChange' | 'onBlur' | 'error'> & {
  value: string;
  onCommit: (text: string) => boolean | void;
  onBlur?: (e: FocusEvent) => void;
};

export function CommitField({ value, onCommit, onBlur, onKeyDown, ...props }: CommitFieldProps) {
  const { text, setDraft, commit, invalid } = useCommit(value, onCommit);
  return (
    <TextField
      {...props}
      value={text}
      error={invalid}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => { commit(); onBlur?.(e); }}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => { if (e.key === 'Enter') commit(); onKeyDown?.(e); }}
    />
  );
}
