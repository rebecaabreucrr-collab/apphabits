// Botão "Voltar para …" no topo de todas as telas: lembra por onde a pessoa passou.
// Usa o próprio histórico do navegador (history.state.mr = posição), então combina com o gesto de voltar do celular.
import { state } from './store.js';
import { TAB_DEFS } from './defaults.js';
import { esc } from './utils.js';
import { svg } from './icons.js';
import { A } from './ui.js';

const KEY = 'minharotina.trilha';
const NAMES = { treino: 'Treino', skincare: 'Skincare', 'skincare-edit': 'Passos do skincare', cabelo: 'Cabelo', 'cabelo-edit': 'Configurar cabelo', produtos: 'Produtos',
  remedio: 'Remédio', 'treino-edit': 'Editar treino', aparencia: 'Layout e cores', abas: 'Abas do menu', 'inicio-config': 'Tela inicial', config: 'Backup', instalar: 'Instalar',
  livro: 'Livro', livros: 'Meus livros', caderno: 'Caderno' };
const SKIP = ['revisao', 'sequencias']; // endereços antigos que só redirecionam
const nameOf = (p) => state.settings.tabs.find((t) => t.id === p)?.label || TAB_DEFS[p]?.label || NAMES[p] || 'tela anterior';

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
/** sem tela anterior (app aberto direto nela), volta para Hoje; em Hoje não aparece */
export function backButton(path) {
  const i = prevIndex();
  if (i < 0 && path === 'hoje') return '';
  return `<button type="button" class="back-pill" data-act="goBack">${svg('back')}<span>Voltar para <b>${esc(i < 0 ? 'Hoje' : nameOf(trail[i]))}</b></span></button>`;
}
A.goBack = () => { const i = prevIndex(); if (i < 0) location.hash = '#/hoje'; else history.go(i - at); };
