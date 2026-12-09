// The shared app object (architecture.md 10.1): storage, settings, the editing
// session and navigation. Plain TypeScript, so it lives outside React.
import { normalizeSettings } from '../model/settings.ts';
import type { Settings } from '../model/types.ts';
import type { Repo } from '../storage/repo.ts';
import { Session } from './session.ts';
import { toast } from './feedback.ts';

export interface App {
  repo: Repo;
  session: Session;
  /** The photo picked on the home screen, on its way to the capture screen. */
  pending: { file: File } | null;
  readonly settings: Settings;
  setSettings(patch: Partial<Settings>): void;
  subscribeSettings(listener: () => void): () => void;
  nav(hash: string): void;
  /** Rebuild the current screen, reloading what it shows. */
  rerender(): void;
  subscribeRerender(listener: () => void): () => void;
}

function emitter() {
  const listeners = new Set<() => void>();
  return {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    emit() { for (const fn of listeners) fn(); },
  };
}

export async function createApp(repo: Repo): Promise<App> {
  let current = await repo.getSettings();
  const settingsChanged = emitter();
  const rerender = emitter();
  const app: App = {
    repo,
    session: new Session(repo, () => current),
    pending: null,
    get settings() { return current; },
    setSettings(patch) {
      current = normalizeSettings({ ...current, ...patch });
      repo.putSettings(current).catch(() => toast('Could not save settings'));
      settingsChanged.emit();
    },
    subscribeSettings: settingsChanged.subscribe,
    nav(hash) { if (location.hash === hash) rerender.emit(); else location.hash = hash; },
    rerender: rerender.emit,
    subscribeRerender: rerender.subscribe,
  };
  return app;
}
