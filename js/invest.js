// Poupança e investimentos: contas (sem tela). Tudo fica em finance.invest e NÃO mexe em receitas e despesas.
// Cada valor guardado é um "lote" com data própria, porque o IR e o IOF dependem do tempo de cada um.
import { state } from './store.js';
import { parseKey, dateKey, diffDays, addDays, pad } from './utils.js';

export const I = () => state.finance.invest;

/* ir: 'auto' (tabela regressiva + IOF), 'isento' ou 'fixo' (irPct sobre o lucro) */
export const TYPES = {
  poupanca: { label: 'Poupança', icon: '🐷', color: 'pink', index: 'poup', rate: 0, ir: 'isento' },
  cdb: { label: 'CDB', icon: '🏦', color: 'violet', index: 'cdi', rate: 100, ir: 'auto' },
  caixinha: { label: 'Caixinha / conta que rende', icon: '👛', color: 'rose', index: 'cdi', rate: 100, ir: 'auto' },
  lci: { label: 'LCI / LCA', icon: '🏠', color: 'emerald', index: 'cdi', rate: 90, ir: 'isento' },
  selic: { label: 'Tesouro Selic', icon: '🔒', color: 'sky', index: 'selic', rate: 0, ir: 'auto' },
  prefixado: { label: 'Tesouro Prefixado', icon: '🔒', color: 'sky', index: 'pre', rate: 12, ir: 'auto' },
  ipca: { label: 'Tesouro IPCA+', icon: '🔒', color: 'sky', index: 'ipca', rate: 6, ir: 'auto' },
  incentivada: { label: 'CRI, CRA ou debênture incentivada', icon: '📄', color: 'slate', index: 'ipca', rate: 6, ir: 'isento' },
  fundo: { label: 'Fundo de renda fixa', icon: '📊', color: 'orange', index: 'cdi', rate: 100, ir: 'auto' },
  acoes: { label: 'Ações, FIIs ou outros (atualizo à mão)', icon: '📈', color: 'amber', index: 'manual', rate: 0, ir: 'fixo', irPct: 15 },
};
export const INDEXES = { cdi: '% do CDI', pre: '% ao ano (prefixado)', ipca: 'IPCA + % ao ano', selic: 'Selic + % ao ano', mensal: '% ao mês', poup: 'Rendimento da poupança', manual: 'Sem taxa: eu atualizo o saldo' };
const pc = (n) => (Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
export const rateLabel = (it) => ({ cdi: `${pc(it.rate)}% do CDI`, pre: `${pc(it.rate)}% ao ano`, ipca: `IPCA + ${pc(it.rate)}%`, selic: it.rate ? `Selic + ${pc(it.rate)}%` : '100% da Selic', mensal: `${pc(it.rate)}% ao mês`, poup: 'rende como a poupança', manual: 'saldo atualizado à mão' }[it.index]);

/* ---------- taxas (com histórico: mudar a taxa hoje não muda o que já rendeu) ---------- */
export const rates = () => I().rates[I().rates.length - 1];
const ratesAt = (d) => { let r = I().rates[0]; for (const x of I().rates) if (x.from <= d) r = x; return r; };
export function setRates(data) {
  const l = I().rates, cur = rates(), today = dateKey();
  if (cur.from === today) Object.assign(cur, data); else l.push({ ...cur, ...data, from: today });
  I().ratesOn = today;
}
/** rendimento ao ano, já em fração */
export function annual(it, r = rates()) {
  const x = (Number(it.rate) || 0) / 100;
  switch (it.index) {
    case 'cdi': return x * r.cdi / 100;
    case 'pre': return x;
    case 'selic': return r.selic / 100 + x;
    case 'ipca': return (1 + r.ipca / 100) * (1 + x) - 1;
    case 'mensal': return (1 + x) ** 12 - 1;
    case 'poup': return (1 + r.poup / 100) ** 12 - 1;
    default: return 0;
  }
}

/* ---------- impostos ---------- */
export const irRate = (days) => (days <= 180 ? 22.5 : days <= 360 ? 20 : days <= 720 ? 17.5 : 15);
const IOF = [96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3, 0];
export const iofRate = (days) => (days >= 30 ? 0 : IOF[Math.max(1, days) - 1]);
function taxOf(it, gain, days) {
  if (gain <= 0 || it.ir === 'isento') return { ir: 0, iof: 0 };
  if (it.ir === 'fixo') return { ir: gain * (Number(it.irPct) || 0) / 100, iof: 0 };
  const iof = gain * iofRate(days) / 100;
  return { iof, ir: (gain - iof) * irRate(days) / 100 };
}

/* ---------- rendimento ---------- */
/** n-ésimo "aniversário" do depósito (poupança só rende nele; dia 29, 30 e 31 contam como dia 1º) */
function anniversary(since, n) {
  const d = parseKey(since); let m = d.getMonth() + n, day = d.getDate(); if (day > 28) { day = 1; m++; }
  return dateKey(new Date(d.getFullYear(), m, day));
}
/** forma de render que valia na data (it.past guarda as anteriores: { until, index, rate }) */
const termsAt = (it, d) => (it.past || []).find((x) => d < x.until) || it;
function accrue(it, lot, to) {
  if (it.end && to > it.end) to = it.end; // depois do vencimento para de render
  const cuts = [...I().rates.map((r) => r.from), ...(it.past || []).map((x) => x.until)].filter((f) => f > lot.at && f < to).sort();
  for (const cut of [...cuts, to]) {
    if (cut <= lot.at) continue;
    const t = termsAt(it, lot.at);
    if (t.index === 'poup') {
      for (let n = 1; n < 1200; n++) { const a = anniversary(lot.since, n); if (a > cut) break; if (a > lot.at) lot.v *= 1 + ratesAt(lot.at).poup / 100; }
    } else if (t.index !== 'manual') lot.v *= (1 + annual(t, ratesAt(lot.at))) ** (diffDays(lot.at, cut) / 365);
    lot.at = cut;
  }
}
const sum = (l, k) => l.reduce((a, x) => a + x[k], 0);

/** situação do investimento numa data; extra = depósitos imaginários (projeção) */
export function position(it, date = dateKey(), extra = []) {
  let lots = []; const paid = { ir: 0, iof: 0 }; let out = 0; const taxes = {};
  const moves = [...it.moves, ...extra].map((m, i) => ({ m, i })).filter((x) => x.m.date <= date).sort((a, b) => a.m.date.localeCompare(b.m.date) || a.i - b.i);
  for (const { m } of moves) {
    lots.forEach((l) => accrue(it, l, m.date));
    if (m.kind === 'inicial' || m.kind === 'aporte') lots.push({ since: m.since || m.date, at: m.date, p: m.p ?? m.v, v: m.v });
    else if (m.kind === 'ajuste') {
      const tot = sum(lots, 'v');
      if (tot > 0) lots.forEach((l) => { l.v *= m.v / tot; }); else if (lots.length) lots[lots.length - 1].v = m.v;
    } else if (m.kind === 'resgate') {
      let left = m.v; const t = { ir: 0, iof: 0 };
      for (const l of lots) { // sai primeiro o dinheiro mais antigo
        if (left <= 0.004) break;
        const take = Math.min(left, l.v), part = l.v ? take / l.v : 0; const x = taxOf(it, take - l.p * part, diffDays(l.since, m.date));
        t.ir += x.ir; t.iof += x.iof; l.p -= l.p * part; l.v -= take; left -= take;
      }
      lots = lots.filter((l) => l.v > 0.004); out += m.v - left; paid.ir += t.ir; paid.iof += t.iof; taxes[m.id] = t;
    }
  }
  lots.forEach((l) => accrue(it, l, date));
  const tx = lots.map((l) => taxOf(it, l.v - l.p, diffDays(l.since, date)));
  const gross = sum(lots, 'v'), principal = sum(lots, 'p'), ir = sum(tx, 'ir'), iof = sum(tx, 'iof');
  return { gross, principal, gain: gross - principal, ir, iof, net: gross - ir - iof, lots, out, paid, taxes };
}
/** quando o IR do lote cai para a próxima faixa */
export function nextIr(it, lot, date = dateKey()) {
  if (it.ir !== 'auto') return null;
  const lim = [180, 360, 720].find((n) => diffDays(lot.since, date) <= n); if (!lim) return null;
  return { date: addDays(lot.since, lim + 1), rate: irRate(lim + 1) };
}
export function totals(date = dateKey()) {
  const t = { gross: 0, principal: 0, gain: 0, ir: 0, iof: 0, net: 0 };
  for (const it of I().items) { const p = position(it, date); for (const k of Object.keys(t)) t[k] += p[k]; }
  return t;
}
/** quanto rendeu desde uma data (desconta o que entrou e soma o que saiu) */
export function gainSince(it, from, to = dateKey()) {
  const first = it.moves.reduce((a, m) => (m.date < a ? m.date : a), to), start = from > first ? from : first;
  const flow = it.moves.filter((m) => m.date > start && m.date <= to && ['aporte', 'resgate'].includes(m.kind)).reduce((a, m) => a + (m.kind === 'aporte' ? m.v : -m.v), 0);
  return position(it, to).gross - position(it, start).gross - flow;
}
export const addMonths = (k, n) => { const d = parseKey(k); const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0); return `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(Math.min(d.getDate(), last.getDate()))}`; };
/** projeção: valor daqui a n meses, guardando "monthly" por mês no investimento escolhido */
export function project(months, monthly = 0, targetId = '') {
  const today = dateKey(), end = addMonths(today, months); const t = { gross: 0, principal: 0, ir: 0, iof: 0, net: 0 };
  for (const it of I().items) {
    const extra = it.id === targetId && monthly > 0 ? Array.from({ length: months }, (_, i) => ({ id: 'x' + i, kind: 'aporte', v: monthly, date: addMonths(today, i + 1) })).filter((m) => m.date < end) : [];
    const p = position(it, end, extra); for (const k of Object.keys(t)) t[k] += p[k];
  }
  return t;
}
