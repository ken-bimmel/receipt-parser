// Toasts and modal dialogs, callable from anywhere. FeedbackHost.tsx draws them.
import type { ReactNode } from 'react';

export interface Toast {
  id: number;
  message: string;
  action?: string;
  onAction?: () => void;
  ms: number;
}

export interface Modal {
  id: number;
  title: string;
  body: ReactNode;
  dismiss: () => void; // Esc or a backdrop click
}

export interface FeedbackState {
  toast: Toast | null;
  modals: Modal[];
}

let state: FeedbackState = { toast: null, modals: [] };
let nextId = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<FeedbackState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export const feedbackStore = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  get: () => state,
};

export function toast(message: string, { action, onAction, ms = 4000 }: { action?: string; onAction?: () => void; ms?: number } = {}): void {
  set({ toast: { id: ++nextId, message, action, onAction, ms } });
}

export function hideToast(): void {
  set({ toast: null });
}

/**
 * Show a modal. `build(close)` returns the body; `close(value)` resolves the promise.
 * Esc or a backdrop click resolves with undefined.
 */
export function modal<T>(title: string, build: (close: (value: T) => void) => ReactNode): Promise<T | undefined> {
  return new Promise((resolve) => {
    const id = ++nextId;
    const close = (value: T | undefined) => {
      set({ modals: state.modals.filter((m) => m.id !== id) });
      resolve(value);
    };
    set({ modals: [...state.modals, { id, title, body: build(close), dismiss: () => close(undefined) }] });
  });
}
