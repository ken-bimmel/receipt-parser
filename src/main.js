// Boot, router and shared app object (architecture.md 10.1).
import { openDb } from './storage/db.ts';
import { createRepo } from './storage/repo.ts';
import { normalizeSettings } from './model/settings.ts';
import { requestPersistence } from './storage/quota.ts';
import { Session } from './ui/session.ts';
import { toast } from './ui/dialog.js';
import { h } from './ui/h.js';
import { home } from './ui/screens/home.js';
import { capture } from './ui/screens/capture.js';
import { review } from './ui/screens/review.js';
import { saved } from './ui/screens/saved.js';
import { settings } from './ui/screens/settings.js';

const appEl = document.getElementById('app');

async function boot() {
  let repo;
  try {
    repo = createRepo(await openDb());
  } catch (e) {
    appEl.replaceChildren(h('div', { class: 'notice warn' },
      h('h1', null, 'Storage unavailable'),
      h('p', null, 'This app saves receipts in your browser, but the browser would not open its storage. Private browsing modes often block it. Try a normal window.'),
      h('p', { class: 'muted' }, e.message)));
    return;
  }

  let current = await repo.getSettings();
  const app = {
    repo,
    pending: null,
    toast,
    get settings() { return current; },
    setSettings(patch) {
      current = normalizeSettings({ ...current, ...patch });
      repo.putSettings(current).catch(() => toast('Could not save settings'));
    },
    nav(hash) { if (location.hash === hash) render(); else location.hash = hash; },
    rerender: () => render(),
  };
  app.session = new Session(repo, () => app.settings);
  window.app = app; // handy for debugging in the console

  const routes = [
    [/^#\/capture$/, () => capture(app)],
    [/^#\/review\/([\w-]+)$/, (m) => review(app, m[1])],
    [/^#\/saved$/, () => saved(app)],
    [/^#\/settings$/, () => settings(app)],
    [/^(#\/?)?$/, () => home(app)],
  ];

  let token = 0;
  let live = null;
  async function render() {
    const mine = ++token;
    live?.cleanup?.();
    live = null;
    const hash = location.hash;
    const [, make] = routes.find(([re]) => re.test(hash)) ?? routes.at(-1);
    const match = routes.find(([re]) => re.test(hash))?.[0].exec(hash) ?? [];
    let el;
    try { el = await make(match); } catch (e) {
      console.error(e);
      el = h('div', { class: 'notice warn' }, h('p', null, `Something went wrong: ${e.message}`), h('a', { class: 'btn', href: '#/' }, 'Home'));
    }
    if (mine !== token) { el.cleanup?.(); return; }
    live = el;
    appEl.replaceChildren(el);
    window.scrollTo(0, 0);
    appEl.focus({ preventScroll: true });
  }

  window.addEventListener('hashchange', render);
  const flush = () => app.session.flush();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);

  requestPersistence();
  registerServiceWorker();
  render();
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

boot();
