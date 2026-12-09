// The receipt being edited: in-memory state, debounced draft autosave, and save.
// Screens never write to storage directly (architecture.md 9.2, 10.1).
import type { Receipt, Settings } from '../model/types.ts';
import type { Repo } from '../storage/repo.ts';
import { isQuotaError, withQuotaRecovery } from '../storage/quota.ts';

const AUTOSAVE_MS = 500;

export type SessionStatus = 'idle' | 'dirty' | 'draft' | 'saved' | 'quota' | 'error';
type Listener = (session: Session) => void;

export interface OpenOptions {
  saved?: boolean;
  imageBlob?: Blob | null;
  dirty?: boolean; // new or changed: autosave it
  draft?: boolean; // restored from an autosaved draft
}

export class Session {
  repo: Repo;
  getSettings: () => Settings;
  receipt: Receipt | null;
  saved: boolean;
  imageBlob: Blob | null;
  imageUrl: string | null;
  imageStored = false;
  status: SessionStatus;
  listeners: Set<Listener>;
  version = 0; // bumped on every change, so React knows to redraw
  timer: ReturnType<typeof setTimeout> | undefined;

  constructor(repo: Repo, getSettings: () => Settings) {
    this.repo = repo;
    this.getSettings = getSettings;
    this.receipt = null;
    this.saved = false;       // true when a copy of this receipt exists in the library
    this.imageBlob = null;
    this.imageUrl = null;
    this.status = 'idle';
    this.listeners = new Set();
    this.timer = undefined;
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() {
    this.version++;
    for (const fn of this.listeners) fn(this);
  }

  open(receipt: Receipt, { saved = false, imageBlob = null, dirty = false, draft = false }: OpenOptions = {}) {
    clearTimeout(this.timer);
    if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
    this.receipt = receipt;
    this.saved = saved;
    this.imageBlob = imageBlob;
    this.imageStored = !!imageBlob && !dirty; // already in the images store (loaded from it)
    this.imageUrl = imageBlob ? URL.createObjectURL(imageBlob) : null;
    this.status = dirty ? 'dirty' : draft ? 'draft' : saved ? 'saved' : 'idle';
    if (dirty) this.schedule();
    this.emit();
  }

  /** Apply a pure edit function (receipt -> receipt) and autosave a draft. */
  update(fn: (receipt: Receipt) => Receipt) {
    const next = fn(this.receipt!);
    if (next === this.receipt) return; // nothing changed: no redraw, no autosave
    this.receipt = next;
    this.status = 'dirty';
    this.schedule();
    this.emit();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), AUTOSAVE_MS);
  }

  async flush() {
    clearTimeout(this.timer);
    if (!this.receipt || this.status !== 'dirty') return;
    const snapshot = this.receipt;
    try {
      const toStore = this.imageBlob && !this.imageStored ? this.imageBlob : null;
      await this.repo.putDraft(snapshot, toStore);
      if (toStore) this.imageStored = true;
      if (this.receipt === snapshot && this.status === 'dirty') this.status = 'draft';
    } catch (e) {
      this.status = isQuotaError(e) ? 'quota' : 'error';
    }
    this.emit();
  }

  /** Try the draft autosave again, after the user has freed some space. */
  retry() {
    this.status = 'dirty';
    return this.flush();
  }

  /** Save to the library. `freeSpace` is the delete-records prompt used when storage is full. */
  async save(freeSpace: () => Promise<boolean>) {
    clearTimeout(this.timer);
    const keep = this.getSettings().keepImages;
    const receipt = this.receipt!;
    await withQuotaRecovery(() => this.repo.saveReceipt(receipt, keep ? this.imageBlob : null, { dropImage: !keep && !this.saved }), freeSpace);
    this.saved = true;
    this.imageStored = keep && !!this.imageBlob;
    this.status = 'saved';
    this.emit();
  }

  /** Swap in a different receipt record (for example a copy with fresh ids) and autosave it. */
  replaceReceipt(receipt: Receipt, { saved = false } = {}) {
    this.receipt = receipt;
    this.imageStored = false; // the stored photo belongs to the old record id
    this.saved = saved;
    this.status = 'dirty';
    this.schedule();
    this.emit();
  }

  async discardDraft() {
    clearTimeout(this.timer);
    if (this.receipt) await this.repo.deleteDraft(this.receipt.id);
    this.status = this.saved ? 'saved' : 'idle';
    this.emit();
  }

  close() {
    clearTimeout(this.timer);
    if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
    this.receipt = null;
    this.imageBlob = null;
    this.imageUrl = null;
    this.saved = false;
    this.status = 'idle';
    this.emit();
  }
}
