import { h } from './h.js';

/**
 * Show a modal. `build(close)` returns the body element; `close(value)` resolves the promise.
 * Esc or a backdrop click resolves with undefined.
 */
export function modal(title, build) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'modal', 'aria-labelledby': 'modal-title' });
    const close = (value) => { dlg.close(); dlg.remove(); resolve(value); };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(undefined); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(undefined); });
    dlg.append(h('h2', { id: 'modal-title' }, title), build(close));
    document.body.append(dlg);
    dlg.showModal();
  });
}

export function confirmDialog(title, message, confirmLabel = 'OK', danger = false) {
  return modal(title, (close) => h('div', null,
    h('p', null, message),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onClick: () => close(false) }, 'Cancel'),
      h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onClick: () => close(true) }, confirmLabel))))
    .then(Boolean);
}

let toastTimer;
export function toast(message, { action, onAction, ms = 4000 } = {}) {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  const hide = () => el.classList.toggle('show', false);
  el.replaceChildren(message, action ? h('button', { class: 'btn small', onClick: () => { onAction?.(); hide(); } }, action) : '');
  el.classList.toggle('show', true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, ms);
}
