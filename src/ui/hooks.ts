import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { App } from './app.ts';
import type { Settings } from '../model/types.ts';

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('AppContext is missing');
  return app;
}

export function useSettings(): Settings {
  const app = useApp();
  return useSyncExternalStore(app.subscribeSettings, () => app.settings);
}

/**
 * Load a screen's data once. Returns undefined while loading; a failure is
 * thrown during render, for the error boundary. `isLive` turns false if the
 * screen is left before the load finishes.
 */
export function useLoad<T>(load: (isLive: () => boolean) => Promise<T>): T | undefined {
  const [state, setState] = useState<{ data?: T; failed?: { error: unknown } }>({});
  useEffect(() => {
    let live = true;
    load(() => live).then(
      (data) => { if (live) setState({ data }); },
      (error: unknown) => { if (live) setState({ failed: { error } }); });
    return () => { live = false; };
    // the screen is remounted (by key) whenever it should load again
  }, []);
  if (state.failed) throw state.failed.error;
  return state.data;
}
