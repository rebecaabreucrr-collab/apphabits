// Botão "Voltar" no topo das telas (menos na página inicial): lembra por onde a pessoa passou.
// Usa o próprio histórico do navegador (history.state.mr = posição), então combina com o gesto de voltar do celular.
import { svg } from './icons.js';
import { A } from './ui.js';

const KEY = 'minharotina.trilha';
const SKIP = ['revisao', 'sequencias', 'cuidados']; // endereços antigos que só redirecionam

let trail = [], at = 0;
try { trail = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { trail = []; }
at = history.state?.mr ?? 0;
if (!at) trail = [];

/** chamado a cada tela desenhada; moved = a tela mudou (toque num link, aba ou voltar) */
export function track(path, moved) {
  const known = history.state?.mr;
  if (known !== undefined && known !== null) at = known;
  else { if (moved) { at++; trail.length = at; } history.replaceState({ ...history.state, mr: at }, ''); }
  trail[at] = path;
  try { sessionStorage.setItem(KEY, JSON.stringify(trail)); } catch { /* segue */ }
}
function prevIndex() {
  for (let i = at - 1; i >= 0; i--) if (trail[i] && trail[i] !== trail[at] && !SKIP.includes(trail[i])) return i;
  return -1;
}
/** sem tela anterior (app aberto direto nela), volta para Hoje; em Hoje (página inicial) não aparece */
export function backButton(path) {
  if (path === 'hoje') return '';
  return `<button type="button" class="back-pill" data-act="goBack">${svg('back')}<b>Voltar</b></button>`;
}
A.goBack = () => { const i = prevIndex(); if (i < 0) location.hash = '#/hoje'; else history.go(i - at); };
