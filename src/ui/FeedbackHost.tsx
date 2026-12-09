import { useEffect, useSyncExternalStore } from 'react';
import { Button, Dialog, DialogContent, DialogTitle, Snackbar } from '@mui/material';
import { feedbackStore, hideToast, modal } from './feedback.ts';
import { Actions } from './components.tsx';

/** Draws whatever toast and dialogs are currently open. */
export function Feedback() {
  const { toast, modals } = useSyncExternalStore(feedbackStore.subscribe, feedbackStore.get);
  // Our own timer: Snackbar's autoHideDuration pauses while hovered, and a toast
  // that appears under the pointer would then stay, covering the buttons below it.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(hideToast, toast.ms);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <>
      {modals.map((m) => (
        <Dialog key={m.id} open onClose={m.dismiss} fullWidth maxWidth="sm" aria-labelledby={`modal-title-${m.id}`}>
          <DialogTitle id={`modal-title-${m.id}`}>{m.title}</DialogTitle>
          <DialogContent>{m.body}</DialogContent>
        </Dialog>
      ))}
      {toast && (
        <Snackbar
          key={toast.id}
          open
          onClose={(_, reason) => { if (reason !== 'clickaway') hideToast(); }}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
          message={toast.message}
          action={toast.action && (
            <Button color="inherit" onClick={() => { toast.onAction?.(); hideToast(); }}>{toast.action}</Button>
          )}
        />
      )}
    </>
  );
}

export function confirmDialog(title: string, message: string, confirmLabel = 'OK', danger = false): Promise<boolean> {
  return modal<boolean>(title, (close) => (
    <>
      <p>{message}</p>
      <Actions>
        <Button variant="outlined" color="inherit" onClick={() => close(false)}>Cancel</Button>
        <Button variant="contained" color={danger ? 'error' : 'primary'} onClick={() => close(true)}>{confirmLabel}</Button>
      </Actions>
    </>
  )).then(Boolean);
}
