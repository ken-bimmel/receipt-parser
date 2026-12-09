// Boot and browser-level wiring (architecture.md 10.1).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { openDb } from './storage/db.ts';
import { createRepo } from './storage/repo.ts';
import { requestPersistence } from './storage/quota.ts';
import { createApp, type App as AppObject } from './ui/app.ts';
import { toast } from './ui/feedback.ts';
import { App, StorageUnavailable } from './ui/App.tsx';

declare global {
  interface Window { app?: AppObject }
}

const root = createRoot(document.getElementById('app')!);

async function boot() {
  let repo;
  try {
    repo = createRepo(await openDb());
  } catch (e) {
    root.render(<StorageUnavailable message={(e as Error).message} />);
    return;
  }

  const app = await createApp(repo);
  window.app = app; // handy for debugging in the console; the browser tests use it too

  const flush = () => { void app.session.flush(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);

  void requestPersistence();
  registerServiceWorker();
  root.render(<StrictMode><App app={app} /></StrictMode>);
}

function registerServiceWorker() {
  // The service worker only exists in a built app, not under the Vite dev server.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => {
        if (sw.state === 'installed' && navigator.serviceWorker.controller) {
          toast('A new version is ready.', { action: 'Reload', onAction: () => location.reload(), ms: 15000 });
        }
      });
    });
  }).catch(() => { /* offline support is optional */ });
}

// A deploy removes the previous build's chunks. If an open tab then fails to load one, reload into the new build.
window.addEventListener('vite:preloadError', () => location.reload());

void boot();
