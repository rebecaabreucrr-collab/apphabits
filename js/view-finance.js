// Tela de Finanças: visão geral do mês (cartões e gráficos), movimentações, orçamento (limites) e leitor de fotos.
import { state, save } from './store.js';
import { esc, dateKey, uid, fmtShort, MONTHS } from './utils.js';
import { A, C, ui, sheet, rerender, toast, empty, opt, bar, pick, confirmSheet, choiceSheet } from './ui.js';
import { F, money, parseMoney, cat, cats, entryMonth, isLate, ensureBills, monthSummary, monthLabel, shiftMonth, thisMonth, addEntries, isFixed, billOf, makeFixed, updateFixed, stopFixed, skipFixed, learn, canLearn, ruleKey, makeInstallments, updateInstallments, dropInstallments, addMonths, PERIODS, periodMonths, periodLabel, years } from './finance.js';
import { tabInvest, investCard } from './view-invest.js';
import { COLORS } from './defaults.js';
import { emojiGrid } from './forms.js';
import { iconize } from './icons.js';

const TABS = { resumo: ['Visão geral', '🏠'], lanc: ['Movimentações', '💵'], poup: ['Poupança', '🐷'], orc: ['Orçamento', '🎯'] };

/* ---------------- ler foto ou arquivo (grátis, no aparelho) ---------------- */
const FILE_IN = '<input type="file" accept="application/pdf,.pdf,.csv,.ofx,.txt,text/plain,text/csv,image/*" hidden data-change="readFile">';
function readerCard() {
  const busy = ui.readBusy, n = NM();
  return `<section class="card ai-card">${busy ? `<div class="read-prog"><small>${esc(busy.msg)}</small>${bar(busy.v)}</div>`
    : `<label class="fx-up"><span class="t-icon bg-soft-violet">📄</span><span class="grow"><b>Subir extrato, fatura ou foto</b><small>PDF, OFX, CSV ou imagem. Você confere antes de salvar.</small></span><span class="t-go">›</span>${FILE_IN}</label>`}
    <button class="names-rule" data-act="namesEdit"><span>${n.on ? `Extrato com nomes: conta só <b>${esc(n.me)}</b> · <b>${esc(n.partner)} e ${esc(n.me)}</b> = metade` : 'Regra de nomes no extrato: desligada'}</span><span class="link">Alterar</span></button></section>`;
}
const NM = () => (F().names ||= { on: true, me: 'Rebeca', partner: 'Edy' });
A.namesEdit = () => {
  const n = NM();
  sheet('Nomes no extrato', `<form class="form">
    <p class="small muted">Quando o extrato ou a fatura tiver nomes, o app conta só os lançamentos com o seu nome. Se tiver os dois nomes, conta a metade do valor. Os outros aparecem para você conferir, mas desmarcados.</p>
    <label class="toggle-row"><span><b>Usar esta regra</b></span><input type="checkbox" class="switch" name="on" ${n.on ? 'checked' : ''}></label>
    <label class="field"><span>Meu nome</span><input name="me" value="${esc(n.me)}" required></label>
    <label class="field"><span>Divido as contas com</span><input name="partner" value="${esc(n.partner)}"></label>
    <button class="btn primary block">Salvar</button></form>`, {
    onSubmit: (fd) => { n.on = !!fd.get('on'); n.me = String(fd.get('me') || '').trim() || n.me; n.partner = String(fd.get('partner') || '').trim(); save(); toast('Regra de nomes salva'); },
  });
};
C.readFile = (el) => { const f = el.files?.[0]; el.value = ''; if (f) readFile(f); };
async function readFile(f, password = '') {
  if (ui.readBusy) return;
  ui.readBusy = { msg: 'Abrindo…', v: 0.02 }; if (ui.finTab !== 'lanc') { ui.finTab = 'lanc'; ui.finFilter = 'todos'; } rerender();
  let last = 0;
  const progress = (msg, v) => {
    ui.readBusy = { msg, v };
    const now = Date.now(); if (now - last < 250) return; last = now;
    const card = document.querySelector('.read-prog');
    if (card) { card.querySelector('small').textContent = msg; card.querySelector('.bar span').style.width = `${Math.round(v * 100)}%`; }
  };
  try {
    const { readFinanceFile } = await import('./finance-import.js');
    const { entries, text } = await readFinanceFile(f, progress, password);
    ui.readBusy = null; rerender();
    if (!entries.length) {
      toast('Não encontrei valores com certeza. Preencha o lançamento 💜');
      return entrySheet(undefined, 'despesa', text);
    }
    reviewSheet(entries, text);
  } catch (e) {
    ui.readBusy = null; rerender();
    if (e.needPassword) return passwordSheet(f, e.message);
    toast(e.message || 'Não consegui ler esse arquivo');
  }
}
function passwordSheet(f, msg) {
  sheet(msg, `<form class="form"><p class="muted small">Muitos bancos usam os primeiros números do CPF. A senha só abre o arquivo aqui e não fica guardada.</p>
    <label class="field"><span>Senha do PDF</span><input name="pw" required autocomplete="off" autocapitalize="off"></label><button class="btn primary block">Abrir</button></form>`,
  { onSubmit: (fd) => { const pw = String(fd.get('pw')); setTimeout(() => readFile(f, pw)); } });
}

const catOptions = (sel, kind) => ['despesa', 'receita'].filter((k) => !kind || k === kind).map((k) =>
  `<optgroup label="${k === 'despesa' ? 'Despesas' : 'Receitas'}">${cats(k).map((c) => opt(c.id, c.name, sel)).join('')}</optgroup>`).join('');

/** "Lança mais 7 parcelas de R$ 50,00, de janeiro a julho de 2027" */
function instText(n, of, amount, from) {
  if (!(of >= 2 && n >= 1 && n <= of)) return 'Preencha qual é a parcela e o total. Ex.: 3 de 10.';
  const k = of - n; if (!k) return 'É a última parcela.';
  const a = monthLabel(addMonths(from, 1).slice(0, 7)).toLowerCase(), b = monthLabel(addMonths(from, k).slice(0, 7)).toLowerCase();
  return `Lança também ${k > 1 ? `as próximas ${k} parcelas` : 'a próxima parcela'}${amount ? ` de ${money(amount)}` : ''}, ${k > 1 ? `de ${a} a ${b}` : `em ${a}`}.`;
}
const instOk = (i) => !!i && i.of >= 2 && i.of <= 72 && i.n >= 1 && i.n <= i.of;

/** conferir o que foi lido: lista enxuta; tocar numa linha abre para mudar do seu jeito */
function reviewSheet(list, text = '') {
  list.forEach((x) => { x.include = x.include !== false; x.base = { desc: x.desc, cat: x.cat }; x.always = !!x.orig && canLearn(x.orig); x.fix = false; x.par = x.kind === 'despesa' && !!(x.inst || x.instAsk); x.inst ||= { n: 1, of: 0, v: x.amount }; });
  let open = list.length === 1 ? 0 : -1;
  const same = (x) => list.filter((q) => q !== x && q.kind === x.kind && q.orig && ruleKey(q.orig) === ruleKey(x.orig) && !q.touched && !q.dup && !q.pays);
  const tags = (x) => [x.dup && ['já lançado', 'outro'], x.pays && [`paga: ${x.desc}`, 'meu'], x.invest && ['guardado, não é gasto', 'outro'], x.cardPay && ['pagamento da fatura', 'outro'], x.who === 'metade' && ['sua metade', 'metade'], x.who === 'outro' && [`só ${NM().partner}`, 'outro'], x.who === 'sem' && ['sem seu nome', 'outro'], (x.known || x.touched) && ['do seu jeito', 'meu'], x.fix && ['fixa', 'metade'], x.par && (instOk(x.inst) ? [`parcela ${x.inst.n}/${x.inst.of}`, 'metade'] : ['parcelado: toque para completar', 'metade'])]
    .filter(Boolean).map(([l, c]) => `<span class="who who-${c}">${esc(l)}</span>`).join('');
  const editor = (x, i) => `<div class="rv-edit form" data-i="${i}">
    ${x.orig ? `<small class="muted">No extrato: ${esc(x.orig)}</small>` : ''}
    ${x.total ? `<small class="muted">Total ${money(x.total)} · entra a sua metade</small>` : ''}
    <label class="field"><span>Nome</span><input data-f="desc" value="${esc(x.desc || '')}"></label>
    <div class="row gap"><label class="field grow"><span>Categoria</span><select data-f="cat">${catOptions(x.cat, x.kind)}</select></label>
      <label class="field grow"><span>${x.par ? 'Valor da parcela' : 'Valor (R$)'}</span><input data-f="amount" inputmode="decimal" value="${esc(x.amount.toFixed(2).replace('.', ','))}"></label></div>
    <div class="row gap"><label class="field grow"><span>Tipo</span><select data-f="kind">${opt('despesa', 'Despesa', x.kind)}${opt('receita', 'Receita', x.kind)}</select></label>
      <label class="field grow"><span>Data</span><input type="date" data-f="date" value="${esc(x.date || dateKey())}"></label></div>
    ${x.kind === 'despesa' && !x.pays ? `<label class="field"><span>Essa despesa é</span><select data-f="fix">${[['', 'Variável'], ['1', 'Fixa (repete todo mês)'], ['p', 'Parcelada']].map(([v, l]) => opt(v, l, x.par ? 'p' : x.fix ? '1' : '')).join('')}</select></label>
      ${x.par ? `<div class="row gap"><label class="field grow"><span>Parcela número</span><input data-f="pn" inputmode="numeric" value="${x.inst.n || ''}"></label><label class="field grow"><span>De quantas</span><input data-f="pof" inputmode="numeric" value="${x.inst.of || ''}" placeholder="Ex.: 10"></label></div><small class="muted par-help">${instText(x.inst.n, x.inst.of, x.amount, x.date)}</small>` : ''}` : ''}
    ${x.orig ? '' : `<div class="row gap"><label class="field grow"><span>Situação</span><select data-f="status">${opt('pago', x.kind === 'receita' ? 'Recebido' : 'Pago', x.status)}${opt('pendente', x.kind === 'receita' ? 'A receber' : 'A pagar', x.status)}</select></label>
      ${x.status === 'pendente' ? `<label class="field grow"><span>Vencimento</span><input type="date" data-f="due" value="${esc(x.due || '')}"></label>` : ''}</div>`}
    ${x.orig && canLearn(x.orig) && !x.pays ? `<label class="toggle-line"><input type="checkbox" data-f="always" ${x.always ? 'checked' : ''}><span>Usar sempre assim${same(x).length ? ` (tem mais ${same(x).length} igual${same(x).length > 1 ? 'is' : ''} aqui)` : ' nos próximos extratos'}</span></label>` : ''}
    <div class="row gap"><button type="button" class="btn small ghost grow" data-rv="half">${x.halved ? 'Voltar ao valor inteiro' : 'Contar só a metade'}</button>${list.length > 1 ? '<button type="button" class="btn small primary grow" data-rv="ok">Pronto</button>' : ''}</div></div>`;
  const rowHtml = (x, i) => { const c = cat(x.cat); return `<li class="rv ${x.include ? '' : 'off'} ${open === i ? 'open' : ''}"><div class="rv-row">
      <input type="checkbox" data-inc="${i}" ${x.include ? 'checked' : ''} aria-label="Lançar ${esc(x.desc)}">
      <button type="button" class="rv-main" data-open="${i}" aria-expanded="${open === i}"><span class="t-icon bg-soft-${c.color}">${c.icon}</span><span class="grow"><b>${esc(x.desc)}</b><small>${fmtShort(x.date)} · ${esc(c.name)}</small>${tags(x)}</span>
      <b class="rv-v ${x.kind === 'receita' ? 'in' : ''}">${x.kind === 'receita' ? '+' : '−'} ${money(x.amount)}</b></button></div>${open === i ? editor(x, i) : ''}</li>`; };
  const n = list.length;
  const skip = (x) => x.dup || x.invest || x.cardPay; // "Marcar todos" não repete o que já está lançado
  const allOn = () => list.every((x) => x.include || skip(x));
  sheet(n === 1 ? 'Confira o lançamento' : `${n} lançamentos encontrados`, `<form class="form rv-form"><div id="rv-body"></div>
    ${text ? `<details class="read-text"><summary>Ver o texto que o app leu</summary><pre>${esc(text.slice(0, 6000))}</pre></details>` : ''}
    <div class="rv-foot"><button class="btn primary block" id="rv-save"></button></div></form>`, {
    onMount: (root) => {
      const body = root.querySelector('#rv-body');
      const foot = () => {
        const on = list.filter((x) => x.include), t = (k) => money(on.filter((x) => x.kind === k).reduce((a, x) => a + x.amount, 0));
        root.querySelector('#rv-save').textContent = on.length ? `Salvar ${on.length} lançamento${on.length > 1 ? 's' : ''}` : 'Nada marcado';
        root.querySelector('.rv-foot').hidden = n > 1 && open >= 0; // editando: só o Pronto
        const s = body.querySelector('.rv-sum'); if (s) s.innerHTML = `Entra <b>${t('receita')}</b> · Sai <b>${t('despesa')}</b>`;
      };
      const paint = () => {
        const dups = list.filter((x) => x.dup).length;
        body.innerHTML = `${n > 1 ? `<p class="muted small">Toque num lançamento para mudar o nome, a categoria ou o valor.${dups ? ` <b>${dups} já ${dups > 1 ? 'estavam lançados e ficaram desmarcados' : 'estava lançado e ficou desmarcado'}.</b>` : ''}</p>
          <div class="row between"><span class="small rv-sum"></span><button type="button" class="link" data-rv="all">${allOn() ? 'Desmarcar todos' : 'Marcar todos'}</button></div>` : ''}<ul class="rv-list">${list.map(rowHtml).join('')}</ul>`;
        iconize(body); foot();
      };
      /** os iguais acompanham a mudança (ou voltam ao que eram) */
      const spread = (x) => { if (x.orig && canLearn(x.orig)) for (const q of same(x)) Object.assign(q, x.always ? { desc: x.desc, cat: x.cat } : q.base); };
      const half = (x) => { x.amount = Math.round((x.halved ? x.halved : x.amount / 2) * 100) / 100; };
      body.addEventListener('click', (e) => {
        const o = e.target.closest('[data-open]'), r = e.target.closest('[data-rv]'); if (!o && !r) return;
        if (o) { const i = Number(o.dataset.open); open = open === i ? -1 : i; paint(); body.querySelector('.rv.open')?.scrollIntoView({ block: 'nearest' }); return; }
        const x = list[open];
        if (r.dataset.rv === 'all') { const on = !allOn(); list.forEach((q) => { q.include = on && !skip(q); }); }
        else if (r.dataset.rv === 'half') { const was = x.halved ? 0 : x.amount; half(x); x.halved = was; }
        else open = -1;
        paint();
      });
      body.addEventListener('change', (e) => {
        const t = e.target;
        if (t.dataset.inc) { list[Number(t.dataset.inc)].include = t.checked; paint(); return; }
        const k = t.dataset.f; if (!k) return;
        const x = list[Number(t.closest('[data-i]').dataset.i)];
        if (k === 'amount') { x.amount = parseMoney(t.value) || x.amount; x.halved = 0; }
        else if (k === 'always') x.always = t.checked;
        else if (k === 'fix') { x.fix = t.value === '1'; x.par = t.value === 'p'; }
        else if (k === 'pn') x.inst.n = parseInt(t.value, 10) || 0;
        else if (k === 'pof') x.inst.of = parseInt(t.value, 10) || 0;
        else if (k === 'desc') x.desc = t.value.trim() || x.base.desc;
        else x[k] = t.value;
        if (k === 'kind') { x.cat = cats(x.kind).slice(-1)[0]?.id; x.fix = false; x.par = false; }
        if (['desc', 'cat', 'kind'].includes(k)) x.touched = true;
        if (['desc', 'cat', 'always'].includes(k) && x.touched) spread(x);
        // redesenha depois do toque, para não engolir o clique no botão seguinte
        setTimeout(() => { if (body.isConnected) { const f = document.activeElement?.dataset?.f; paint(); if (f && f !== k) body.querySelector(`[data-f="${f}"]`)?.focus(); } }, 120);
      });
      body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input[data-f]')) { e.preventDefault(); e.target.blur(); } });
      paint();
    },
    onSubmit: () => {
      const on = list.filter((x) => x.include && x.amount);
      if (!on.length) { toast('Marque pelo menos um lançamento'); return false; }
      const bad = on.find((x) => x.par && !x.pays && !instOk(x.inst));
      if (bad) { toast(`Complete a parcela de "${bad.desc}" ou mude para Variável`); return false; }
      for (const x of list) if (x.touched && x.always && !x.pays) learn(x);
      const saved = [], used = new Set(); let more = 0;
      const parc = (e, x) => { if (x.par && e.kind === 'despesa') more += makeInstallments(e, x.inst, used); };
      for (const x of on) {
        const p = x.pays && F().entries.find((q) => q.id === x.pays);
        if (p) { Object.assign(p, { status: 'pago', date: x.date, amount: x.amount, desc: x.desc, cat: x.cat, orig: x.orig, bank: x.bank }); saved.push(p); if (!p.inst && !p.billId) parc(p, x); continue; }
        const [e] = addEntries([x], 'leitura'); if (!e) continue;
        if (x.fix && e.kind === 'despesa') makeFixed(e); else parc(e, x);
        saved.push(e);
      }
      save();
      // mostra o mês do que acabou de entrar
      const count = {}; for (const e of saved) count[entryMonth(e)] = (count[entryMonth(e)] || 0) + 1;
      if (saved.length && !count[ui.finMonth || thisMonth()]) { ui.finMonth = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0]; ui.finPer = ''; }
      ui.finTab = 'lanc';
      toast(`${saved.length} lançamento${saved.length > 1 ? 's' : ''} salvo${saved.length > 1 ? 's' : ''}${more ? ` e mais ${more} parcela${more > 1 ? 's' : ''} nos outros meses` : ''} 💜`);
      checkLimits(saved);
    },
  });
}

/* ---------------- limites ---------------- */
function checkLimits(changed) {
  const months = [...new Set(changed.filter((e) => e.kind === 'despesa').map(entryMonth))];
  for (const m of months) {
    const s = monthSummary(m);
    const tl = Number(F().totalLimit) || 0;
    if (tl && s.despesas > tl) return setTimeout(() => toast(`⚠️ Você passou do limite total do mês (${money(tl)})`), 900);
    for (const c of cats('despesa')) if (c.limit && (s.byCat[c.id] || 0) > c.limit && changed.some((e) => e.cat === c.id))
      return setTimeout(() => toast(`⚠️ Passou do limite de ${c.name} (${money(c.limit)})`), 900);
  }
}

/* ---------------- lançamento manual ---------------- */
function entrySheet(e, kind = 'despesa', readText = '') {
  const isNew = !e || e._new;
  const x = e || { kind, amount: '', desc: '', date: dateKey(), cat: cats(kind)[0]?.id, status: 'pago', due: '', note: '' };
  sheet(isNew ? 'Novo lançamento' : 'Editar lançamento', `<form class="form">
    ${readText ? `<details class="read-text"><summary>Ver o texto que o app leu</summary><pre>${esc(readText.slice(0, 4000))}</pre></details>` : ''}
    <div class="seg">${['despesa', 'receita'].map((k) => `<label><input type="radio" name="kind" value="${k}" ${x.kind === k ? 'checked' : ''}><span>${k === 'despesa' ? '➖ Despesa' : '➕ Receita'}</span></label>`).join('')}</div>
    <div class="field" id="fix-field"><span>Essa despesa é</span><div class="seg fix-seg">
      <label><input type="radio" name="fix" value="nao" ${isNew || (!isFixed(x) && !x.inst) ? 'checked' : ''}><span>Variável</span></label>
      <label><input type="radio" name="fix" value="sim" ${!isNew && isFixed(x) ? 'checked' : ''}><span>Fixa</span></label>
      <label><input type="radio" name="fix" value="parc" ${!isNew && x.inst ? 'checked' : ''}><span>Parcelada</span></label></div>
      <div class="row gap" id="parc-field"><label class="field grow"><span>Parcela número</span><input name="pn" inputmode="numeric" value="${x.inst?.n || 1}"></label><label class="field grow"><span>De quantas</span><input name="pof" inputmode="numeric" value="${x.inst?.of || ''}" placeholder="Ex.: 10"></label></div>
      <small id="fix-help"></small></div>
    <label class="field"><span id="amt-label">Valor (R$)</span><input name="amount" inputmode="decimal" required value="${x.amount ? esc(String(x.amount).replace('.', ',')) : ''}" placeholder="0,00"></label>
    <label class="field"><span>Descrição</span><input name="desc" value="${esc(x.desc)}" placeholder="Ex.: Mercado do mês"></label>
    <div class="row gap"><label class="field grow"><span>Data</span><input type="date" name="date" value="${x.date}"></label>
      <label class="field grow"><span>Categoria</span><select name="cat">${catOptions(x.cat)}</select></label></div>
    <div class="row gap"><label class="field grow"><span>Situação</span><select name="status">${opt('pago', 'Pago / recebido', x.status)}${opt('pendente', 'A pagar / a receber', x.status)}</select></label>
      <label class="field grow" id="due-field"><span>Vencimento</span><input type="date" name="due" value="${x.due || ''}"></label></div>
    ${!isNew && isFixed(x) && billOf(x) ? '<label class="toggle-line" id="next-field"><input type="checkbox" name="next" checked><span>Mudar também nos próximos meses</span></label>' : ''}
    ${!isNew && x.inst && x.inst.n < x.inst.of ? '<label class="toggle-line" id="next-parc"><input type="checkbox" name="nextp" checked><span>Mudar também nas próximas parcelas</span></label>' : ''}
    <label class="field"><span>Observação</span><input name="note" value="${esc(x.note || '')}"></label>
    ${!isNew && x.orig ? `<small class="muted">No extrato: ${esc(x.orig)}</small>${canLearn(x.orig) ? '<label class="toggle-line"><input type="checkbox" name="always" checked><span>Usar esse nome e categoria nos próximos extratos</span></label>' : ''}` : ''}
    <button class="btn primary block">${isNew ? 'Lançar' : 'Salvar'}</button>
    ${isNew ? '' : '<button type="button" class="btn danger-ghost block" id="del-fin">Excluir lançamento</button>'}</form>`, {
    onMount: (root) => {
      const form = root.querySelector('form'), g = (id) => root.querySelector(id);
      const sync = () => {
        const desp = form.elements.kind.value === 'despesa', fix = desp && form.elements.fix.value === 'sim';
        g('#fix-field').hidden = !desp;
        const parc = desp && form.elements.fix.value === 'parc', el = form.elements;
        g('#parc-field').hidden = !parc; g('#amt-label').textContent = parc ? 'Valor de cada parcela (R$)' : 'Valor (R$)';
        if (g('#next-parc')) g('#next-parc').hidden = !parc;
        g('#fix-help').textContent = parc ? instText(parseInt(el.pn.value, 10), parseInt(el.pof.value, 10), parseMoney(el.amount.value), (el.status.value === 'pendente' && el.due.value) || el.date.value || dateKey()) : fix ? 'Repete sozinha todo mês. Ex.: aluguel, internet, academia.' : 'Só desta vez. Ex.: mercado, farmácia, passeio.';
        g('#due-field').hidden = form.elements.status.value !== 'pendente';
        if (g('#next-field')) g('#next-field').hidden = !fix;
      };
      form.addEventListener('change', sync); form.addEventListener('input', sync); sync();
      g('#del-fin')?.addEventListener('click', () => deleteEntry(e));
    },
    onSubmit: (fd) => {
      const amount = parseMoney(fd.get('amount'));
      if (!amount) { toast('Coloque o valor'); return false; }
      const k = fd.get('kind');
      let c = fd.get('cat'); if (cat(c)?.kind !== k) c = cats(k).slice(-1)[0]?.id;
      const status = fd.get('status');
      const data = { kind: k, amount, desc: fd.get('desc').trim() || cat(c).name, date: fd.get('date') || dateKey(), cat: c, status,
        due: status === 'pendente' ? fd.get('due') || fd.get('date') : '', note: fd.get('note').trim() };
      const fix = k === 'despesa' && fd.get('fix') === 'sim';
      const parc = k === 'despesa' && fd.get('fix') === 'parc' && { n: parseInt(fd.get('pn'), 10) || 0, of: parseInt(fd.get('pof'), 10) || 0 };
      if (parc && !instOk(parc)) { toast('Coloque a parcela e o total. Ex.: 3 de 10'); return false; }
      let more = 0;
      if (isNew) {
        const [n] = addEntries([data]); if (fix) makeFixed(n); if (parc) more = makeInstallments(n, parc);
        checkLimits([n]);
      } else {
        const was = isFixed(e);
        if (e.orig && fd.get('always') && (data.desc !== e.desc || data.cat !== e.cat)) learn({ ...e, ...data });
        if (was && !fix) { stopFixed(e); delete e.billId; delete e.billMonth; }
        const had = e.inst, changed = had && (!parc || parc.n !== had.n || parc.of !== had.of);
        if (changed) { dropInstallments(e); delete e.inst; }
        Object.assign(e, data);
        if (parc && !e.inst) more = makeInstallments(e, parc); else if (parc && fd.get('nextp')) updateInstallments(e);
        else if (fix && !was) makeFixed(e); else if (fix && fd.get('next')) updateFixed(e); else save();
        checkLimits([e]);
      }
      toast(more ? `${isNew ? 'Lançado' : 'Salvo'} 💜 E mais ${more} parcela${more > 1 ? 's' : ''} nos outros meses` : isNew ? (fix ? 'Lançado 💜 Vai repetir todo mês' : 'Lançado 💜') : 'Salvo');
    },
  });
}
function deleteEntry(e) {
  const drop = () => { F().entries = F().entries.filter((q) => q !== e); save(); };
  if (e.inst && F().entries.some((q) => q !== e && q.inst?.id === e.inst.id && q.inst.n > e.inst.n && q.status === 'pendente')) return choiceSheet('Excluir parcela?', `"${e.desc}" é a parcela ${e.inst.n} de ${e.inst.of}. Excluir quais?`, [
    { label: 'Só esta', run: () => { drop(); toast('Parcela excluída'); } },
    { label: 'Esta e as próximas', cls: 'danger', run: () => { dropInstallments(e); drop(); toast('Parcelas excluídas'); } },
  ]);
  if (!isFixed(e) || !billOf(e)) return confirmSheet('Excluir lançamento?', `"${e.desc}" será apagado.`, 'Excluir', drop);
  choiceSheet('Excluir despesa fixa?', `"${e.desc}" se repete todo mês. Excluir de quando?`, [
    { label: 'Só deste mês', run: () => { skipFixed(e); toast('Excluída só deste mês'); } },
    { label: 'Deste mês e dos próximos', cls: 'danger', run: () => { stopFixed(e); drop(); toast('Não vai mais repetir'); } },
  ]);
}
A.finNew = (el) => entrySheet(undefined, el.dataset.k || 'despesa');
A.finEdit = (el) => entrySheet(F().entries.find((e) => e.id === el.dataset.id));
A.finPay = (el) => {
  const e = F().entries.find((q) => q.id === el.dataset.id); if (!e) return;
  e.status = 'pago'; e.date = dateKey() < (e.due || dateKey()) ? dateKey() : e.date; save();
  toast(e.kind === 'receita' ? 'Marcado como recebido ✓' : 'Despesa paga ✓'); rerender();
};

/* ---------------- linhas ---------------- */
function row(e, { pay = false, date = false } = {}) {
  const c = cat(e.cat); const late = isLate(e);
  return `<li class="fin-row" data-act="finEdit" data-id="${e.id}"><span class="t-icon bg-soft-${c.color || 'violet'}">${c.icon || '📦'}</span>
    <div class="grow"><b>${esc(e.desc)}</b><small>${esc(c.name)}${isFixed(e) ? ' · <span class="fix-tag">Fixa</span>' : ''}${e.inst ? ` · <span class="fix-tag">Parcela ${e.inst.n}/${e.inst.of}</span>` : ''}${e.status === 'pendente' ? ` · <span class="${late ? 'late-txt' : ''}">${late ? 'venceu' : 'vence'} ${fmtShort(e.due)}</span>` : ''}${date ? ` · ${fmtShort(e.date)}` : ''}${e.src === 'leitura' || e.src === 'ia' ? ' · 📷' : ''}</small></div>
    <div class="fin-amt"><b class="${e.kind === 'receita' ? 'in' : ''}">${e.kind === 'receita' ? '+' : '−'} ${money(e.amount)}</b>
    ${pay && e.status === 'pendente' ? `<button class="btn small ghost pay-btn" data-act="finPay" data-id="${e.id}">✓ ${e.kind === 'receita' ? 'Recebi' : 'Paguei'}</button>` : ''}</div></li>`;
}

/* ---------------- visão geral ---------------- */
/** período escolhido: um mês (ui.finMonth) ou um pedaço do ano (ui.finPer) */
const month = () => ui.finMonth || thisMonth();
const per = () => ui.finPer || month().slice(5);
const months = () => periodMonths(month().slice(0, 4), per());
const COLORS_N = 6;
/** cada categoria tem sempre a mesma cor (pela posição na lista): 6 fortes, depois 6 claras */
const sliceColor = (c) => { const i = cats('despesa').indexOf(c); return i < 0 || i >= COLORS_N * 2 ? 'var(--fx-rest)' : i < COLORS_N ? `var(--fx-${i + 1})` : `color-mix(in srgb, var(--fx-${i - COLORS_N + 1}) 52%, var(--surface))`; };
/** todas as despesas do período: juntas por categoria ou uma a uma (as de mesmo nome somam) */
function slices(es, each) {
  const m = new Map();
  for (const e of es) {
    if (e.kind !== 'despesa') continue;
    const c = cat(e.cat), k = each ? `${c.id}|${e.desc.trim().toLowerCase()}` : c.id;
    const x = m.get(k) || { key: k, name: each ? e.desc : c.name, icon: c.icon, color: sliceColor(c), v: 0, list: [], limit: each ? 0 : c.limit };
    x.v += e.amount; x.list.push(e); m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.v - a.v);
}
function donut(list, total, hot) {
  const r = 46, len = 2 * Math.PI * r, gap = list.length > 1 ? Math.min(2, (len / list.length) * 0.3) : 0; let at = 0;
  const arcs = list.map((x, i) => {
    const L = (x.v / total) * len; const seg = `<circle cx="60" cy="60" r="${r}" class="${i === hot ? 'hot' : ''}" data-act="finSlice" data-k="${esc(x.key)}" data-slice="${i}" style="stroke:${x.color}" stroke-dasharray="${Math.max(0.5, L - gap)} ${len}" stroke-dashoffset="${-at}"/>`;
    at += L; return seg;
  }).join('');
  const h = list[hot];
  return `<div class="fx-donut"><svg viewBox="0 0 120 120" role="img" aria-label="Todas as despesas do período"><g transform="rotate(-90 60 60)">${arcs}</g></svg>
    <div class="fx-donut-mid" data-total="${esc(money(total))}"><small>${h ? esc(h.name) : 'Total'}</small><b>${money(h ? h.v : total)}</b></div></div>`;
}
const SHOW = 12;
function whereCard(s) {
  const each = ui.finEach === 'sim', list = slices(s.entries, each), hot = list.findIndex((x) => x.key === ui.finOpen);
  const li = (x, i) => { const open = i === hot, p = (x.v / s.despesas) * 100; return `<li class="${open ? 'hot open' : ''}" data-slice="${i}" data-name="${esc(x.name)}" data-v="${esc(money(x.v))}"><button data-act="finSlice" data-k="${esc(x.key)}" aria-expanded="${open}">
    <i style="background:${x.color}"></i><span class="fx-cat">${x.icon} ${esc(x.name)}${each && x.list.length > 1 ? ` <small>${x.list.length}×</small>` : ''}</span><small>${p < 1 ? '<1' : Math.round(p)}%</small><b class="${x.limit && months().length === 1 && x.v > x.limit ? 'late-txt' : ''}">${money(x.v)}</b><span class="t-go">›</span></button>
    ${open ? `<ul class="fin-list">${[...x.list].sort((a, b) => b.date.localeCompare(a.date)).map((e) => row(e, { date: true })).join('')}</ul>` : ''}</li>`; };
  const all = ui.finAll || hot >= SHOW || list.length <= SHOW + 2;
  return `<section class="card fx-card fx-where"><div class="card-head"><h2>Para onde foi o dinheiro</h2>${list.length ? `<select class="mini-select" data-change="finEach" aria-label="Como mostrar">${opt('nao', 'Por categoria', ui.finEach)}${opt('sim', 'Cada despesa', ui.finEach)}</select>` : ''}</div>
    ${list.length ? `<div class="fx-split">${donut(list, s.despesas, hot)}<ul class="fx-slices">${list.slice(0, all ? undefined : SHOW).map(li).join('')}</ul></div>
      ${all ? '' : `<button class="link fx-more" data-act="finAll">Ver todas as ${list.length}</button>`}<small class="muted">Todas as despesas estão no gráfico. Toque numa para ver os lançamentos.</small>` : '<p class="muted small">Nenhuma despesa neste período ainda.</p>'}</section>`;
}
A.finSlice = (el) => { ui.finOpen = ui.finOpen === el.dataset.k ? '' : el.dataset.k; rerender(); };
A.finAll = () => { ui.finAll = true; rerender(); };
C.finEach = (el) => { ui.finEach = el.value; ui.finOpen = ''; ui.finAll = false; rerender(); };
const short = (m) => monthLabel(m).slice(0, 3);
const barsText = (x) => `<b>${monthLabel(x.m)}</b><span>Entrou ${money(x.receitas)}</span><span>Saiu ${money(x.despesas)}</span>`;
function barsCard() {
  const ms = months(), one = ms.length === 1, sel = one ? ms[0] : '';
  const list = (one ? Array.from({ length: 6 }, (_, i) => shiftMonth(ms[0], i - 5)) : ms).map((x) => ({ m: x, ...monthSummary(x) }));
  const max = Math.max(1, ...list.flatMap((x) => [x.receitas, x.despesas]));
  const h = (v) => (v ? Math.max(2, (v / max) * 100) : 0);
  const tip = one ? list[5] : [...list].reverse().find((x) => x.entries.length) || list[0];
  return `<section class="card fx-card"><div class="card-head"><h2>${one ? 'Últimos 6 meses' : 'Mês a mês'}</h2></div>
    <div class="fx-bars" style="grid-template-columns:repeat(${list.length},1fr)">${list.map((x) => `<button class="${x.m === sel ? 'on' : ''}" data-act="finGo" data-m="${x.m}" data-bars="${esc(barsText(x))}" aria-label="${esc(`${monthLabel(x.m)}: entrou ${money(x.receitas)}, saiu ${money(x.despesas)}`)}">
      <span class="fx-pair"><i class="in" style="height:${h(x.receitas)}%"></i><i class="out" style="height:${h(x.despesas)}%"></i></span><small>${short(x.m)}</small></button>`).join('')}</div>
    <div class="fx-legend"><span><i class="in"></i>Entrou</span><span><i class="out"></i>Saiu</span></div>
    <p class="fx-tip" aria-live="polite">${barsText(tip)}</p></section>`;
}
// passar o mouse ou tocar: mostra os valores da fatia / do mês
document.addEventListener('pointerover', (e) => {
  const t = e.target; if (!t.closest) return;
  const mon = t.closest('[data-bars]'); if (mon) { mon.closest('.card').querySelector('.fx-tip').innerHTML = mon.dataset.bars; return; }
  const box = document.querySelector('.fx-where:has(.fx-donut)'); if (!box) return;
  const sl = t.closest('[data-slice]'); const mid = box.querySelector('.fx-donut-mid');
  const li = sl && !sl.closest('.fin-list') ? box.querySelector(`li[data-slice="${sl.dataset.slice}"]`) : box.querySelector('li.open');
  box.querySelectorAll('[data-slice]').forEach((x) => x.classList.toggle('hot', !!li && x.dataset.slice === li.dataset.slice));
  mid.querySelector('small').textContent = li ? li.dataset.name : 'Total'; mid.querySelector('b').textContent = li ? li.dataset.v : mid.dataset.total;
});

function savingsText(s) {
  if (!s.receitas) return ['—', 'Lance o que entrou para calcular'];
  const p = Math.round((s.saldo / s.receitas) * 100);
  return [`${p}%`, p >= 20 ? 'Excelente! Você está guardando bem' : p >= 10 ? 'Bom caminho, continue assim' : p >= 0 ? 'Dá para guardar um pouco mais' : 'Saiu mais do que entrou'];
}
function tabResumo(m) {
  const ms = months(), one = ms.length === 1, s = monthSummary(ms);
  const tl = one ? Number(F().totalLimit) || 0 : 0;
  const [idx, idxText] = savingsText(s);
  const today = dateKey();
  const late = F().entries.filter((e) => isLate(e, today) && e.kind === 'despesa').length;
  // primeiro o que já aconteceu; os vencimentos futuros ficam em Movimentações
  const last = s.entries.filter((e) => e.status !== 'pendente').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const year = m.slice(0, 4);
  const yearList = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((mm) => ({ mm, ...monthSummary(mm) })).filter((x) => x.entries.length);
  return `
  <div class="fx-stats">
    <div class="fx-stat green"><small>⬇︎ Entrou</small><b>${money(s.receitas)}</b>${s.aReceber ? `<em>${money(s.aReceber)} a receber</em>` : ''}</div>
    <div class="fx-stat pink"><small>⬆︎ Saiu</small><b>${money(s.despesas)}</b>${s.aPagar ? `<em>${money(s.aPagar)} a pagar</em>` : ''}</div>
    <div class="fx-stat blue"><small>👛 ${s.saldo < 0 ? 'Faltou' : 'Sobrou'}</small><b>${money(s.saldo)}</b></div>
    <div class="fx-stat yellow"><small>🐷 Índice de poupança</small><b>${idx}</b><em>${idxText}</em></div>
  </div>
  ${s.aPagar || late ? `<button class="card fx-due" data-act="finFilter" data-f="apagar"><span class="t-icon bg-soft-pink">🔔</span><span class="grow"><b>${s.aPagar ? `${money(s.aPagar)} a pagar ${one ? 'neste mês' : 'no período'}` : 'Despesas vencidas'}</b>${late ? `<small class="late-txt">${late} vencida${late > 1 ? 's' : ''}</small>` : '<small>Toque para ver e marcar como paga</small>'}</span><span class="t-go">›</span></button>` : ''}
  ${investCard()}
  <div class="fx-grid">
    ${whereCard(s)}
    <div class="fx-col">${barsCard()}
    ${tl ? `<section class="card fx-card"><div class="card-head"><h2>Limite do mês</h2><small>${money(s.despesas)} de ${money(tl)}</small></div>
        ${bar(s.despesas / tl, s.despesas > tl ? 'over' : '')}<small class="${s.despesas > tl ? 'late-txt' : 'muted'}">${s.despesas > tl ? `Passou ${money(s.despesas - tl)} do limite` : `Ainda pode gastar ${money(tl - s.despesas)}`}</small></section>` : ''}
    <section class="card fx-card"><div class="card-head"><h2>Últimas movimentações</h2><button class="link" data-act="finTab" data-t="lanc">Ver todas</button></div>
      ${last.length ? `<ul class="fin-list">${last.map((e) => row(e, { date: true })).join('')}</ul>` : '<p class="muted small">Nada lançado neste período ainda.</p>'}</section></div>
  </div>
  ${yearList.length ? `<details class="card fx-year" data-fold="fx-year" ${ui.folds?.['fx-year'] ? 'open' : ''}><summary>${year} mês a mês</summary><table class="fin-table"><thead><tr><th>Mês</th><th>Entrou</th><th>Saiu</th><th>Sobrou</th></tr></thead>
    <tbody>${yearList.map((x) => `<tr class="${x.mm === m ? 'cur' : ''}"><td>${short(x.mm)}</td><td>${money(x.receitas)}</td><td>${money(x.despesas)}</td><td class="${x.saldo < 0 ? 'late-txt' : ''}">${money(x.saldo)}</td></tr>`).join('')}</tbody></table></details>` : ''}`;
}

/* ---------------- movimentações ---------------- */
const FILTERS = { todos: ['Todas', () => true], fixas: ['Fixas', isFixed], variaveis: ['Variáveis', (e) => e.kind === 'despesa' && !isFixed(e) && !e.inst], parceladas: ['Parceladas', (e) => !!e.inst],
  receita: ['Receitas', (e) => e.kind === 'receita'], apagar: ['A pagar', (e) => e.kind === 'despesa' && e.status === 'pendente'] };
function tabLanc(m) {
  const f = FILTERS[ui.finFilter] ? ui.finFilter : 'todos';
  const q = (ui.finSearch || '').toLowerCase();
  const cf = ui.finCat || '';
  // "A pagar" traz também o que venceu em meses anteriores
  const ms = months(), until = ms.at(-1);
  let es = F().entries.filter((e) => (f === 'apagar' ? entryMonth(e) <= until : ms.includes(entryMonth(e)))).filter(FILTERS[f][1]);
  if (cf) es = es.filter((e) => e.cat === cf);
  if (q) es = es.filter((e) => `${e.desc} ${cat(e.cat).name} ${e.note || ''}`.toLowerCase().includes(q));
  const day = (e) => (e.status === 'pendente' ? e.due || e.date : e.date);
  const byDay = {};
  for (const e of es.sort((a, b) => day(b).localeCompare(day(a)) * (f === 'apagar' ? -1 : 1))) (byDay[day(e)] ||= []).push(e);
  const total = es.reduce((a, e) => a + (e.kind === 'receita' ? 1 : -1) * e.amount, 0);
  const paused = f === 'fixas' ? F().bills.filter((b) => !b.active) : [];
  return `${readerCard()}
  <div class="pick-row">${pick('Mostrar', 'finFilter', Object.entries(FILTERS).map(([k, [l]]) => [k, l]), f)}<label class="pick-box"><span>Categoria</span><select data-change="finCat" aria-label="Categoria">${opt('', 'Todas', cf)}${catOptions(cf)}</select></label></div>
  <input class="search fx-search" placeholder="Buscar…" value="${esc(ui.finSearch || '')}" data-change="finSearch">
  ${es.length ? `<p class="small muted fx-sum">${es.length} ${es.length > 1 ? 'movimentações' : 'movimentação'} · <b>${money(total)}</b></p>` : ''}
  ${Object.keys(byDay).length ? Object.entries(byDay).map(([d, list]) => `<section class="card fin-day"><div class="card-head"><h2>${fmtShort(d)}</h2>
    <small>${money(list.reduce((a, e) => a + (e.kind === 'receita' ? 1 : -1) * e.amount, 0))}</small></div><ul class="fin-list">${list.map((e) => row(e, { pay: true })).join('')}</ul></section>`).join('')
    : empty('👛', f === 'apagar' ? 'Nada a pagar' : 'Nenhuma movimentação', f === 'apagar' ? 'Tudo em dia por aqui.' : 'Toque em "+ Lançar" ou suba um extrato.')}
  ${paused.length ? `<section class="card"><div class="card-head"><h2>Fixas pausadas</h2></div><ul class="fin-list">${paused.map((b) => { const c = cat(b.cat); return `<li class="fin-row is-paused" data-act="finBill" data-id="${b.id}"><span class="t-icon bg-soft-${c.color}">${c.icon}</span>
    <div class="grow"><b>${esc(b.desc)}</b><small>todo dia ${b.day} · toque para reativar ou excluir</small></div><div class="fin-amt"><b>${money(b.amount)}</b></div></li>`; }).join('')}</ul></section>` : ''}`;
}

function tabOrc(m) {
  const s = monthSummary(m);
  const tl = Number(F().totalLimit) || 0;
  return `<section class="card"><h2>Limite total do mês</h2>
    <div class="row gap"><label class="money-in grow"><span>R$</span><input inputmode="decimal" value="${tl ? String(tl).replace('.', ',') : ''}" placeholder="sem limite" data-change="finTotalLimit"></label></div>
    ${tl ? `${bar(s.despesas / tl, s.despesas > tl ? 'over' : '')}<small class="${s.despesas > tl ? 'late-txt' : 'muted'}">${money(s.despesas)} de ${money(tl)} em ${monthLabel(m)}</small>` : ''}</section>
  <section class="card"><div class="card-head"><h2>Limite por categoria</h2><button class="link" data-act="finCat" data-id="">+ Categoria</button></div>
    <p class="small muted">Deixe em branco para não ter limite. Toque no nome para editar a categoria.</p>
    <ul class="lim-list">${cats('despesa').map((c) => { const v = s.byCat[c.id] || 0; return `<li><span class="t-icon bg-soft-${c.color}" data-act="finCat" data-id="${c.id}">${c.icon}</span>
      <div class="grow"><b data-act="finCat" data-id="${c.id}">${esc(c.name)}</b><small>${money(v)} no mês</small>${c.limit ? bar(v / c.limit, v > c.limit ? 'over' : '') : ''}</div>
      <label class="money-in sm"><span>R$</span><input inputmode="decimal" value="${c.limit ? String(c.limit).replace('.', ',') : ''}" placeholder="—" data-change="finCatLimit" data-id="${c.id}"></label></li>`; }).join('')}</ul></section>
  <section class="card"><div class="card-head"><h2>Categorias de receita</h2><button class="link" data-act="finCat" data-id="" data-k="receita">+ Categoria</button></div>
    <ul class="mini-list">${cats('receita').map((c) => `<li data-act="finCat" data-id="${c.id}"><span class="t-icon bg-soft-${c.color}">${c.icon}</span><div class="grow"><b>${esc(c.name)}</b></div><span class="t-go">›</span></li>`).join('')}</ul></section>`;
}

const MONTHS_OPT = MONTHS.map((n, i) => [String(i + 1).padStart(2, '0'), n[0].toUpperCase() + n.slice(1)]);
function renderFinance() {
  const m = ui.finMonth || thisMonth();
  ensureBills(m); ensureBills(thisMonth()); ensureBills(shiftMonth(thisMonth(), 1));
  const tab = TABS[ui.finTab] ? ui.finTab : 'resumo';
  const body = tab === 'lanc' ? tabLanc(m) : tab === 'orc' ? tabOrc(m) : tab === 'poup' ? tabInvest() : tabResumo(m);
  return `<div class="fx"><aside class="fx-side"><div class="fx-brand"><span class="fx-flower">🌸</span><h1>Minhas Finanças</h1></div>
    <nav class="fx-nav" aria-label="Finanças">${Object.entries(TABS).map(([k, [l, ic]]) => `<button class="${k === tab ? 'on' : ''}" data-act="finTab" data-t="${k}" ${k === tab ? 'aria-current="page"' : ''}><span>${ic}</span> ${l}</button>`).join('')}</nav>
    ${tab === 'poup' ? '' : '<button class="btn small primary fx-new" data-act="finNew" data-k="despesa">+ Lançar</button>'}</aside>
  <div class="fx-main"><header class="fx-head"><h2>${tab === 'poup' ? 'Poupança e investimentos' : TABS[tab][0]}</h2>
    ${tab === 'poup' ? '' : `<div class="pick-row fx-when">${pick('Ano', 'finYear', years().map((y) => [y, y]), m.slice(0, 4))}${pick('Período', 'finPer', [...(tab === 'orc' ? [] : PERIODS), ...MONTHS_OPT], tab === 'orc' ? m.slice(5) : per())}
      ${tab === 'resumo' ? '<button class="pick-box" data-act="finFiles"><span>Importar e</span><b>Exportar</b></button>' : ''}</div>`}</header>
  ${body}</div></div>`;
}

A.finTab = (el) => { ui.finTab = el.dataset.t; ui.finFilter = 'todos'; rerender(); window.scrollTo(0, 0); };
C.finYear = (el) => { ui.finMonth = `${el.value}-${month().slice(5)}`; ui.finOpen = ''; rerender(); };
C.finPer = (el) => { if (/^\d/.test(el.value)) { ui.finMonth = `${month().slice(0, 4)}-${el.value}`; ui.finPer = ''; } else ui.finPer = el.value; ui.finOpen = ''; rerender(); };
C.finFilter = (el) => { ui.finFilter = el.value; rerender(); };
A.finFilter = (el) => { const jump = ui.finTab !== 'lanc'; ui.finFilter = el.dataset.f; ui.finTab = 'lanc'; if (jump) { ui.finSearch = ''; ui.finCat = ''; } rerender(); if (jump) window.scrollTo(0, 0); };
A.finGo = (el) => { ui.finMonth = el.dataset.m; ui.finPer = ''; rerender(); };
C.finSearch = (el) => { ui.finSearch = el.value; rerender(); };
C.finCat = (el) => { ui.finCat = el.value; rerender(); };
C.finTotalLimit = (el) => { F().totalLimit = parseMoney(el.value); save(); toast(F().totalLimit ? `Limite do mês: ${money(F().totalLimit)}` : 'Sem limite total'); rerender(); };
C.finCatLimit = (el) => { const c = cat(el.dataset.id); c.limit = parseMoney(el.value); save(); toast(c.limit ? `Limite de ${c.name}: ${money(c.limit)}` : `${c.name} sem limite`); rerender(); };

/* ---------------- importar e exportar ---------------- */
A.finFiles = () => {
  const y = month().slice(0, 4), sel = { y, p: per() };
  sheet('Importar e exportar', `<div class="fx-files"><h4>Exportar</h4>
    <div class="pick-row">${pick('Ano', '_', years().map((v) => [v, v]), y, 'id="ex-y"')}${pick('Período', '_', [...PERIODS, ...MONTHS_OPT], sel.p, 'id="ex-p"')}</div>
    <button class="menu-item" id="ex-pdf"><span class="t-icon bg-soft-pink">📄</span><span class="grow"><b>Análise em PDF</b><small>Resumo, gráficos, categorias e todas as movimentações</small></span><span class="t-go">›</span></button>
    <button class="menu-item" id="ex-csv"><span class="t-icon bg-soft-emerald">📊</span><span class="grow"><b>Planilha</b><small>Abre no Excel e pode voltar para o app</small></span><span class="t-go">›</span></button>
    <h4>Importar</h4>
    <label class="menu-item"><span class="t-icon bg-soft-violet">⬆︎</span><span class="grow"><b>Planilha</b><small>A que você exportou aqui, ou uma com as colunas Data, Descrição, Categoria, Tipo e Valor (.csv)</small></span><span class="t-go">›</span><input type="file" accept=".csv,text/csv" hidden data-change="finSheet"></label>
    <small class="muted">Extrato do banco fica em Movimentações.</small></div>`, {
    onMount: (r) => {
      const run = (kind) => async () => { const X = await import('./finance-export.js'); const a = [r.querySelector('#ex-y').value, r.querySelector('#ex-p').value]; try { await (kind === 'pdf' ? X.exportPDF(...a) : X.exportSheet(...a)); } catch (e) { console.error(e); toast('Não consegui criar o arquivo'); } };
      r.querySelector('#ex-pdf').addEventListener('click', run('pdf')); r.querySelector('#ex-csv').addEventListener('click', run('csv'));
    },
  });
};
C.finSheet = async (el) => {
  const f = el.files?.[0]; if (!f) return;
  const { readSheet, importSheet } = await import('./finance-export.js');
  const buf = await f.arrayBuffer(); let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  const got = readSheet(text);
  if (!got) return toast('Essa planilha não tem as colunas esperadas. Extrato do banco é em Movimentações');
  const extra = `${got.same ? ` ${got.same} já ${got.same > 1 ? 'estavam' : 'estava'} aqui e não ${got.same > 1 ? 'repetem' : 'repete'}.` : ''}${got.bad ? ` ${got.bad} linha${got.bad > 1 ? 's' : ''} sem data ou valor ${got.bad > 1 ? 'ficam' : 'fica'} de fora.` : ''}`;
  if (!got.news.length) return toast(`Nada novo.${extra}`);
  confirmSheet('Importar planilha?', `${got.news.length} lançamento${got.news.length > 1 ? 's novos entram' : ' novo entra'} nas suas finanças.${extra}`, 'Importar', () => { const n = importSheet(got.news); toast(`${n} lançamento${n > 1 ? 's importados' : ' importado'} 💜`); }, false);
};

/* ---------------- categorias ---------------- */
A.finCat = (el) => {
  const c = F().categories.find((x) => x.id === el.dataset.id);
  const isNew = !c;
  const x = c || { name: '', icon: '📦', color: 'violet', kind: el.dataset.k || 'despesa', limit: 0 };
  sheet(isNew ? 'Nova categoria' : 'Editar categoria', `<form class="form">
    <div class="seg">${['despesa', 'receita'].map((k) => `<label><input type="radio" name="kind" value="${k}" ${x.kind === k ? 'checked' : ''}><span>${k === 'despesa' ? 'Despesa' : 'Receita'}</span></label>`).join('')}</div>
    <label class="field"><span>Nome</span><input name="name" required value="${esc(x.name)}" placeholder="Ex.: Farmácia"></label>
    <label class="field"><span>Limite por mês (opcional)</span><input name="limit" inputmode="decimal" value="${x.limit ? String(x.limit).replace('.', ',') : ''}" placeholder="R$"></label>
    <div class="field"><span>Ícone</span>${emojiGrid(x.icon)}</div>
    <div class="field"><span>Cor</span><div class="color-row">${COLORS.map((co) => `<label><input type="radio" name="color" value="${co}" ${co === x.color ? 'checked' : ''}><span class="dot bg-${co}"></span></label>`).join('')}</div></div>
    <button class="btn primary block">Salvar</button>
    ${isNew ? '' : '<button type="button" class="btn danger-ghost block" id="del-cat">Excluir categoria</button>'}</form>`, {
    onMount: (root) => root.querySelector('#del-cat')?.addEventListener('click', () => {
      const others = cats(c.kind).filter((q) => q !== c);
      if (!others.length) return toast('Precisa ter pelo menos uma categoria');
      const dest = others.find((q) => /outr/i.test(q.name)) || others[others.length - 1];
      confirmSheet('Excluir categoria?', `Os lançamentos de "${c.name}" vão para "${dest.name}".`, 'Excluir', () => {
        for (const e of F().entries) if (e.cat === c.id) e.cat = dest.id;
        for (const b of F().bills) if (b.cat === c.id) b.cat = dest.id;
        F().categories = F().categories.filter((q) => q !== c); save();
      });
    }),
    onSubmit: (fd) => {
      const data = { name: fd.get('name').trim(), kind: fd.get('kind'), icon: fd.get('icon') || x.icon, color: fd.get('color') || x.color, limit: parseMoney(fd.get('limit')) };
      if (!data.name) return false;
      if (isNew) F().categories.push({ id: uid(), ...data }); else Object.assign(c, data);
      save(); toast('Categoria salva');
    },
  });
};

/* despesa fixa pausada: reativar ou excluir */
A.finBill = (el) => {
  const b = F().bills.find((x) => x.id === el.dataset.id); if (!b) return;
  choiceSheet(b.desc, `${money(b.amount)} · todo dia ${b.day}. Está pausada e não aparece nos meses.`, [
    { label: 'Reativar', cls: 'primary', run: () => { b.active = true; b.start = thisMonth(); save(); toast('Voltou a repetir todo mês'); } },
    { label: 'Excluir', cls: 'danger-ghost', run: () => { F().bills = F().bills.filter((x) => x !== b); save(); toast('Despesa fixa excluída'); } },
  ]);
};

export const routes = { financas: { render: renderFinance, tab: 'financas' } };
