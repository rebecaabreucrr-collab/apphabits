// Finanças → Poupança: o que já tem guardado, rendimento, IR, movimentos, projeção e taxas do mercado.
import { save } from './store.js';
import { esc, dateKey, uid, diffDays } from './utils.js';
import { A, C, ui, sheet, rerender, toast, opt, fold, confirmSheet } from './ui.js';
import { money, parseMoney, monthLabel, shiftMonth, thisMonth } from './finance.js';
import { I, TYPES, INDEXES, rates, setRates, annual, rateLabel, position, totals, gainSince, nextIr, irRate, iofRate, project } from './invest.js';
import { trashBtn } from './drag.js';

const pct = (n, d = 2) => `${(Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: d })}%`;
const dmy = (k) => k.split('-').reverse().join('/');
const num = (v) => { const n = Number(String(v ?? '').replace('%', '').trim().replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const dec = (n) => String(n ?? '').replace('.', ',');
const byId = (id) => I().items.find((x) => x.id === id);
const firstDate = (it) => it.moves.reduce((a, m) => (m.date < a ? m.date : a), '9999');
const monthStart = () => { const d = new Date(); return dateKey(new Date(d.getFullYear(), d.getMonth(), 0)); }; // último dia do mês passado

/* ---------- gráficos: guardado + rendimento empilhados ---------- */
const colText = (x) => `<b>${esc(x.full)}</b><span>Guardado ${money(x.principal)}</span><span>Rendimento ${money(x.gross - x.principal)}</span><span>Total ${money(x.gross)}</span>${x.net !== undefined ? `<span>Líquido (já sem IR) ${money(x.net)}</span>` : ''}`;
function columns(list, sel) {
  const max = Math.max(1, ...list.map((x) => x.gross)); const h = (v) => Math.max(0, (v / max) * 100);
  return `<div class="iv-cols" style="grid-template-columns:repeat(${list.length},1fr)">${list.map((x, i) => { const base = Math.min(x.principal, x.gross); return `<button type="button" class="${i === sel ? 'on' : ''}" data-act="ivCol" data-bars="${esc(colText(x))}" aria-label="${esc(`${x.full}: total ${money(x.gross)}`)}">
    <span class="iv-col"><i class="gain" style="height:${h(x.gross - base)}%"></i><i class="base" style="height:${h(base)}%"></i></span><small>${x.label}</small></button>`; }).join('')}</div>
    <div class="fx-legend"><span><i class="base"></i>Guardado</span><span><i class="gain"></i>Rendimento</span></div>
    <p class="fx-tip" aria-live="polite">${colText(list[sel])}</p>`;
}
A.ivCol = (el) => { el.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); el.closest('.card').querySelector('.fx-tip').innerHTML = el.dataset.bars; };
function history() {
  const today = dateKey(), first = I().items.map(firstDate).sort()[0];
  const list = Array.from({ length: 12 }, (_, i) => shiftMonth(thisMonth(), i - 11)).filter((m) => m >= first.slice(0, 7))
    .map((m) => { const [y, mm] = m.split('-').map(Number); const end = dateKey(new Date(y, mm, 0)); const { gross, principal } = totals(end < today ? end : today); return { label: monthLabel(m).slice(0, 3), full: monthLabel(m), gross, principal }; });
  return list.length < 2 ? '' : fold('iv-hist', 'Como está crescendo', 'mês a mês', columns(list, list.length - 1));
}
function projection() {
  const S = I().sim, target = byId(S.id) || I().items[0];
  const list = [[0, 'Hoje', 'Hoje'], [6, '6 m', 'Daqui a 6 meses'], [12, '1 ano', 'Daqui a 1 ano'], [24, '2 a', 'Daqui a 2 anos'], [36, '3 a', 'Daqui a 3 anos'], [60, '5 a', 'Daqui a 5 anos']].map(([n, label, full]) => ({ label, full, ...project(n, S.monthly, target.id) }));
  return fold('iv-proj', 'Quanto vai virar', `em 1 ano, ${money(list[2].gross)}`, `<div class="row gap iv-sim"><label class="field grow"><span>Se eu guardar por mês</span><input inputmode="decimal" value="${S.monthly ? dec(S.monthly) : ''}" placeholder="R$ 0,00" data-change="ivSim"></label>
      ${I().items.length > 1 ? `<label class="field grow"><span>Em qual</span><select data-change="ivSimId">${I().items.map((x) => opt(x.id, x.name, target.id)).join('')}</select></label>` : ''}</div>
    ${columns(list, 2)}<small class="muted">Estimativa com as taxas de hoje. Elas mudam com o tempo.</small>`);
}
C.ivSim = (el) => { I().sim.monthly = parseMoney(el.value); save(); rerender(); };
C.ivSimId = (el) => { I().sim.id = el.value; save(); rerender(); };

/* ---------- tela ---------- */
/** linha enxuta: o resto (IR, líquido, vencimento, % do total) está ao tocar */
function card(it) {
  const p = position(it), t = TYPES[it.type];
  return `<li class="iv-item" data-act="ivOpen" data-id="${it.id}" role="button" tabindex="0"><span class="t-icon bg-soft-${t.color}">${t.icon}</span>
    <div class="grow"><b>${esc(it.name)}</b><small>${esc([it.inst, rateLabel(it)].filter(Boolean).join(' · '))}</small></div>
    <div class="fin-amt"><b>${money(p.gross)}</b><small class="${p.gain < 0 ? 'late-txt' : 'iv-up'}">${p.gain < 0 ? '−' : '+'} ${money(Math.abs(p.gain))}</small></div></li>`;
}
const ratesCard = () => { const r = rates(); return fold('iv-rates', 'Taxas usadas', `Selic ${pct(r.selic)} · CDI ${pct(r.cdi)}`, `<div class="iv-rates"><div><small>Selic</small><b>${pct(r.selic)}</b><small>ao ano</small></div><div><small>CDI</small><b>${pct(r.cdi)}</b><small>ao ano</small></div><div><small>IPCA</small><b>${pct(r.ipca)}</b><small>12 meses</small></div><div><small>Poupança</small><b>${pct(r.poup)}</b><small>ao mês</small></div></div>
  <div class="row gap"><button class="btn small ghost grow" data-act="ivFetch">🔄 Buscar atuais</button><button class="btn small ghost grow" data-act="ivRates">Alterar</button></div>
  <small class="muted">${I().ratesOn ? `Atualizadas em ${dmy(I().ratesOn)}. ` : 'Valores de dezembro de 2026. '}Mudar a taxa vale daqui para frente; o que já rendeu não muda.</small>`); };

export function tabInvest() {
  const items = I().items;
  if (!items.length) return `<section class="card iv-empty"><span class="empty-icon">🐷</span><h3>Coloque aqui o que você já tem guardado</h3>
      <p class="muted">Poupança, CDB, caixinha, Tesouro, LCI… O app calcula quanto rende e desconta o IR. Nada daqui entra nas suas receitas e despesas.</p>
      <button class="btn primary block" data-act="ivLaunch">+ Lançar</button></section>${ratesCard()}`;
  const t = totals(), tax = t.ir + t.iof;
  return `<button class="btn primary block iv-add" data-act="ivLaunch">+ Lançar</button>
  <section class="card iv-total"><small>Tenho hoje</small><b>${money(t.gross)}</b>
    <div class="iv-line"><small>Investido <b>${money(t.principal)}</b></small><small>Rendeu <b class="${t.gain < 0 ? 'late-txt' : 'iv-up'}">${money(t.gain)}</b></small><small>${tax > 0.004 ? 'Já sem imposto' : 'Sem imposto'} <b>${money(t.net)}</b></small></div></section>
  <section class="card"><ul class="mini-list iv-items">${items.map(card).join('')}</ul></section>
  ${history()}${projection()}${ratesCard()}
  <p class="small muted">Não muda suas receitas e despesas. Valores estimados.</p>`;
}
/** cartão pequeno na Visão geral */
export function investCard() {
  if (!I().items.length) return '';
  const t = totals();
  return `<button class="card fx-due" data-act="finTab" data-t="poup"><span class="t-icon bg-soft-violet">🐷</span><span class="grow"><b>${money(t.gross)} guardados</b><small>rendeu ${money(t.gain)} · não entra nas contas do mês</small></span><span class="t-go">›</span></button>`;
}

/* ---------- lançar / editar: um formulário só ---------- */
const whichField = (sel) => `<label class="field"><span>Em qual investimento</span><select name="iv">${I().items.map((x) => opt(x.id, x.inst ? `${x.name} · ${x.inst}` : x.name, sel)).join('')}${opt('novo', '+ Novo investimento', sel)}</select></label>`;
function itemSheet(it) {
  const isNew = !it, first = TYPES.cdb;
  const x = it || { name: '', type: 'cdb', inst: '', index: first.index, rate: first.rate, ir: first.ir, irPct: 15, end: '', note: '' };
  sheet(isNew ? 'Lançar' : 'Editar investimento', `<form class="form">${isNew && I().items.length ? whichField('novo') : ''}
    <label class="field"><span>Tipo</span><select name="type">${Object.entries(TYPES).map(([k, t]) => opt(k, t.label, x.type)).join('')}</select></label>
    <div class="row gap"><label class="field grow"><span>Nome (opcional)</span><input name="name" value="${esc(x.name)}" placeholder="Ex.: Reserva"></label>
      <label class="field grow"><span>Banco (opcional)</span><input name="inst" value="${esc(x.inst || '')}" placeholder="Ex.: Nubank"></label></div>
    ${isNew ? `<div class="row gap"><label class="field grow"><span>Valor investido (R$)</span><input name="p" inputmode="decimal" placeholder="0,00"></label>
      <label class="field grow"><span>Quanto tem hoje (R$)</span><input name="v" inputmode="decimal" placeholder="opcional"></label></div>
    <label class="field"><span>Data em que investiu</span><input type="date" name="since" value="${dateKey()}" max="${dateKey()}"></label>
    <small class="muted" id="iv-gain"></small>` : ''}
    <div class="row gap"><label class="field grow"><span>Como rende</span><select name="index">${Object.entries(INDEXES).map(([k, l]) => opt(k, l, x.index)).join('')}</select></label>
      <label class="field iv-rate" id="iv-rate"><span>Quanto (%)</span><input name="rate" inputmode="decimal" value="${dec(x.rate)}"></label></div>
    <small id="iv-year" class="iv-up"></small>
    <details class="iv-more"><summary>Imposto, vencimento e observação</summary>
    <div class="row gap"><label class="field grow"><span>Imposto de renda</span><select name="ir">${opt('auto', 'Regressivo (22,5% a 15%)', x.ir)}${opt('isento', 'Isento', x.ir)}${opt('fixo', 'Porcentagem fixa', x.ir)}</select></label>
      <label class="field iv-rate" id="iv-irpct"><span>IR (%)</span><input name="irPct" inputmode="decimal" value="${dec(x.irPct ?? 15)}"></label></div>
    <label class="field"><span>Vencimento (opcional)</span><input type="date" name="end" value="${x.end || ''}"></label>
    <label class="field"><span>Observação</span><input name="note" value="${esc(x.note || '')}"></label></details>
    <button class="btn primary block">${isNew ? 'Lançar' : 'Salvar'}</button>
    ${isNew ? '' : '<button type="button" class="btn danger-ghost block" id="iv-del">Excluir investimento</button>'}</form>`, {
    onMount: (root) => {
      const f = root.querySelector('form').elements;
      const sync = () => {
        root.querySelector('#iv-rate').hidden = ['poup', 'manual'].includes(f.index.value);
        root.querySelector('#iv-irpct').hidden = f.ir.value !== 'fixo';
        const y = annual({ index: f.index.value, rate: num(f.rate.value) }) * 100;
        root.querySelector('#iv-year').textContent = f.index.value === 'manual' ? 'Você atualiza o saldo quando quiser.' : `Hoje isso dá cerca de ${pct(y)} ao ano, antes do IR.`;
        if (isNew) { const p = parseMoney(f.p.value), v = parseMoney(f.v.value); root.querySelector('#iv-gain').textContent = p && v ? `Já rendeu ${money(v - p)}.` : 'Se já tinha guardado antes, coloque quanto tem hoje. Se deixar vazio, o app calcula pela data.'; }
      };
      f.type.addEventListener('change', () => { const t = TYPES[f.type.value]; f.index.value = t.index; f.rate.value = dec(t.rate); f.ir.value = t.ir; f.irPct.value = dec(t.irPct ?? 15); sync(); });
      root.addEventListener('input', sync); root.addEventListener('change', sync); sync();
      f.iv?.addEventListener('change', () => { if (f.iv.value !== 'novo') A.ivMove({ dataset: { id: f.iv.value, k: 'aporte', pick: '1' } }); });
      root.querySelector('#iv-del')?.addEventListener('click', () => confirmSheet('Excluir investimento?', `"${it.name}" e o histórico dele serão apagados.`, 'Excluir', () => { I().items = I().items.filter((q) => q !== it); save(); }));
    },
    onSubmit: (fd) => {
      const type = fd.get('type'), today = dateKey();
      const data = { type, name: fd.get('name').trim() || TYPES[type].label, inst: fd.get('inst').trim(), index: fd.get('index'), rate: num(fd.get('rate')), ir: fd.get('ir'), irPct: num(fd.get('irPct')), end: fd.get('end') || '', note: fd.get('note').trim() };
      if (isNew) {
        const since = fd.get('since') || today, now = parseMoney(fd.get('v')), p = parseMoney(fd.get('p')) || now, v = now || p;
        if (!p) { toast('Coloque o valor investido'); return false; }
        if (since > today) { toast('A data não pode ser no futuro'); return false; }
        // lançou só o valor investido: o app calcula o rendimento desde a data
        const move = !now ? { id: uid(), kind: 'aporte', date: since, v: p, note: '' } : { id: uid(), kind: 'inicial', date: today, since, v, p };
        const item = { id: uid(), ...data, moves: [move] };
        I().items.push(item); ui.ivLast = item.id;
        save(); toast('Lançado 💜'); return undefined;
      }
      // taxa nova vale daqui para frente: guarda a anterior para o que já rendeu
      if ((data.index !== it.index || data.rate !== it.rate) && firstDate(it) < today && it.past?.at(-1)?.until !== today) (it.past ||= []).push({ until: today, index: it.index, rate: it.rate });
      Object.assign(it, data); save(); toast('Salvo'); return undefined;
    },
  });
}
A.ivEdit = (el) => itemSheet(byId(el.dataset.id));

/* ---------- detalhe ---------- */
const KIND = { inicial: ['Já tinha', '+'], aporte: ['Guardei', '+'], resgate: ['Resgatei', '−'], ajuste: ['Saldo atualizado', '='] };
function detail(it) {
  const p = position(it), today = dateKey(), old = p.lots[0], nx = old && nextIr(it, old);
  const line = (l, v, c = '') => `<div><span>${l}</span><b class="${c}">${v}</b></div>`;
  sheet(it.name, `<div class="iv-detail">
    <div class="iv-big"><small>Saldo hoje</small><b>${money(p.gross)}</b><small>${rateLabel(it)}${it.inst ? ` · ${esc(it.inst)}` : ''}</small></div>
    <div class="iv-sum">${line('Valor investido', money(p.principal))}${line('Rendimento', `${money(p.gain)}${p.principal ? ` (${pct((p.gain / p.principal) * 100)})` : ''}`, p.gain < 0 ? 'late-txt' : 'iv-up')}
      ${line('Rendeu neste mês', money(gainSince(it, monthStart())))}${it.index !== 'manual' ? line('Rende por ano, cerca de', pct(annual(it) * 100)) : ''}${line('Parte do que tenho guardado', pct((p.gross / (totals().gross || 1)) * 100, 0))}
      ${it.ir === 'isento' ? line('Imposto de renda', 'isento') : line(`Imposto de renda${it.ir === 'fixo' ? ` (${pct(it.irPct)})` : ''}`, `− ${money(p.ir)}`)}${p.iof > 0.004 ? line('IOF (menos de 30 dias)', `− ${money(p.iof)}`) : ''}${line('Você recebe se resgatar hoje', money(p.net), 'iv-net')}
      ${p.paid.ir + p.paid.iof > 0.004 ? line('Imposto já pago em resgates', money(p.paid.ir + p.paid.iof)) : ''}</div>
    ${nx && p.gross ? `<p class="small muted">IR do dinheiro mais antigo: ${pct(irRate(diffDays(old.since, today)))}. Cai para <b>${pct(nx.rate)}</b> em ${dmy(nx.date)}.</p>` : ''}
    ${it.end ? `<p class="small muted">${it.end <= today ? 'Venceu' : 'Vence'} em ${dmy(it.end)}.${it.end <= today ? ' Parou de render nessa data.' : ''}</p>` : ''}${it.note ? `<p class="note">${esc(it.note)}</p>` : ''}
    <div class="iv-btns"><button class="btn primary" data-act="ivMove" data-id="${it.id}" data-k="aporte">+ Guardar</button><button class="btn ghost" data-act="ivMove" data-id="${it.id}" data-k="resgate">− Resgatar</button>
      <button class="btn ghost" data-act="ivMove" data-id="${it.id}" data-k="ajuste">🔄 Atualizar saldo</button><button class="btn ghost" data-act="ivEdit" data-id="${it.id}">✎ Editar</button></div>
    ${it.ir === 'auto' && p.lots.length > 1 ? `<details class="iv-lots"><summary>IR de cada valor guardado</summary><table class="fin-table"><thead><tr><th>Desde</th><th>Valor hoje</th><th>IR</th></tr></thead><tbody>${p.lots.map((l) => { const d = diffDays(l.since, today); return `<tr><td>${dmy(l.since)}</td><td>${money(l.v)}</td><td>${pct(irRate(d))}${iofRate(d) ? ' + IOF' : ''}</td></tr>`; }).join('')}</tbody></table></details>` : ''}
    <h4>Histórico</h4><ul class="mini-list">${[...it.moves].map((m, i) => ({ m, i })).sort((a, b) => b.m.date.localeCompare(a.m.date) || b.i - a.i).map(({ m }) => { const tx = p.taxes[m.id]; const [l, sg] = KIND[m.kind]; return `<li><div class="grow"><b>${l}</b><small>${dmy(m.date)}${m.kind === 'inicial' && m.since !== m.date ? ` · desde ${dmy(m.since)}` : ''}${tx && tx.ir + tx.iof > 0.004 ? ` · imposto ${money(tx.ir + tx.iof)}` : ''}${m.note ? ` · ${esc(m.note)}` : ''}</small></div>
      <b>${sg} ${money(m.v)}</b>${m.kind === 'inicial' ? '' : trashBtn('ivMoveDel', `data-id="${it.id}" data-m="${m.id}"`, 'Apagar movimento')}</li>`; }).join('')}</ul></div>`);
}
A.ivOpen = (el) => detail(byId(el.dataset.id));
A.ivMoveDel = (el) => {
  const it = byId(el.dataset.id), m = it.moves.find((x) => x.id === el.dataset.m);
  confirmSheet('Apagar movimento?', `${KIND[m.kind][0]} ${money(m.v)} em ${dmy(m.date)}. O saldo será recalculado.`, 'Apagar', () => { it.moves = it.moves.filter((x) => x !== m); save(); setTimeout(() => detail(it)); });
};
/** Lançar: começa no último investimento usado; dentro dá para escolher outro ou um novo */
A.ivLaunch = () => {
  const l = I().items; if (!l.length) return itemSheet();
  const last = (it) => it.moves.reduce((a, m) => (m.date > a ? m.date : a), '');
  const it = byId(ui.ivLast) || [...l].sort((a, b) => last(b).localeCompare(last(a)))[0];
  A.ivMove({ dataset: { id: it.id, k: 'aporte', pick: '1' } });
};
A.ivMove = (el) => {
  const pick = !!el.dataset.pick, old = el.keep || {};
  const it = byId(el.dataset.id), k = el.dataset.k, first = firstDate(it), today = dateKey();
  const T = { aporte: ['Guardar mais', 'Valor investido (R$)', pick ? 'Lançar' : 'Guardar'], resgate: ['Resgatar', 'Quanto resgatou, antes do IR (R$)', 'Resgatar'], ajuste: ['Atualizar saldo', 'Saldo que aparece no banco (R$)', 'Atualizar'] }[k];
  sheet(pick ? 'Lançar' : T[0], `<form class="form">${pick ? `${whichField(it.id)}` : `<p class="muted small">${esc(it.name)} · saldo hoje ${money(position(it).gross)}</p>`}
    <label class="field"><span>${T[1]}</span><input name="v" inputmode="decimal" placeholder="0,00" value="${esc(old.v || '')}"></label>
    ${k === 'resgate' ? '<label class="toggle-line"><input type="checkbox" name="all"><span>Resgatar tudo</span></label>' : ''}
    ${k === 'ajuste' ? '<small class="muted">Use o valor bruto, antes do IR. A diferença conta como rendimento.</small>' : ''}
    <label class="field"><span>Data</span><input type="date" name="date" value="${old.date && old.date >= first ? old.date : today}" min="${first}" max="${today}"></label>
    ${k === 'ajuste' ? '' : `<label class="field"><span>Observação</span><input name="note" placeholder="opcional" value="${esc(old.note || '')}"></label>`}
    ${k === 'resgate' ? '<p id="iv-tax" class="note">Digite o valor para ver o imposto.</p>' : ''}
    <button class="btn primary block">${T[2]}</button><small class="muted">Não muda suas receitas e despesas.</small></form>`, {
    onMount: (root) => {
      const f = root.querySelector('form').elements;
      if (pick) { // trocar o investimento mantém o que já foi digitado
        const again = (id) => A.ivMove({ dataset: { id, k, pick: '1' }, keep: { v: f.v.value, date: f.date.value, note: f.note.value } });
        f.iv.addEventListener('change', () => (f.iv.value === 'novo' ? itemSheet() : again(f.iv.value)));
      }
      if (k !== 'resgate') return;
      const sync = () => {
        const d = f.date.value || today, has = position(it, d).gross; f.v.disabled = f.all.checked;
        const v = f.all.checked ? has : parseMoney(f.v.value); const box = root.querySelector('#iv-tax');
        if (!v) { box.textContent = 'Digite o valor para ver o imposto.'; return; }
        if (v > has + 0.01) { box.textContent = `Você tem ${money(has)} nessa data.`; return; }
        const t = position({ ...it, moves: [...it.moves, { id: '_t', kind: 'resgate', v, date: d }] }, d).taxes._t;
        box.innerHTML = `IR ${money(t.ir)}${t.iof > 0.004 ? ` + IOF ${money(t.iof)}` : ''} · você recebe <b>${money(v - t.ir - t.iof)}</b>`;
      };
      root.addEventListener('input', sync); root.addEventListener('change', sync); if (old.v) sync();
    },
    onSubmit: (fd) => {
      const date = fd.get('date') || today;
      if (date < first || date > today) { toast(`Use uma data entre ${dmy(first)} e hoje`); return false; }
      const has = position(it, date).gross, v = fd.get('all') ? has : parseMoney(fd.get('v'));
      if (!v) { toast('Coloque o valor'); return false; }
      if (k === 'ajuste' && !has) { toast('Sem saldo para atualizar. Use "Guardar"'); return false; }
      if (k === 'resgate') {
        const test = position({ ...it, moves: [...it.moves, { id: '_t', kind: 'resgate', v, date }] });
        const before = position(it).out;
        if (v > has + 0.01 || test.out < before + v - 0.01) { toast(`Você tem ${money(has)} nessa data`); return false; }
      }
      it.moves.push({ id: uid(), kind: k, date, v, note: String(fd.get('note') || '').trim() }); save();
      ui.ivLast = it.id;
      toast({ aporte: 'Guardado 💜', resgate: 'Resgate registrado', ajuste: 'Saldo atualizado' }[k]);
      if (!pick) setTimeout(() => detail(it));
      return undefined;
    },
  });
};

/* ---------- taxas ---------- */
A.ivRates = () => {
  const r = rates(); const f = (k, l) => `<label class="field grow"><span>${l}</span><input name="${k}" inputmode="decimal" required value="${dec(r[k])}"></label>`;
  sheet('Taxas do mercado', `<form class="form"><div class="row gap">${f('selic', 'Selic (% ao ano)')}${f('cdi', 'CDI (% ao ano)')}</div><div class="row gap">${f('ipca', 'IPCA (% em 12 meses)')}${f('poup', 'Poupança (% ao mês)')}</div>
    <small class="muted">A nova taxa vale a partir de hoje.</small><button class="btn primary block">Salvar</button></form>`, {
    onSubmit: (fd) => { setRates(Object.fromEntries(['selic', 'cdi', 'ipca', 'poup'].map((k) => [k, num(fd.get(k))]))); save(); toast('Taxas atualizadas'); },
  });
};
/* séries públicas do Banco Central: [número, quantos valores]. IPCA = 12 índices mensais acumulados */
const SERIES = { selic: [432, 1], cdi: [4389, 1], ipca: [433, 12], poup: [195, 1] };
async function fetchRates() {
  const W = window.MR_WP;
  if (W?.rest) { // pelo WordPress (sem bloqueio do navegador)
    const res = await fetch(W.rest + 'taxas', { headers: { 'X-WP-Nonce': W.nonce }, credentials: 'same-origin' });
    if (!res.ok) throw new Error('wp'); return res.json();
  }
  const got = await Promise.allSettled(Object.entries(SERIES).map(async ([k, [n, q]]) => {
    const res = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${n}/dados/ultimos/${q}?formato=json`); if (!res.ok) throw new Error('bcb');
    const v = (await res.json()).map((x) => Number(x.valor)); if (v.length !== q) throw new Error('bcb');
    return [k, q === 1 ? v[0] : Math.round((v.reduce((a, x) => a * (1 + x / 100), 1) - 1) * 10000) / 100];
  }));
  return Object.fromEntries(got.filter((x) => x.status === 'fulfilled').map((x) => x.value));
}
A.ivFetch = async (el) => {
  if (ui.ivBusy) return; ui.ivBusy = true; el.disabled = true; toast('Buscando no Banco Central…');
  try {
    const got = await fetchRates(); const ok = Object.fromEntries(Object.keys(SERIES).filter((k) => Number(got[k]) > (k === 'ipca' ? -50 : 0) && Number(got[k]) < 100).map((k) => [k, Number(got[k])]));
    if (!Object.keys(ok).length) throw new Error('vazio');
    setRates(ok); save(); toast(Object.keys(ok).length === 4 ? 'Taxas atualizadas 💜' : 'Atualizei só parte das taxas. Confira em "Alterar"');
  } catch { toast('Não consegui buscar agora. Toque em "Alterar" para digitar'); }
  ui.ivBusy = false; if (!document.querySelector('#sheet-root.open')) rerender();
};
