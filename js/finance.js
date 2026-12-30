// Finanças: categorias, lançamentos (receitas e despesas), contas a pagar, contas fixas e limites.
import { state, save } from './store.js';
import { dateKey, uid, parseKey, pad, MONTHS } from './utils.js';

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

/* Parcelada = um lançamento por parcela, ligados por inst.id. inst = { id, n, of, v (valor no extrato), key (nome no extrato) } */
export const addMonths = (d, n) => dueIn(shiftMonth(ym(d), n), Number(d.slice(8)));
const sameInst = (q, i) => q.inst && q.inst.of === i.of && q.inst.key === i.key && Math.abs(q.inst.v - i.v) <= 1;
/** liga o lançamento à parcela n de "of" e lança as próximas; não repete as que já existem. Devolve quantas lançou */
export function makeInstallments(e, { n, of, v }, used = new Set()) {
  const inst = { id: uid(), n, of, v: v || e.amount, key: ruleKey(e.orig || e.desc) };
  const from = e.due || e.date, news = [], has = {};
  for (let i = n + 1; i <= of; i++) {
    has[i] = F().entries.find((q) => q !== e && !used.has(q.id) && q.inst?.n === i && sameInst(q, inst));
    if (has[i]) { used.add(has[i].id); inst.id = has[i].inst.id; }
  }
  for (let i = n + 1; i <= of; i++) if (!has[i]) {
    const due = addMonths(from, i - n), past = ym(due) < thisMonth(); // de meses que já passaram: conta como paga
    news.push({ id: uid(), kind: e.kind, amount: e.amount, date: due, due: past ? '' : due, desc: e.desc, cat: e.cat, status: past ? 'pago' : 'pendente', note: '', src: 'parcela', inst: { ...inst, n: i } });
  }
  e.inst = inst;
  F().entries.push(...news); for (const q of news) used.add(q.id);
  save();
  return news.length;
}
const nextInst = (e) => F().entries.filter((q) => e.inst && q !== e && q.inst?.id === e.inst.id && q.inst.n > e.inst.n && q.status === 'pendente');
export function updateInstallments(e) { for (const q of nextInst(e)) Object.assign(q, { desc: e.desc, amount: e.amount, cat: e.cat }); save(); }
export function dropInstallments(e) { const gone = new Set(nextInst(e)); F().entries = F().entries.filter((q) => !gone.has(q)); save(); }

/** acha a parcela no texto do banco: "Parcela 3/10", "PARC 03 de 10", "em 10x" e, na fatura, "LOJA 03/10" */
const PARC = /[-–(]?\s*\bparc(?:ela(?:s|mento|d[oa])?|\.)?\s*:?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b(?:\s*(?:sem|s\/)\s*juros)?\s*\)?/i;
const TIMES = /[-–(]?\s*\b(?:(?:parc\w*|compra)\s+(?:em\s+)?(\d{1,2})\s*x\b|(\d{1,2})\s*x\s+(?:de\b|s\/|sem\b))(?:\s*(?:sem|s\/)\s*juros)?\s*\)?/i;
const BARE = /(?<=[a-zà-ú*.)][\s(]*)\(?(\d{1,2})\/(\d{1,2})(?![/\d])\)?/i;
export function findInst(text, card = false) {
  const good = (n, of) => n >= 1 && of >= 2 && of <= 72 && n <= of;
  for (const [re, f] of [[PARC, (m) => [+m[1], +m[2]]], [TIMES, (m) => [1, +(m[1] || m[2])]], ...(card ? [[BARE, (m) => [+m[1], +m[2]]]] : [])]) {
    const m = String(text).match(re); if (!m) continue;
    const [n, of] = f(m);
    if (good(n, of)) return { n, of, rest: text.replace(m[0], ' ').replace(/\s+/g, ' ').trim() };
  }
  return null;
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

/* ---------- período: um mês, trimestre, semestre ou o ano todo ---------- */
export const MONTH_OPTS = MONTHS.map((n, i) => [pad(i + 1), n[0].toUpperCase() + n.slice(1)]);
export const PERIODS = [['ano', 'Ano todo'], ['s1', '1º semestre'], ['s2', '2º semestre'], ['t1', '1º trimestre'], ['t2', '2º trimestre'], ['t3', '3º trimestre'], ['t4', '4º trimestre']];
const SPAN = { ano: [1, 12], s1: [1, 6], s2: [7, 12], t1: [1, 3], t2: [4, 6], t3: [7, 9], t4: [10, 12] };
/** meses ("2026-01"…) de um período; per = chave de PERIODS ou "01" a "12" */
export function periodMonths(year, per) {
  const [a, b] = SPAN[per] || [Number(per), Number(per)];
  return Array.from({ length: b - a + 1 }, (_, i) => `${year}-${pad(a + i)}`);
}
export const periodLabel = (year, per) => (SPAN[per] ? `${year} · ${PERIODS.find(([k]) => k === per)[1]}` : monthLabel(`${year}-${per}`));
/** anos que têm lançamento, mais o atual e o próximo */
export function years() {
  const now = Number(dateKey().slice(0, 4)), l = F().entries.map((e) => Number(entryMonth(e).slice(0, 4))).filter((y) => y > 1990 && y < 2100);
  const a = Math.min(now, ...l), b = Math.max(now + 1, ...l);
  return Array.from({ length: b - a + 1 }, (_, i) => String(b - i));
}

/** soma de um mês ("2026-12") ou de vários (lista de meses) */
export function monthSummary(month) {
  const set = new Set([].concat(month));
  const es = F().entries.filter((e) => set.has(entryMonth(e)));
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

/* ---------- o seu jeito: texto do banco → nome e categoria que você escolheu ---------- */
export const titleCase = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
const HEAD = /^(?:(?:transfer[eê]ncia|pix|ted|doc)(?:\s+(?:enviad[oa]|recebid[oa]|transf|pel[oa]|via|de|por|pix|ted|doc))*|compra\s+(?:no|com|de|em)?\s*(?:cart[aã]o\s*(?:de)?\s*)?(?:d[eé]bito|cr[eé]dito)(?:\s+via\s+\w+)?|pagamento\s+de\s+boleto(?:\s+efetuado)?|pagamento\s+efetuado|boleto\s+pago|pay|pag\*)(?=[\s:–-]|$)\s*[-–:]*\s*/i;
/** separa "Transferência enviada pelo Pix - FULANA - •••.123 - BANCO" em tipo e nome */
function splitBank(orig) {
  const clean = String(orig || '').replace(PARC, ' ').replace(TIMES, ' ').replace(/(\S)\s*[-–(]?\s*\bparcelad[oa]\)?\s*$/i, '$1').replace(/\s*\(?[a-z]?\d{1,2}\/\d{1,2}\)?\s*$/i, '').replace(/\s+/g, ' ').trim();
  const t = clean || String(orig || ''), h = (t.match(HEAD) || [''])[0];
  const who = t.slice(h.length).split(/\s[-–](?:\s|$)|\s•|\s\d{2,3}\.\d{3}/)[0].trim();
  return /[a-zà-ú]{3}/i.test(who) ? { h, who } : { h: '', who: t };
}
/** nome curto e legível a partir do texto do banco (o original fica em orig) */
export function niceDesc(orig) {
  const { h, who } = splitBank(orig);
  const pix = /pix/i.test(h), tr = pix || /transf|ted|doc/i.test(h), rec = /recebid/i.test(h);
  return `${tr ? `${pix ? 'Pix' : 'Transferência'}${rec ? (pix ? ' recebido' : ' recebida') : ''} – ` : ''}${titleCase(who.slice(0, 40).trim())}`;
}
const COMMON = /^(pix|ted|doc|transf|compra|pagamento|pagto|transferencia|enviad[oa]|recebid[oa]|debito|credito|cartao|boleto|efetuad[oa]|pelo|pela|via|de|do|da|no|na|em|com|conta|movimentacao|qr|code|elo|visa|mastercard)$/;
/** chave igual em PDF, OFX e CSV: só o nome, sem números */
export const ruleKey = (orig = '') => splitBank(orig).who.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9*•]+/).filter((w) => w && !/[\d*•]/.test(w)).join(' ');
/** só dá para aprender se o texto tiver algum nome além de "pix enviado" */
export const canLearn = (orig) => ruleKey(orig).split(' ').some((w) => w.length > 2 && !COMMON.test(w));
const ruleId = (x) => `${x.kind}|${ruleKey(x.orig)}`;
export const ruleFor = (x) => { const r = canLearn(x.orig) && (F().rules ||= {})[ruleId(x)]; return r && F().categories.some((c) => c.id === r.cat) ? r : null; };
export const learn = (x) => { if (canLearn(x.orig)) (F().rules ||= {})[ruleId(x)] = { desc: x.desc, cat: x.cat }; };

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
    if (x.orig) { e.orig = x.orig; e.bank = x.bank; }
    F().entries.push(e); ok.push(e);
  }
  save();
  return ok;
}
