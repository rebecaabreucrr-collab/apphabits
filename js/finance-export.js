// Finanças → Exportar: análise em PDF, planilha (CSV, abre no Excel) e a volta da planilha para o app.
import { state, save } from './store.js';
import { uid, dateKey } from './utils.js';
import { F, money, parseMoney, cat, cats, entryMonth, monthSummary, monthLabel, periodMonths, periodLabel, isFixed, billOf, ruleKey, thisMonth } from './finance.js';
import { I, totals, position, rateLabel } from './invest.js';
import { PDF } from './pdf.js';

export const SLICE_HEX = ['#8f7bd8', '#e8915f', '#3f8fd0', '#d6a52f', '#3a9c7c', '#ee94b8'];
const br = (k) => (k ? k.split('-').reverse().join('/') : '');
const inPeriod = (year, per) => { const set = new Set(periodMonths(year, per)); return F().entries.filter((e) => set.has(entryMonth(e))).sort((a, b) => a.date.localeCompare(b.date)); };
const fileName = (year, per, ext) => `financas-${year}-${/^\d/.test(per) ? per : per === 'ano' ? 'ano-todo' : per}.${ext}`;

/** entrega o arquivo: no celular abre o "Compartilhar" (dá para salvar em Arquivos); no PC baixa */
export async function giveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- planilha ---------- */
const HEAD = ['Data', 'Descrição', 'Categoria', 'Tipo', 'Valor', 'Situação', 'Vencimento', 'Fixa', 'Parcela', 'Observação', 'Código'];
// texto que começa com = + - @ viraria fórmula no Excel: ganha um apóstrofo (que sai na volta)
const safe = (s) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return /^[=+\-@]/.test(t) ? `'${t}` : t; };
const unsafe = (s) => String(s ?? '').trim().replace(/^'(?=[=+\-@])/, '');
const q = (s) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export function toCSV(list) {
  const rows = list.map((e) => [br(e.date), safe(e.desc), safe(cat(e.cat).name), e.kind === 'receita' ? 'Receita' : 'Despesa', e.amount.toFixed(2).replace('.', ','),
    e.status === 'pendente' ? 'Pendente' : 'Pago', br(e.due), isFixed(e) ? 'Sim' : '', e.inst ? `${e.inst.n} de ${e.inst.of}` : '', safe(e.note), e.id]);
  return `\ufeff${[HEAD, ...rows].map((r) => r.map(q).join(';')).join('\r\n')}\r\n`;
}
export const exportSheet = (year, per) => giveFile(new Blob([toCSV(inPeriod(year, per))], { type: 'text/csv;charset=utf-8' }), fileName(year, per, 'csv'));

function parseRows(text) {
  const sep = text.split('\n')[0].includes(';') ? ';' : ','; const rows = []; let row = [], cur = '', on = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (on) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else on = false; } else cur += c; }
    else if (c === '"') on = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const toKey = (s) => {
  const t = String(s || '').trim(); let y, m, d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) [y, m, d] = t.split('-'); else { const p = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/); if (!p) return ''; [, d, m, y] = p; if (y.length === 2) y = `20${y}`; }
  const x = new Date(+y, +m - 1, +d); return x.getMonth() === +m - 1 && x.getDate() === +d ? dateKey(x) : '';
};
/** lê uma planilha com colunas Data, Descrição, Categoria, Tipo e Valor. null = não é desse tipo (ex.: extrato do banco) */
export function readSheet(text) {
  const rows = parseRows(String(text).replace(/^\ufeff/, '')); if (rows.length < 2) return null;
  const at = Object.fromEntries(rows[0].map((h, i) => [norm(h), i]));
  if (['data', 'descricao', 'categoria', 'tipo', 'valor'].some((k) => at[k] === undefined)) return null;
  // extrato de banco também pode ter essas colunas, mas o Tipo dele não é Receita/Despesa
  if (rows.slice(1).some((r) => norm(r[at.tipo]) && !/^(receita|despesa)/.test(norm(r[at.tipo])))) return null;
  const has = new Set(F().entries.map((e) => e.id)); const left = new Map();
  const sig = (e) => `${e.kind}|${e.date}|${Math.round(e.amount * 100)}|${norm(e.desc)}`;
  for (const e of F().entries) left.set(sig(e), (left.get(sig(e)) || 0) + 1);
  const news = [], out = { news, same: 0, bad: 0 };
  for (const r of rows.slice(1)) {
    const g = (k) => (at[k] === undefined ? '' : unsafe(r[at[k]]));
    const date = toKey(g('data')), amount = parseMoney(g('valor'));
    if (!date || !amount) { out.bad++; continue; }
    const kind = norm(g('tipo')).startsWith('receita') ? 'receita' : 'despesa', status = norm(g('situacao')).startsWith('pend') ? 'pendente' : 'pago';
    const inst = g('parcela').match(/^(\d{1,2}) de (\d{1,2})$/);
    const x = { id: g('codigo'), kind, amount, date, desc: g('descricao') || g('categoria'), catName: g('categoria'), status, due: status === 'pendente' ? toKey(g('vencimento')) || date : '', note: g('observacao'), fixa: norm(g('fixa')) === 'sim', inst: inst ? { n: +inst[1], of: +inst[2] } : null };
    const s = sig(x);
    if ((x.id && has.has(x.id)) || left.get(s) > 0) { if (!(x.id && has.has(x.id))) left.set(s, left.get(s) - 1); out.same++; continue; }
    if (x.id) has.add(x.id);
    news.push(x);
  }
  return out;
}
export function importSheet(news) {
  const insts = {};
  for (const x of news) {
    let c = cats(x.kind).find((q2) => norm(q2.name) === norm(x.catName));
    if (!c && x.catName) { c = { id: uid(), name: x.catName, icon: x.kind === 'receita' ? '💵' : '📦', color: 'violet', kind: x.kind, limit: 0 }; F().categories.push(c); }
    const e = { id: x.id || uid(), kind: x.kind, amount: x.amount, date: x.date, desc: x.desc, cat: (c || cats(x.kind).at(-1)).id, status: x.status, due: x.due, note: x.note, src: 'planilha' };
    if (x.inst && x.inst.n >= 1 && x.inst.n <= x.inst.of) { const k = `${norm(x.desc)}|${x.inst.of}|${x.amount}`; e.inst = { id: (insts[k] ||= uid()), ...x.inst, v: x.amount, key: ruleKey(x.desc) }; }
    F().entries.push(e); x.e = e;
  }
  // fixa: junta com a que já repete ou, se ainda estava valendo, volta a repetir
  for (const x of news.filter((n) => n.fixa && n.kind === 'despesa').sort((a, b) => b.date.localeCompare(a.date))) {
    const e = x.e, m = entryMonth(e); let b = F().bills.find((q2) => norm(q2.desc) === norm(e.desc));
    if (!b && m >= thisMonth()) { b = { id: uid(), desc: e.desc, amount: e.amount, cat: e.cat, day: Number((e.due || e.date).slice(8)), kind: 'despesa', active: true, start: thisMonth() }; F().bills.push(b); }
    if (b && !F().entries.some((q2) => q2 !== e && billOf(q2) === b && (q2.billMonth || entryMonth(q2)) === m)) { e.billId = b.id; e.billMonth = m; }
  }
  save();
  return news.length;
}

/* ---------- análise em PDF ---------- */
export function buildPDF(year, per) {
  const months = periodMonths(year, per), s = monthSummary(months), d = new PDF();
  const L = 40, R = 555, INK = '#1f1724', MUT = '#6f6475', LINE = '#e6dfe8'; let y = 52;
  const need = (h) => { if (y + h > 800) { d.page(); y = 52; return true; } return false; };
  const title = (t) => { need(60); y += 14; d.text(t, L, y, { size: 13, bold: true }); y += 14; };
  d.text('Minhas Finanças', L, y, { size: 21, bold: true }); y += 19;
  d.text(`${periodLabel(year, per)}${state.profile.name ? `  •  ${state.profile.name}` : ''}  •  gerado em ${br(dateKey())}`, L, y, { size: 10.5, color: MUT }); y += 16;
  // resumo
  const bx = (R - L - 30) / 4; const idx = s.receitas ? `${Math.round((s.saldo / s.receitas) * 100)}%` : '–';
  [['Entrou', money(s.receitas), s.aReceber ? `${money(s.aReceber)} a receber` : '', '#e6f6ee'], ['Saiu', money(s.despesas), s.aPagar ? `${money(s.aPagar)} a pagar` : '', '#fdeaf1'], [s.saldo < 0 ? 'Faltou' : 'Sobrou', money(s.saldo), '', '#e8f2fd'], ['Índice de poupança', idx, 'do que entrou', '#fdf6dc']].forEach(([l, v, sub, c], i) => {
    const x = L + i * (bx + 10); d.rect(x, y, bx, 56, c); d.text(l, x + 9, y + 16, { size: 9, color: MUT }); d.text(v, x + 9, y + 33, { size: 13, bold: true, max: bx - 16 }); if (sub) d.text(sub, x + 9, y + 47, { size: 7.5, color: MUT, max: bx - 16 });
  });
  y += 66;
  // despesas por categoria
  const list = cats('despesa').map((c, i) => ({ name: c.name, v: s.byCat[c.id] || 0, i })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const tint = (hex, k) => (k ? `#${[1, 3, 5].map((p) => Math.round(parseInt(hex.slice(p, p + 2), 16) * (1 - 0.4) + 255 * 0.4).toString(16).padStart(2, '0')).join('')}` : hex);
  if (list.length) {
    title('Para onde foi o dinheiro'); need(Math.max(150, Math.min(list.length, 12) * 16 + 10)); const top = y;
    const parts = list.map((x) => ({ v: x.v, color: x.i < 12 ? tint(SLICE_HEX[x.i % 6], x.i > 5) : '#b9b0bd' }));
    d.ring(L + 68, top + 72, 64, 24, parts); d.text('Total', L + 68, top + 68, { size: 8, color: MUT, align: 'center' }); d.text(money(s.despesas), L + 68, top + 80, { size: 8.5, bold: true, align: 'center' });
    y = top + 8; let X = 200;
    list.forEach((x, i) => {
      if (need(18)) X = L;
      d.rect(X, y - 1, 9, 9, parts[i].color); d.text(x.name, X + 15, y + 7, { max: 195 });
      d.text(`${((x.v / s.despesas) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`, 455, y + 7, { size: 9, color: MUT, align: 'right' }); d.text(money(x.v), R, y + 7, { bold: true, align: 'right' }); y += 16;
    });
    if (X === 200) y = Math.max(y, top + 148);
  }
  // mês a mês
  const ms = months.map((m) => ({ m, ...monthSummary(m) }));
  if (ms.length > 1 && s.entries.length) {
    title('Mês a mês'); need(120 + ms.length * 15); const max = Math.max(1, ...ms.flatMap((x) => [x.receitas, x.despesas])), w = (R - L) / ms.length;
    ms.forEach((x, i) => { const cx = L + w * i + w / 2, bw = Math.min(14, w / 3); const a = (x.receitas / max) * 80, b = (x.despesas / max) * 80; if (a) d.rect(cx - bw - 1, y + 82 - a, bw, a, '#3a9c7c'); if (b) d.rect(cx + 1, y + 82 - b, bw, b, '#ee94b8'); d.text(monthLabel(x.m).slice(0, 3), cx, y + 94, { size: 8, color: MUT, align: 'center' }); });
    d.line(L, y + 82, R, y + 82, LINE); d.rect(L, y + 101, 8, 8, '#3a9c7c'); d.text('Entrou', L + 12, y + 108, { size: 8.5, color: MUT }); d.rect(L + 55, y + 101, 8, 8, '#ee94b8'); d.text('Saiu', L + 67, y + 108, { size: 8.5, color: MUT }); y += 126;
    const C = [L, 290, 425, R]; ['Mês', 'Entrou', 'Saiu', 'Sobrou'].forEach((t, i) => d.text(t, C[i], y, { size: 8.5, bold: true, color: MUT, align: i ? 'right' : 'left' })); y += 5;
    for (const x of ms) { d.line(L, y, R, y, LINE); y += 11; d.text(monthLabel(x.m), C[0], y, { size: 9.5 }); [x.receitas, x.despesas, x.saldo].forEach((v, i) => d.text(money(v), C[i + 1], y, { size: 9.5, align: 'right', color: i === 2 && v < 0 ? '#b4235a' : INK })); y += 4; }
    y += 6;
  }
  // poupança
  if (I().items.length) {
    const t = totals(); title('Poupança e investimentos (hoje)');
    for (const it of I().items) { need(18); const p = position(it); d.line(L, y, R, y, LINE); y += 12; d.text(`${it.name}${it.inst ? ` • ${it.inst}` : ''} (${rateLabel(it)})`, L, y, { size: 9.5, max: 330 }); d.text(`rendeu ${money(p.gain)}`, 455, y, { size: 8.5, color: MUT, align: 'right' }); d.text(money(p.gross), R, y, { size: 9.5, bold: true, align: 'right' }); y += 5; }
    need(20); d.line(L, y, R, y, LINE); y += 13; d.text('Total guardado', L, y, { bold: true }); d.text(money(t.gross), R, y, { bold: true, align: 'right' }); y += 8;
  }
  // todas as movimentações
  const es = inPeriod(year, per);
  if (es.length) {
    const head = () => { ['Data', 'Descrição', 'Categoria', 'Valor'].forEach((h, i) => d.text(h, [L, 92, 330, R][i], y, { size: 8.5, bold: true, color: MUT, align: i === 3 ? 'right' : 'left' })); y += 5; };
    title(`Movimentações (${es.length})`); head();
    for (const e of es) {
      if (need(17)) head();
      d.line(L, y, R, y, LINE); y += 11; d.text(br(e.date).slice(0, 5) + br(e.date).slice(5).replace('/20', '/'), L, y, { size: 9 });
      d.text(`${e.desc}${e.inst ? ` (${e.inst.n}/${e.inst.of})` : ''}`, 92, y, { size: 9, max: 230 }); d.text(`${cat(e.cat).name}${e.status === 'pendente' ? (e.kind === 'receita' ? ' • a receber' : ' • a pagar') : ''}`, 330, y, { size: 8.5, color: MUT, max: 140 });
      d.text(`${e.kind === 'receita' ? '+' : '-'} ${money(e.amount)}`, R, y, { size: 9, align: 'right', color: e.kind === 'receita' ? '#22755b' : INK }); y += 4;
    }
  }
  if (!s.entries.length) { y += 10; d.text('Nenhum lançamento neste período.', L, y, { color: MUT }); }
  d.pages.forEach((ops, i) => { d.ops = ops; d.text(`Página ${i + 1} de ${d.pages.length}`, R, 824, { size: 8, color: MUT, align: 'right' }); });
  return d.blob();
}
export const exportPDF = (year, per) => giveFile(buildPDF(year, per), fileName(year, per, 'pdf'));
