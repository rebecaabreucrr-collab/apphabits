// Calculadora de pontos: "a cada X (US$ ou R$) gasto, ganho Y pontos" + cotação do dólar.
// Digite em qualquer campo (R$, US$ ou pontos) e os outros dois são calculados.
import { state, save } from './store.js';
import { C } from './ui.js';

const PT = () => (state.points ||= { per: 1, cur: 'USD', pts: 1.8, rate: 5.74 });
const num = (v) => Number(String(v ?? '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0;
const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '');

/** converte a partir de um campo: devolve { brl, usd, pts } */
export function pointsFrom(field, value, r = PT()) {
  const v = num(value); const rate = num(r.rate) || 1; const per = num(r.per) || 1; const pts = num(r.pts);
  let brl = field === 'brl' ? v : field === 'usd' ? v * rate : 0;
  if (field === 'pts') { const inCur = pts ? (v / pts) * per : 0; brl = r.cur === 'USD' ? inCur * rate : inCur; }
  const usd = brl / rate;
  return { brl, usd, pts: field === 'pts' ? v : ((r.cur === 'USD' ? usd : brl) / per) * pts };
}

function renderPoints() {
  const r = PT();
  return `<header class="page-head top"><h1>Calculadora de pontos</h1></header>
  <section class="card form">
    <h2>Regra do cartão / programa</h2>
    <div class="pt-rule"><span>A cada</span><input class="pt-n" inputmode="decimal" value="${fmt(num(r.per))}" data-change="ptSet" data-k="per" aria-label="Valor gasto">
      <select data-change="ptSet" data-k="cur" aria-label="Moeda"><option value="USD" ${r.cur === 'USD' ? 'selected' : ''}>US$</option><option value="BRL" ${r.cur === 'BRL' ? 'selected' : ''}>R$</option></select>
      <span>gasto, ganho</span><input class="pt-n" inputmode="decimal" value="${fmt(num(r.pts))}" data-change="ptSet" data-k="pts" aria-label="Pontos"><span>pontos</span></div>
    <label class="field mt"><span>Cotação do dólar (R$ por US$ 1)</span><input inputmode="decimal" value="${fmt(num(r.rate))}" data-change="ptSet" data-k="rate"></label>
  </section>
  <section class="card form" id="pt-calc">
    <h2>Calcular</h2>
    <p class="small muted">Digite em qualquer campo: os outros mudam sozinhos.</p>
    <label class="field"><span>Valor em reais (R$)</span><input inputmode="decimal" data-pt="brl" placeholder="0,00"></label>
    <label class="field"><span>Valor em dólar (US$)</span><input inputmode="decimal" data-pt="usd" placeholder="0,00"></label>
    <label class="field"><span>Pontos</span><input inputmode="decimal" data-pt="pts" placeholder="0"></label>
    <p class="small muted" id="pt-sum"></p>
  </section>`;
}
// digitar em um campo recalcula os outros
let last = null; // último campo digitado (para refazer a conta quando a regra muda)
document.addEventListener('input', (e) => {
  const el = e.target.closest?.('#pt-calc [data-pt]'); if (!el) return; last = el;
  const box = el.closest('#pt-calc'); const x = pointsFrom(el.dataset.pt, el.value);
  for (const [k, v] of Object.entries(x)) if (k !== el.dataset.pt) box.querySelector(`[data-pt="${k}"]`).value = el.value.trim() ? fmt(v) : '';
  box.querySelector('#pt-sum').textContent = el.value.trim() ? `R$ ${fmt(x.brl)} = US$ ${fmt(x.usd)} = ${fmt(x.pts)} pontos` : '';
});
C.ptSet = (el) => { const r = PT(); r[el.dataset.k] = el.dataset.k === 'cur' ? el.value : num(el.value); save(); if (last?.isConnected) last.dispatchEvent(new Event('input', { bubbles: true })); };

export const routes = { pontos: { render: renderPoints, tab: 'pontos' } };
