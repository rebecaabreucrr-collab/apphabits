// Gestos (dedo e mouse): segurar a linha e arrastar para mudar a ordem, e deslizar a linha para mostrar Editar / Excluir.
import { rerender } from './ui.js';
import { save } from './store.js';
import { svg } from './icons.js';
import { esc } from './utils.js';

/* ---------- Segurar e arrastar ----------
   Mouse: arrasta assim que mexe. Dedo: segura um instante (para a página continuar rolando) e arrasta.
   Um toque normal continua abrindo ou marcando a linha. */
let hold = null, lifted = false, blockClick = false;
export function holdDrag(e, el, start) {
  if (hold || lifted) return;
  const touch = e.pointerType !== 'mouse';
  const go = () => { const h = hold; hold = null; if (!h || !el.isConnected) return; clearTimeout(h.timer); lifted = true; blockClick = true; document.activeElement?.blur?.(); start({ pointerId: h.id, clientX: h.x, clientY: h.y }); };
  hold = { id: e.pointerId, x: e.clientX, y: e.clientY, touch, go, timer: touch ? setTimeout(go, 200) : 0 };
}
const drop = () => { if (hold) clearTimeout(hold.timer); hold = null; lifted = false; };
document.addEventListener('pointermove', (e) => {
  if (!hold || e.pointerId !== hold.id) return;
  const far = Math.hypot(e.clientX - hold.x, e.clientY - hold.y);
  if (hold.touch) { if (far > 9) drop(); } else if (far > 5) hold.go();
}, true);
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { drop(); if (blockClick) setTimeout(() => { blockClick = false; }, 350); });
document.addEventListener('touchmove', (e) => { if (lifted && e.cancelable) e.preventDefault(); }, { passive: false }); // arrastando, a página não rola
document.addEventListener('contextmenu', (e) => { if (lifted || hold?.touch || e.target.closest?.('.swipe')) e.preventDefault(); });
document.addEventListener('dragstart', (e) => { if (e.target.closest?.('[data-si], .kb-card')) e.preventDefault(); });

/* ---------- Mudar a ordem ----------
   <ul data-sort="nome"><li data-si> … dragHandle … </li></ul>  +  S.nome = (el) => lista a reordenar
   Itens sem data-si ficam fixos. A linha toda arrasta; o dragHandle é invisível e serve só para as setas do teclado. */
export const S = {};
export const dragHandle = (name = '') => `<button type="button" class="drag-h" aria-label="Mudar a ordem de ${esc(name)}: use as setas do teclado">${svg('grip')}</button>`;
export const trashBtn = (act, data, label = 'Excluir') => `<button type="button" class="icon-btn sm trash-btn" data-act="${act}" ${data} aria-label="${esc(label)}" title="${esc(label)}">${svg('trash')}</button>`;

const itemsOf = (list) => [...list.children].filter((x) => x.hasAttribute('data-si'));
function move(list, from, to) {
  const arr = S[list.dataset.sort]?.(list);
  if (!arr || from === to || to < 0 || to >= arr.length) return false;
  arr.splice(to, 0, arr.splice(from, 1)[0]);
  save(); rerender();
  return true;
}

let d = null; // arraste em andamento
document.addEventListener('pointerdown', (e) => {
  const li = e.target.closest?.('[data-si]'), list = li?.parentElement; if (!list?.dataset.sort || e.button > 0 || d) return;
  const no = e.target.closest('.trash-btn, .hc-opts, select, textarea'); if (no && li.contains(no)) return;
  holdDrag(e, li, (at) => lift(at, list, li));
});
function lift(e, list, li) {
  const items = itemsOf(list), from = items.indexOf(li);
  const box = items.map((x) => { const r = x.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, mid: r.top + scrollY + r.height / 2 }; });
  const gap = items.length > 1 ? box[1].top - box[0].bottom : 0;
  d = { id: e.pointerId, list, li, items, from, to: from, box, step: box[from].bottom - box[from].top + gap, y0: e.clientY + scrollY, y: e.clientY };
  li.classList.add('dragging'); list.classList.add('sorting'); document.body.classList.add('is-dragging');
  navigator.vibrate?.(10);
  d.raf = requestAnimationFrame(autoScroll);
}
function paint() {
  const { items, box, from, li, step } = d;
  const lo = box[0].top - box[from].top, hi = box[box.length - 1].bottom - box[from].bottom;
  const dy = Math.max(lo - 12, Math.min(hi + 12, d.y + scrollY - d.y0));
  const top = box[from].top + dy, bottom = box[from].bottom + dy;
  let to = from;
  for (let i = from + 1; i < items.length; i++) if (bottom > box[i].mid) to = i;
  for (let i = from - 1; i >= 0; i--) if (top < box[i].mid) to = i;
  d.to = to;
  li.style.transform = `translateY(${dy}px)`;
  items.forEach((x, i) => { if (x !== li) x.style.transform = i > from && i <= to ? `translateY(${-step}px)` : i < from && i >= to ? `translateY(${step}px)` : ''; });
}
/** perto da borda da tela, a página rola sozinha */
function autoScroll() {
  if (!d) return;
  const top = 70, bot = innerHeight - 120;
  const v = d.y < top ? (d.y - top) / 6 : d.y > bot ? (d.y - bot) / 6 : 0;
  if (v) { scrollBy(0, Math.max(-14, Math.min(14, v))); paint(); }
  d.raf = requestAnimationFrame(autoScroll);
}
document.addEventListener('pointermove', (e) => { if (d && e.pointerId === d.id) { d.y = e.clientY; paint(); } });
function endDrag(e, ok) {
  if (!d || e.pointerId !== d.id) return;
  const { list, li, items, from, to } = d;
  cancelAnimationFrame(d.raf); d = null;
  document.body.classList.remove('is-dragging'); list.classList.remove('sorting'); li.classList.remove('dragging');
  items.forEach((x) => { x.style.transform = ''; });
  if (ok && list.isConnected) move(list, from, to); // se a tela foi trocada no meio (sincronização), não mexe
}
document.addEventListener('pointerup', (e) => endDrag(e, true));
document.addEventListener('pointercancel', (e) => endDrag(e, false));
document.addEventListener('keydown', (e) => {
  const h = e.target.closest?.('.drag-h'); const n = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!h || !n) return;
  e.preventDefault();
  const list = h.closest('[data-sort]'); const key = list.dataset.sort;
  const same = [...document.querySelectorAll(`[data-sort="${key}"]`)].indexOf(list);
  const from = itemsOf(list).indexOf(h.closest('[data-si]'));
  if (move(list, from, from + n)) itemsOf(document.querySelectorAll(`[data-sort="${key}"]`)[same])[from + n]?.querySelector('.drag-h')?.focus();
});

/* ---------- Arrastar a linha mostra Editar / Excluir ----------
   Vale para os dois lados, segurando o dedo na linha, ou arrastando com o mouse para qualquer direção.
   <li class="swipe"><div class="sw-body">…</div><div class="sw-acts">botões</div></li> */
export const swipeActs = (list) => `<div class="sw-acts" inert>${list.map((x) => `<button type="button" class="sw-btn ${x.cls}" data-act="${x.act}" ${x.data}><span>${svg(x.icon)}</span><small>${x.label}</small></button>`).join('')}</div>`;

/** dica que some depois que a pessoa já arrastou uma vez neste aparelho */
const KNOWN = 'minharotina.arrastar';
const known = () => { try { return !!localStorage.getItem(KNOWN); } catch { return false; } };
export const swipeHint = (text) => (known() ? '' : `<p class="sw-hint">${text}</p>`);

let s = null, openRow = null;
const stopSwipe = () => { if (s) clearTimeout(s.timer); s = null; };
const showActs = (row) => { stopSwipe(); blockClick = true; openSwipe(row); };
const setX = (row, x) => row.style.setProperty('--dx', `${x}px`);
function openSwipe(row, right = false) {
  if (openRow && openRow !== row) closeSwipe();
  const acts = row.querySelector('.sw-acts');
  try { localStorage.setItem(KNOWN, '1'); } catch { /* sem espaço: a dica continua */ }
  acts.inert = false; row.classList.add('sw-open'); row.classList.toggle('sw-r', right); setX(row, (right ? 1 : -1) * acts.offsetWidth); openRow = row;
}
export function closeSwipe() {
  if (!openRow) return;
  openRow.querySelector('.sw-acts').inert = true; openRow.classList.remove('sw-open'); setX(openRow, 0); openRow = null;
}
document.addEventListener('pointerdown', (e) => {
  blockClick = false;
  const row = e.target.closest?.('.swipe');
  if (openRow && row !== openRow) { closeSwipe(); }
  if (!row || e.button > 0 || e.target.closest('.sw-acts')) return;
  stopSwipe();
  const base = row === openRow ? (row.classList.contains('sw-r') ? 1 : -1) * row.querySelector('.sw-acts').offsetWidth : 0;
  s = { id: e.pointerId, row, x: e.clientX, y: e.clientY, base, on: false, dx: 0, t: Date.now(), mouse: e.pointerType === 'mouse' };
  if (!s.mouse && !base) s.timer = setTimeout(() => { if (row.isConnected) { navigator.vibrate?.(10); showActs(row); } }, 350);
});
document.addEventListener('pointermove', (e) => {
  if (!s || e.pointerId !== s.id) return;
  const mx = e.clientX - s.x, my = e.clientY - s.y;
  if (!s.on) {
    if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { if (s.mouse && !s.base) showActs(s.row); else stopSwipe(); return; }
    if (Math.abs(mx) < 8) return;
    clearTimeout(s.timer); s.on = true; s.row.classList.add('sw-drag'); try { s.row.setPointerCapture(s.id); } catch { /* segue */ }
  }
  const w = s.row.querySelector('.sw-acts').offsetWidth;
  let x = s.base + mx; if (s.base && x * s.base < 0) x = 0; // com a linha aberta, o arraste só fecha
  if (Math.abs(x) > w) x = Math.sign(x) * (w + (Math.abs(x) - w) / 4); // resistência no fim
  if (x) s.row.classList.toggle('sw-r', x > 0);
  s.dx = x; setX(s.row, x);
});
function endSwipe(e) {
  if (!s || e.pointerId !== s.id) return;
  const { row, on, dx, base, t } = s; stopSwipe();
  if (!on) return;
  row.classList.remove('sw-drag'); blockClick = true;
  const w = row.querySelector('.sw-acts').offsetWidth, quick = Date.now() - t < 250;
  const open = Math.abs(dx) > (base ? w * 0.75 : quick ? 24 : w * 0.4);
  if (open) openSwipe(row, dx > 0); else { openRow = row; closeSwipe(); }
}
document.addEventListener('pointerup', endSwipe);
document.addEventListener('pointercancel', endSwipe);
// depois de deslizar, o toque não abre a tarefa; com a linha aberta, tocar nela só fecha
document.addEventListener('click', (e) => {
  if (blockClick) { blockClick = false; e.preventDefault(); e.stopPropagation(); return; }
  const row = e.target.closest?.('.swipe');
  if (row && row === openRow && !e.target.closest('.sw-acts')) { e.preventDefault(); e.stopPropagation(); closeSwipe(); }
}, true);
// teclado: seta para a esquerda mostra as opções
document.addEventListener('keydown', (e) => {
  const row = e.target.closest?.('.swipe'); if (!row || e.target.matches('input')) return;
  if (e.key === 'ArrowLeft') { openSwipe(row); row.querySelector('.sw-btn').focus(); }
  if (e.key === 'ArrowRight' || e.key === 'Escape') { closeSwipe(); row.querySelector('.t-main')?.focus(); }
});
