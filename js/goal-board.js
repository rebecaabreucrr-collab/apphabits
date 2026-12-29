// Quadro de metas (tipo Trello): segurar o card e arrastar para outra coluna, com dedo ou mouse.
import { ui } from './ui.js';
import { holdDrag } from './drag.js';

let onDrop = () => {};
export const setDrop = (f) => { onDrop = f; };
let d = null;

document.addEventListener('pointerdown', (e) => {
  const card = e.target.closest?.('.kb-card'), board = card?.closest('.kb-board'); if (!board || e.button > 0 || d) return;
  holdDrag(e, card, (at) => lift(at, card, board));
});
function lift(e, card, board) {
  const r = card.getBoundingClientRect();
  const fly = card.cloneNode(true); fly.classList.add('kb-fly'); fly.style.cssText = `width:${r.width}px;left:${r.left}px;top:${r.top}px`;
  const slot = document.createElement('div'); slot.className = 'kb-slot'; slot.style.height = `${r.height}px`;
  document.body.append(fly); card.after(slot); card.classList.add('kb-away');
  document.body.classList.add('is-dragging'); board.classList.add('kb-sorting');
  d = { id: e.pointerId, card, board, fly, slot, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false };
  navigator.vibrate?.(10);
  d.raf = requestAnimationFrame(tick);
}
function place() {
  const { board, card, slot, fly } = d;
  fly.style.left = `${d.x - d.dx}px`; fly.style.top = `${d.y - d.dy}px`;
  if (!d.moved) return;
  const cols = [...board.querySelectorAll('.kb-col[data-drop]')];
  const dist = (c) => { const r = c.getBoundingClientRect(); return d.x < r.left ? r.left - d.x : d.x > r.right ? d.x - r.right : 0; };
  const own = card.closest('.kb-col'); if (!cols.includes(own)) cols.push(own); // voltar para onde estava sempre pode
  const col = cols.reduce((a, c) => (dist(c) < dist(a) ? c : a));
  const list = col.querySelector('.kb-list');
  const next = [...list.querySelectorAll('.kb-card')].find((c) => { if (c === card) return false; const r = c.getBoundingClientRect(); return d.y < r.top + r.height / 2; });
  if (next) { if (slot.nextElementSibling !== next) next.before(slot); } else if (list.lastElementChild !== slot) list.append(slot);
}
/** perto da borda, o quadro anda para o lado (e a página para cima e para baixo) */
function tick() {
  if (!d) return;
  const r = d.board.getBoundingClientRect(), left = Math.max(0, r.left) + 44, right = Math.min(innerWidth, r.right) - 44;
  if (d.moved) {
    const vx = d.x < left ? (d.x - left) / 4 : d.x > right ? (d.x - right) / 4 : 0;
    const vy = d.y < 70 ? (d.y - 70) / 6 : d.y > innerHeight - 110 ? (d.y - innerHeight + 110) / 6 : 0;
    if (vx) d.board.scrollLeft += Math.max(-12, Math.min(12, vx));
    if (vy) scrollBy(0, Math.max(-12, Math.min(12, vy)));
    if (vx || vy) place();
  }
  d.raf = requestAnimationFrame(tick);
}
document.addEventListener('pointermove', (e) => {
  if (!d || e.pointerId !== d.id) return;
  d.x = e.clientX; d.y = e.clientY;
  if (Math.hypot(d.x - d.x0, d.y - d.y0) > 6) d.moved = true;
  place();
});
function end(e, ok) {
  if (!d || e.pointerId !== d.id) return;
  const { card, board, fly, slot, moved } = d; cancelAnimationFrame(d.raf); d = null;
  const col = slot.closest('.kb-col'); let next = slot.nextElementSibling; if (next === card) next = card.nextElementSibling;
  const live = board.isConnected; // se a tela foi trocada no meio (sincronização), não mexe
  ui.goalX = board.scrollLeft;
  fly.remove(); slot.remove(); card.classList.remove('kb-away');
  document.body.classList.remove('is-dragging'); board.classList.remove('kb-sorting');
  if (ok && moved && live && col) onDrop(card.dataset.id, card.closest('.kb-col').dataset.col, col.dataset.col, next?.dataset.id || '');
}
document.addEventListener('pointerup', (e) => end(e, true));
document.addEventListener('pointercancel', (e) => end(e, false));
// teclado: setas para os lados mudam de coluna
document.addEventListener('keydown', (e) => {
  const grip = e.target.closest?.('.kb-grip'), n = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!grip || !n) return;
  e.preventDefault();
  const card = grip.closest('.kb-card'), col = card.closest('.kb-col'); let to = col;
  do { to = n > 0 ? to.nextElementSibling : to.previousElementSibling; } while (to && !to.matches('.kb-col[data-drop]'));
  if (!to) return;
  const id = card.dataset.id; onDrop(id, col.dataset.col, to.dataset.col, '');
  const g = document.querySelector(`.kb-card[data-id="${CSS.escape(id)}"] .kb-grip`); g?.scrollIntoView({ block: 'nearest', inline: 'center' }); g?.focus();
});
document.addEventListener('scroll', (e) => { if (e.target.classList?.contains('kb-board')) ui.goalX = e.target.scrollLeft; }, true);
/** depois de redesenhar, o quadro continua na mesma coluna */
export const keepScroll = () => queueMicrotask(() => { const b = document.querySelector('.kb-board'); if (b && ui.goalX) b.scrollLeft = ui.goalX; });
