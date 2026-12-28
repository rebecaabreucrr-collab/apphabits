// Finanças: categorias, lançamentos (receitas e despesas), contas a pagar, contas fixas e limites.
import { state, save } from './store.js';
import { dateKey, uid, parseKey, pad } from './utils.js';

import { defaultFinance } from './defaults.js';
export { defaultFinance };

export const F = () => state.finance;
export const money = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** aceita "45,90", "1.234,56", "R$ 30" ou 45.9 */
export function parseMoney(v) {
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  let s = String(v || '').replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) / 100 : 0;
}
export const cat = (id) => F().categories.find((c) => c.id === id) || F().categories.find((c) => c.id === 'fc-outros') || F().categories[0];
export const cats = (kind) => F().categories.filter((c) => !kind || c.kind === kind);
export const ym = (k) => k.slice(0, 7);
/** mês "contábil" do lançamento: pendente conta pelo vencimento */
export const entryMonth = (e) => ym(e.status === 'pendente' && e.due ? e.due : e.date);
export const isLate = (e, today = dateKey()) => e.status === 'pendente' && e.due && e.due < today;

/* Despesa fixa = um lançamento ligado a um "modelo" em F().bills, que se repete todo mês. */
export const isFixed = (e) => e.kind === 'despesa' && !!e.billId;
export const billOf = (e) => F().bills.find((b) => b.id === e.billId) || null;
/** mês a que a despesa fixa se refere (não muda se ela for paga adiantada) */
export const billMonth = (e) => e.billMonth || ym(e.due || e.date);
const dueIn = (month, day) => { const [y, m] = month.split('-').map(Number); return `${month}-${pad(Math.min(Number(day) || 1, new Date(y, m, 0).getDate()))}`; };

/** transforma um lançamento em despesa fixa: repete nos próximos meses */
export function makeFixed(e) {
  const month = entryMonth(e);
  const b = { id: uid(), desc: e.desc, amount: e.amount, cat: e.cat, day: Number((e.due || e.date).slice(8)), kind: 'despesa', active: true, start: month > thisMonth() ? month : thisMonth() };
  F().bills.push(b); e.billId = b.id; e.billMonth = month;
  save();
}
/** leva valor, nome, categoria e dia do lançamento para os próximos meses */
export function updateFixed(e) {
  const b = billOf(e); if (!b) return;
  Object.assign(b, { desc: e.desc, amount: e.amount, cat: e.cat, day: Number((e.status === 'pendente' && e.due ? e.due : `x-x-${b.day}`).split('-')[2]) });
  for (const q of F().entries) if (q.billId === b.id && q !== e && q.status === 'pendente' && billMonth(q) > billMonth(e)) {
    Object.assign(q, { desc: b.desc, amount: b.amount, cat: b.cat, due: dueIn(billMonth(q), b.day), date: dueIn(billMonth(q), b.day) });
  }
  save();
}
/** para de repetir: apaga o modelo e o que ainda estava a pagar depois deste mês */
export function stopFixed(e) {
  F().entries = F().entries.filter((q) => !(q.billId === e.billId && q !== e && q.status === 'pendente' && billMonth(q) > billMonth(e)));
  F().bills = F().bills.filter((b) => b.id !== e.billId);
  save();
}
/** apaga só a deste mês, sem ela voltar sozinha */
export function skipFixed(e) {
  const b = billOf(e); if (b) (b.skip ||= []).push(billMonth(e));
  F().entries = F().entries.filter((q) => q !== e);
  save();
}

/** cria os lançamentos das despesas fixas do mês (uma vez por mês) */
export function ensureBills(month) {
  let changed = false;
  for (const e of F().entries) if (e.billId && !e.billMonth) { e.billMonth = billMonth(e); changed = true; }
  for (const b of F().bills) {
    if (!b.active || (b.start && month < b.start) || b.skip?.includes(month)) continue;
    if (F().entries.some((e) => e.billId === b.id && billMonth(e) === month)) continue;
    const due = dueIn(month, b.day);
    F().entries.push({ id: uid(), kind: b.kind || 'despesa', amount: b.amount, date: due, due, desc: b.desc, cat: b.cat,
      status: 'pendente', note: '', billId: b.id, billMonth: month, src: 'fixa' });
    changed = true;
  }
  if (changed) save();
}

export function monthSummary(month) {
  const es = F().entries.filter((e) => entryMonth(e) === month);
  const sum = (arr) => arr.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const rec = es.filter((e) => e.kind === 'receita'), des = es.filter((e) => e.kind === 'despesa');
  const byCat = {};
  for (const e of des) byCat[e.cat] = (byCat[e.cat] || 0) + (Number(e.amount) || 0);
  return {
    entries: es, receitas: sum(rec), despesas: sum(des), saldo: sum(rec) - sum(des),
    pago: sum(des.filter((e) => e.status !== 'pendente')), aPagar: sum(des.filter((e) => e.status === 'pendente')),
    aReceber: sum(rec.filter((e) => e.status === 'pendente')), byCat,
  };
}
export const monthLabel = (month) => {
  const d = parseKey(month + '-01');
  const m = d.toLocaleString('pt-BR', { month: 'long' });
  return `${m[0].toUpperCase() + m.slice(1)} de ${d.getFullYear()}`;
};
export const shiftMonth = (month, n) => { const d = parseKey(month + '-01'); const x = new Date(d.getFullYear(), d.getMonth() + n, 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };
export const thisMonth = () => ym(dateKey());

/** adiciona lançamentos (ex.: vindos da IA), com validação básica */
export function addEntries(list, src = 'manual') {
  const ok = [];
  for (const x of list) {
    const amount = parseMoney(x.amount);
    if (!amount) continue;
    const kind = x.kind === 'receita' ? 'receita' : 'despesa';
    const c = F().categories.find((q) => q.id === x.cat && q.kind === kind) || cats(kind).slice(-1)[0];
    const date = /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : dateKey();
    const status = x.status === 'pendente' ? 'pendente' : 'pago';
    const due = status === 'pendente' ? (/^\d{4}-\d{2}-\d{2}$/.test(x.due || '') ? x.due : date) : '';
    const e = { id: uid(), kind, amount, date, desc: String(x.desc || '').trim() || c.name, cat: c.id, status, due, note: String(x.note || '').trim(), src };
    F().entries.push(e); ok.push(e);
  }
  save();
  return ok;
}
