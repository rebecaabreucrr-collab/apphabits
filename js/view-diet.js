// Dieta: meta de calorias (peso, altura, idade, atividade e objetivo), registro das refeições,
// busca de alimentos, scanner da tabela nutricional (leitura no próprio aparelho) e sugestões do que comer.
import { state, save } from './store.js';
import { esc, dateKey, addDays, fmtLong, uid } from './utils.js';
import { A, C, ui, sheet, rerender, toast, opt, confirmSheet, closeSheet, bar } from './ui.js';
import { FOODS } from './foods.js';

const W = () => window.MR_WP || null;
const D = () => (state.diet ||= { profile: null, log: {}, custom: [], weights: {} });
const MEAL_NAMES = { cafe: 'Café da manhã', almoco: 'Almoço', lanche: 'Lanche', jantar: 'Jantar' };
const ACT = { 1.2: 'Sedentária (quase não se exercita)', 1.375: 'Leve (1–3 treinos por semana)', 1.55: 'Moderada (3–5 treinos por semana)', 1.725: 'Intensa (6–7 treinos por semana)' };
const PACE = { 0.25: 'Devagar (−0,25 kg por semana)', 0.5: 'Normal (−0,5 kg por semana)', 0.75: 'Rápido (−0,75 kg por semana)' };
const r0 = (n) => Math.round(n);
const r1 = (n) => Math.round(n * 10) / 10;

/** meta do dia: Mifflin-St Jeor × atividade, ± ajuste do objetivo (7700 kcal ≈ 1 kg) */
export function dietTarget(p) {
  const bmr = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'm' ? 5 : -161);
  const tdee = bmr * p.activity;
  const adj = p.goal === 'perder' ? -(7700 * p.pace) / 7 : p.goal === 'ganhar' ? 300 : 0;
  const kcal = Math.max(p.sex === 'm' ? 1500 : 1200, r0(tdee + adj)); // nunca abaixo do mínimo seguro
  const prot = r0(p.weight * (p.goal === 'perder' ? 1.8 : 1.6));
  const fat = r0((kcal * 0.27) / 9);
  const carb = Math.max(0, r0((kcal - prot * 4 - fat * 9) / 4));
  return { bmr: r0(bmr), tdee: r0(tdee), kcal, prot, fat, carb };
}

/** lê a tabela nutricional (texto do OCR) e devolve os valores de UMA porção */
export function parseLabel(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const num = (s) => Number(String(s).replace(',', '.'));
  const t = norm(text);
  const pm = t.match(/por[cç]ao[^0-9]{0,25}(\d+[.,]?\d*)\s*(g|ml)\b/);
  const portion = pm ? num(pm[1]) : 0;
  const has100 = /\b100\s*(g|ml)\b/.test(t); // rótulo novo: coluna de 100 g e coluna da porção
  // valor da porção: no rótulo novo é a 2ª coluna (a 1ª é 100 g); no antigo, o único número
  const pick = (vals) => {
    if (!vals.length) return null;
    if (has100 && vals.length >= 2) return portion ? vals[1] : (vals[0]);
    return vals[0];
  };
  const per100 = has100 && !portion; // só achou a coluna de 100 g
  const find = (re) => {
    const l = lines.find((x) => re.test(norm(x))); if (!l) return null;
    const n = norm(l);
    const kc = [...n.matchAll(/(\d+[.,]?\d*)\s*kcal/g)].map((m) => num(m[1]));
    const vals = re.source.includes('energ') && kc.length ? kc
      : [...n.replace(/\(.*?\)/g, ' ').replace(/\d+\s*%/g, ' ').matchAll(/(\d+[.,]?\d*)/g)].map((m) => num(m[1]));
    return pick(vals);
  };
  const kcal = find(/valor energ|energia|calorias/);
  if (kcal == null) return null;
  return {
    portion: per100 ? 100 : portion || 100, kcal,
    carb: find(/carboidrato/) ?? 0, prot: find(/proteina/) ?? 0, fat: find(/gorduras? totais|lipideos|gorduras?\b/) ?? 0,
  };
}

/* ---------- registro ---------- */
const dayLog = (k) => (D().log[k] ||= []);
const sum = (list) => list.reduce((a, x) => ({ kcal: a.kcal + x.kcal, c: a.c + (x.c || 0), p: a.p + (x.p || 0), f: a.f + (x.f || 0) }), { kcal: 0, c: 0, p: 0, f: 0 });
function addEntry(k, meal, food, grams) {
  const m = grams / 100;
  dayLog(k).push({ id: uid(), meal, name: food.name, g: r0(grams), kcal: r0(food.kcal * m), c: r1(food.c * m), p: r1(food.p * m), f: r1(food.f * m) });
  save();
}
/** todos os alimentos, por 100 g: os da lista + os que você escaneou/criou */
function allFoods() {
  const base = FOODS.map(([name, kcal, p, c, f, pg, pl, u]) => ({ name, kcal, p, c, f, pg, pl, ...u }));
  return [...D().custom, ...base];
}
const nrm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const mealNow = () => { const h = new Date().getHours(); return h < 10 ? 'cafe' : h < 15 ? 'almoco' : h < 18 ? 'lanche' : 'jantar'; };

/* ---------- telas ---------- */
function setupForm(p) {
  const x = p || { sex: 'f', age: '', height: '', weight: '', goalWeight: '', activity: 1.375, goal: 'perder', pace: 0.5 };
  return `<form class="card form" id="diet-setup">
    <h2>${p ? 'Meus dados' : 'Vamos calcular a sua meta 🎯'}</h2>
    ${p ? '' : '<p class="small muted">Com esses dados o app calcula quantas calorias você precisa comer por dia para chegar no seu objetivo.</p>'}
    <div class="seg">${[['f', 'Mulher'], ['m', 'Homem']].map(([k, l]) => `<label><input type="radio" name="sex" value="${k}" ${x.sex === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="row gap"><label class="field grow"><span>Idade</span><input name="age" type="number" inputmode="numeric" min="14" max="100" required value="${x.age}"></label>
      <label class="field grow"><span>Altura (cm)</span><input name="height" type="number" inputmode="numeric" min="120" max="230" required value="${x.height}"></label></div>
    <div class="row gap"><label class="field grow"><span>Peso atual (kg)</span><input name="weight" inputmode="decimal" required value="${x.weight ? String(x.weight).replace('.', ',') : ''}"></label>
      <label class="field grow"><span>Peso desejado (kg)</span><input name="goalWeight" inputmode="decimal" value="${x.goalWeight ? String(x.goalWeight).replace('.', ',') : ''}"></label></div>
    <label class="field"><span>Atividade física</span><select name="activity">${Object.entries(ACT).map(([v, l]) => opt(v, l, String(x.activity))).join('')}</select></label>
    <label class="field"><span>Objetivo</span><select name="goal">${opt('perder', 'Perder peso', x.goal)}${opt('manter', 'Manter o peso', x.goal)}${opt('ganhar', 'Ganhar massa', x.goal)}</select></label>
    <label class="field"><span>Ritmo (para perder peso)</span><select name="pace">${Object.entries(PACE).map(([v, l]) => opt(v, l, String(x.pace))).join('')}</select></label>
    <button class="btn primary block">${p ? 'Salvar' : 'Calcular minha meta'}</button>
  </form>`;
}
function ring(eaten, goal) {
  const pct = Math.min(1, eaten / (goal || 1)); const R = 64, L = 2 * Math.PI * R;
  const left = goal - eaten;
  return `<div class="dt-ring"><svg viewBox="0 0 160 160"><circle cx="80" cy="80" r="${R}" class="dt-bg"/><circle cx="80" cy="80" r="${R}" class="dt-fg ${left < 0 ? 'over' : ''}" stroke-dasharray="${L}" stroke-dashoffset="${L * (1 - pct)}" transform="rotate(-90 80 80)"/></svg>
    <div><b>${Math.abs(r0(left))}</b><small>${left < 0 ? 'kcal acima' : 'kcal restantes'}</small></div></div>`;
}
function renderDiet() {
  const p = D().profile;
  if (!p || ui.dtEdit) return `<header class="page-head top"><h1>Dieta</h1>${p ? '<div class="ph-right"><button class="link" data-act="dtEditCancel">Voltar</button></div>' : ''}</header>${setupForm(p)}`;
  const t = dietTarget(p); const k = ui.dtDay || dateKey(); const log = dayLog(k); const tot = sum(log);
  const weeks = p.goal === 'perder' && p.goalWeight && p.goalWeight < p.weight ? Math.ceil((p.weight - p.goalWeight) / p.pace) : 0;
  const macro = (l, v, g, cls) => `<div class="dt-mac"><small>${l}</small><b>${r0(v)}<span>/${g} g</span></b>${bar(v / (g || 1), cls)}</div>`;
  return `<header class="page-head top"><h1>Dieta</h1><div class="ph-right"><button class="link" data-act="dtEdit">Meus dados</button></div></header>
  <div class="rep-nav"><button class="icon-btn" data-act="dtDay" data-n="-1" aria-label="Dia anterior">‹</button><b>${k === dateKey() ? 'Hoje' : fmtLong(k)}</b>
    <button class="icon-btn" data-act="dtDay" data-n="1" aria-label="Próximo dia" ${k >= dateKey() ? 'disabled' : ''}>›</button></div>
  <section class="card dt-sum">${ring(tot.kcal, t.kcal)}
    <div class="dt-side"><div><small>Meta</small><b>${t.kcal}</b></div><div><small>Comido</small><b>${r0(tot.kcal)}</b></div></div>
    <div class="dt-macs">${macro('Carboidratos', tot.c, t.carb, '')}${macro('Proteínas', tot.p, t.prot, '')}${macro('Gorduras', tot.f, t.fat, '')}</div>
  </section>
  <div class="row gap"><button class="btn primary grow dt-plate" data-act="dtScanMenu">📷 Escanear</button>
    <button class="btn ghost grow" data-act="dtAdd" data-m="${k === dateKey() ? mealNow() : 'almoco'}">🔍 Buscar alimento</button></div>
  ${ui.dtBusy ? `<p class="small muted mt">${esc(ui.dtBusy)}</p>` : ''}
  ${Object.entries(MEAL_NAMES).map(([m, name]) => { const xs = log.filter((x) => x.meal === m); const s = sum(xs);
    return `<section class="card dt-meal"><div class="card-head"><h2>${name}</h2><small>${r0(s.kcal)} kcal</small></div>
      ${xs.length ? `<ul class="dt-list">${xs.map((x) => `<li><div class="grow" data-act="dtRename" data-id="${x.id}" role="button" tabindex="0"><b>${esc(x.name)}</b><small>${x.g} g · C ${r0(x.c)} · P ${r0(x.p)} · G ${r0(x.f)}</small></div><b class="dt-k">${x.kcal}</b>
        <button class="icon-btn sm" data-act="dtDel" data-id="${x.id}" aria-label="Tirar">✕</button></li>`).join('')}</ul>` : ''}
      <button class="link" data-act="dtAdd" data-m="${m}">+ Adicionar alimento</button></section>`; }).join('')}
  <section class="card small muted dt-info">Seu gasto diário estimado: <b>${t.tdee} kcal</b> (metabolismo basal ${t.bmr} kcal).
    ${p.goal === 'perder' ? `Comendo ${t.kcal} kcal por dia você perde cerca de ${String(p.pace).replace('.', ',')} kg por semana${weeks ? ` — dá para chegar em ${String(p.goalWeight).replace('.', ',')} kg em umas ${weeks} semanas` : ''}.` : p.goal === 'ganhar' ? 'A meta tem um pouco a mais para ganhar massa com treino.' : 'A meta mantém o seu peso.'}
    Valores dos alimentos são aproximados. Em caso de dieta especial, gestação ou doença, siga a orientação de nutricionista.</section>`;
}

/* ---------- ações ---------- */
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'diet-setup') return;
  e.preventDefault();
  const fd = new FormData(e.target); const n = (k) => Number(String(fd.get(k) || '').replace(',', '.'));
  const p = { sex: fd.get('sex') || 'f', age: n('age'), height: n('height'), weight: n('weight'), goalWeight: n('goalWeight') || 0, activity: n('activity'), goal: fd.get('goal'), pace: n('pace') || 0.5 };
  if (!(p.age >= 14 && p.height >= 120 && p.weight >= 30)) { toast('Confira idade, altura e peso'); return; }
  const old = D().profile; D().profile = p; ui.dtEdit = false;
  if (!old || old.weight !== p.weight) D().weights[dateKey()] = p.weight; // histórico do peso
  save(); toast(`Sua meta: ${dietTarget(p).kcal} kcal por dia 🎯`); rerender();
});
A.dtEdit = () => { ui.dtEdit = true; rerender(); };
A.dtEditCancel = () => { ui.dtEdit = false; rerender(); };
A.dtDay = (el) => { const k = addDays(ui.dtDay || dateKey(), Number(el.dataset.n)); if (k > dateKey()) return; ui.dtDay = k; rerender(); };
A.dtDel = (el) => { const k = ui.dtDay || dateKey(); D().log[k] = dayLog(k).filter((x) => x.id !== el.dataset.id); save(); rerender(); };
/** medidas de um alimento: [chave, nome, gramas por 1]; colheres e xícara usam o peso próprio do alimento ou um padrão */
export function unitsFor(f) {
  const liquid = /ml|copo|lata|x[ií]cara/i.test(f.pl || '');
  const u = [];
  const pl = f.pl || ''; const same = (re) => re.test(pl); // a porção já é essa medida: não repete
  if (f.pg) u.push(['p', pl ? (pl.includes('(') ? pl : `${pl} (${f.pg} g)`) : `porção (${f.pg} g)`, f.pg]);
  if ((f.un || same(/^1 unidade/i)) && !same(/^1 unidade/i)) u.push(['un', `unidade (${f.un} g)`, f.un]);
  u.push(['g', 'gramas', 1], ['kg', 'quilos', 1000]);
  if (liquid) u.push(['ml', 'ml', 1], ['L', 'litros', 1000]);
  const cs = f.cs || 15; const cc = f.cc || Math.round(cs / 3); const xi = f.xi || (liquid ? 240 : 160);
  if (!same(/^1 colher de sopa/i)) u.push(['cs', `colher de sopa (${cs} g)`, cs]);
  if (!same(/^1 colher de ch/i)) u.push(['cc', `colher de chá (${cc} g)`, cc]);
  if (!same(/^1 x[ií]cara/i)) u.push(['xi', `xícara (${xi} ${liquid ? 'ml' : 'g'})`, xi]);
  return u;
}
const defQty = (k, f) => (k === 'g' || k === 'ml' ? f.pg || 100 : k === 'kg' ? 0.1 : k === 'L' ? 0.2 : 1);
/** quanto comeu de um alimento (em qualquer medida) */
function amountSheet(f, meal) {
  const units = unitsFor(f); const gOf = (k) => units.find((x) => x[0] === k)?.[2] || 1;
  sheet(f.name, `<form class="form">
    <p class="small muted">${f.kcal} kcal em 100 g · C ${f.c} g · P ${f.p} g · G ${f.f} g</p>
    <label class="field"><span>Nome</span><input name="name" value="${esc(f.name)}" required></label>
    <label class="field"><span>Refeição</span><select name="meal">${Object.entries(MEAL_NAMES).map(([k, l]) => opt(k, l, meal)).join('')}</select></label>
    <div class="row gap"><label class="field dt-qf"><span>Quanto</span><input name="q" inputmode="decimal" value="${defQty(units[0][0], f)}"></label>
      <label class="field grow"><span>Medida</span><select name="u">${units.map(([k, l]) => opt(k, l, units[0][0])).join('')}</select></label></div>
    <p class="dt-calc" id="dt-calc"></p>
    <button class="btn primary block">Adicionar</button></form>`, {
    onMount: (root) => {
      const q = root.querySelector('[name=q]'); const u = root.querySelector('[name=u]');
      const calc = () => { const g = (Number(String(q.value).replace(',', '.')) || 0) * gOf(u.value);
        root.querySelector('#dt-calc').textContent = `${r0(g)} g = ${r0(f.kcal * g / 100)} kcal · C ${r0(f.c * g / 100)} · P ${r0(f.p * g / 100)} · G ${r0(f.f * g / 100)}`; };
      q.addEventListener('input', calc); u.addEventListener('change', () => { q.value = String(defQty(u.value, f)).replace('.', ','); calc(); }); calc();
    },
    onSubmit: (fd) => {
      const g = (Number(String(fd.get('q')).replace(',', '.')) || 0) * gOf(fd.get('u'));
      if (!(g > 0)) { toast('Informe a quantidade'); return false; }
      const name = String(fd.get('name') || '').trim() || f.name;
      addEntry(ui.dtDay || dateKey(), fd.get('meal'), { ...f, name }, g); toast(`${name} adicionado ✓`);
      return undefined;
    },
  });
}
const resultsHtml = (q) => {
  const n = nrm(q.trim());
  const list = allFoods().filter((f) => !n || nrm(f.name).includes(n)).slice(0, 40);
  return list.length ? list.map((f) => `<li data-act="dtPick" data-n="${esc(f.name)}"><div class="grow"><b>${esc(f.name)}</b><small>${f.pl ? `${esc(f.pl)} · ${r0(f.kcal * f.pg / 100)} kcal` : `${f.kcal} kcal / 100 g`}</small></div><span class="t-go">›</span></li>`).join('')
    : `<li class="muted small">Não achei "${esc(q)}". Escaneie a tabela da embalagem ou cadastre abaixo.</li>`;
};
A.dtAdd = (el) => {
  ui.dtMeal = el.dataset.m || mealNow();
  sheet(`Adicionar ao ${MEAL_NAMES[ui.dtMeal].toLowerCase()}`, `<input class="dt-q" id="dt-q" placeholder="Buscar alimento (ex.: arroz, frango, banana)" autocomplete="off">
    <ul class="mini-list dt-res" id="dt-res">${resultsHtml('')}</ul>
    <button class="btn ghost block" data-act="dtNew">✏️ Cadastrar alimento</button>`, {
    onMount: (root) => { const i = root.querySelector('#dt-q'); i.addEventListener('input', () => { root.querySelector('#dt-res').innerHTML = resultsHtml(i.value); }); setTimeout(() => i.focus(), 50); },
  });
};
A.dtPick = (el) => { const f = allFoods().find((x) => x.name === el.dataset.n); if (f) amountSheet(f, ui.dtMeal || mealNow()); };
/** cadastrar (ou conferir o que o scanner leu): valores de UMA porção */
function foodSheet(v = {}) {
  sheet(v.kcal != null ? 'Conferir o que li' : 'Cadastrar alimento', `<form class="form">
    ${v.kcal != null ? '<p class="small muted">Confira os números com a embalagem antes de salvar.</p>' : ''}
    <label class="field"><span>Nome</span><input name="name" required value="${esc(v.name || '')}" placeholder="Ex.: Iogurte proteico morango"></label>
    <div class="row gap"><label class="field grow"><span>Porção (g ou ml)</span><input name="pg" inputmode="decimal" required value="${v.portion || ''}"></label>
      <label class="field grow"><span>Calorias da porção</span><input name="kcal" inputmode="decimal" required value="${v.kcal ?? ''}"></label></div>
    <div class="row gap"><label class="field grow"><span>Carbo (g)</span><input name="c" inputmode="decimal" value="${v.carb ?? ''}"></label>
      <label class="field grow"><span>Proteína (g)</span><input name="p" inputmode="decimal" value="${v.prot ?? ''}"></label>
      <label class="field grow"><span>Gordura (g)</span><input name="f" inputmode="decimal" value="${v.fat ?? ''}"></label></div>
    <button class="btn primary block">Salvar e escolher a quantidade</button></form>`, {
    onSubmit: (fd) => {
      const n = (k) => Number(String(fd.get(k) || '').replace(',', '.')) || 0; const pg = n('pg'); const k100 = 100 / (pg || 100);
      if (!pg || !(n('kcal') >= 0)) { toast('Preencha porção e calorias'); return false; }
      const f = { name: String(fd.get('name')).trim(), pg, pl: '1 porção', kcal: r1(n('kcal') * k100), c: r1(n('c') * k100), p: r1(n('p') * k100), f: r1(n('f') * k100), mine: true };
      D().custom = [f, ...D().custom.filter((x) => x.name !== f.name)]; save();
      setTimeout(() => amountSheet(f, ui.dtMeal || mealNow()), 0);
      return false;
    },
  });
}
A.dtNew = () => foodSheet();
A.dtRename = (el) => {
  const k = ui.dtDay || dateKey(); const x = dayLog(k).find((y) => y.id === el.dataset.id); if (!x) return;
  sheet('Editar nome', `<form class="form"><label class="field"><span>Nome do alimento</span><input name="name" value="${esc(x.name)}" required></label>
    <p class="small muted">${x.g} g · ${x.kcal} kcal</p><button class="btn primary block">Salvar</button></form>`, {
    onSubmit: (fd) => { const n = String(fd.get('name') || '').trim(); if (!n) return false; x.name = n; save(); toast('Nome atualizado ✓'); return undefined; },
  });
};
A.dtScanMenu = () => sheet('O que você quer escanear?', `
  <label class="btn primary block dt-scan-opt">🍽️ Prato de comida<small>a foto do prato: o app reconhece os alimentos e calcula</small><input type="file" accept="image/*" hidden data-change="dtPlate"></label>
  <label class="btn ghost block dt-scan-opt">🏷️ Tabela nutricional<small>da embalagem: depois você diz quanto usou e o app calcula</small><input type="file" accept="image/*" hidden data-change="dtScan"></label>`);
C.dtScan = async (el) => {
  const file = el.files?.[0]; el.value = ''; if (!file) return; closeSheet();
  ui.dtBusy = 'Lendo a tabela nutricional…'; rerender();
  try {
    // com a chave do Google no WordPress, quem lê é o Gemini (acerta bem mais que o leitor do celular)
    if (W()?.rest) {
      const { resizePhoto } = await import('./photos.js');
      const res = await fetch(W().rest + 'comida', { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': W().nonce, 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: await resizePhoto(file, 1600), mode: 'tabela' }) }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (res?.ok) {
        ui.dtBusy = ''; rerender(); ui.dtMeal = mealNow();
        const x = data.items?.[0];
        if (!x) { toast(data.note || 'Não achei a tabela nutricional nessa foto. Tente mais perto, ou digite.'); return foodSheet(); }
        return foodSheet({ name: x.name === 'Produto' ? '' : x.name, portion: x.g || 100, kcal: x.kcal, carb: x.c, prot: x.p, fat: x.f });
      }
      if (res && res.status !== 400) { ui.dtBusy = ''; rerender(); return toast(data.message || `Erro ${res.status}`); } // 400 = sem chave: usa o leitor do celular
    }
    const { ocr, prepImage } = await import('./finance-import.js');
    const text = await ocr(await prepImage(file), (m) => { ui.dtBusy = m; });
    const v = parseLabel(text);
    ui.dtBusy = ''; rerender(); ui.dtMeal = mealNow();
    if (!v) { toast('Não consegui ler as calorias. Tente mais perto e com luz, ou digite.'); return foodSheet(); }
    foodSheet(v);
  } catch (err) { ui.dtBusy = ''; rerender(); toast(err.message || 'Não consegui ler a foto'); }
};

/* ---------- scanner de prato (Google Gemini, pelo WordPress) ---------- */
C.dtPlate = async (el) => {
  const file = el.files?.[0]; el.value = ''; if (!file) return; closeSheet();
  if (!W()?.rest) return sheet('Scanner de prato', '<p>O scanner de prato funciona quando o app é aberto pelo endereço do WordPress (seusite.com.br/minha-rotina/), porque é lá que fica a ligação com o Google.</p>');
  ui.dtBusy = 'Analisando o prato… (uns 5 a 15 segundos)'; rerender();
  try {
    const { resizePhoto } = await import('./photos.js');
    const photo = await resizePhoto(file, 1024);
    const res = await fetch(W().rest + 'comida', { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': W().nonce, 'Content-Type': 'application/json' }, body: JSON.stringify({ image: photo }) });
    const data = await res.json().catch(() => ({}));
    ui.dtBusy = ''; rerender();
    if (!res.ok) return toast(data.message || `Erro ${res.status}`);
    if (!data.items?.length) return toast(data.note || 'Não reconheci comida nessa foto. Tente de cima, com o prato inteiro.');
    plateSheet(data.items, photo, data.note);
  } catch (err) { ui.dtBusy = ''; rerender(); toast(err.message || 'Não consegui analisar a foto'); }
};
/** conferir o que o scanner viu: dá para mudar nome e gramas (as calorias acompanham) e tirar itens */
function plateSheet(items, photo, note) {
  const row = (x, i) => `<fieldset class="dt-pi" data-i="${i}"><label class="toggle-line"><input type="checkbox" name="inc" value="${i}" checked><span><input class="dt-pn" name="n${i}" value="${esc(x.name)}" aria-label="Alimento"></span></label>
    <div class="row gap"><label class="field grow"><span>Gramas</span><input name="g${i}" inputmode="decimal" value="${x.g}"></label><p class="dt-pk grow" id="dt-pk${i}"></p></div></fieldset>`;
  sheet('O que tem no prato', `<form class="form">
    <img class="dt-photo" src="${photo}" alt="Foto do prato">
    ${note ? `<p class="small muted">${esc(note)}</p>` : ''}
    <p class="small muted">Estimativa pela foto. Confira as quantidades: mudando os gramas, as calorias acompanham.</p>
    ${items.map(row).join('')}
    <p class="dt-calc" id="dt-ptot"></p>
    <label class="field"><span>Refeição</span><select name="meal">${Object.entries(MEAL_NAMES).map(([k, l]) => opt(k, l, mealNow())).join('')}</select></label>
    <button class="btn primary block">Adicionar ao dia</button></form>`, {
    onMount: (root) => {
      const calc = () => {
        let tot = 0;
        items.forEach((x, i) => { const g = Number(String(root.querySelector(`[name=g${i}]`).value).replace(',', '.')) || 0; const k = x.g ? g / x.g : 0;
          root.querySelector(`#dt-pk${i}`).textContent = `${r0(x.kcal * k)} kcal · C ${r0(x.c * k)} · P ${r0(x.p * k)} · G ${r0(x.f * k)}`;
          if (root.querySelector(`[name=inc][value="${i}"]`).checked) tot += x.kcal * k; });
        root.querySelector('#dt-ptot').textContent = `Total: ${r0(tot)} kcal`;
      };
      root.querySelector('form').addEventListener('input', calc); root.querySelector('form').addEventListener('change', calc); calc();
    },
    onSubmit: (fd) => {
      const day = ui.dtDay || dateKey(); let n = 0;
      for (const i of fd.getAll('inc').map(Number)) {
        const x = items[i]; const g = Number(String(fd.get(`g${i}`)).replace(',', '.')) || 0; const k = x.g ? g / x.g : 0; if (!g) continue;
        dayLog(day).push({ id: uid(), meal: fd.get('meal'), name: String(fd.get(`n${i}`) || x.name).trim(), g: r0(g), kcal: r0(x.kcal * k), c: r1(x.c * k), p: r1(x.p * k), f: r1(x.f * k) }); n++;
      }
      save(); toast(`${n} alimento(s) adicionado(s) ✓`);
    },
  });
}

/** tile da tela inicial */
export function dietTile() {
  const p = D().profile;
  if (!p) return `<a class="tile t-emerald" href="#/dieta"><span class="tile-ico">🍎</span><div><b>Dieta</b><small>calcule sua meta</small></div></a>`;
  const t = dietTarget(p); const tot = sum(dayLog(dateKey()));
  return `<a class="tile t-emerald" href="#/dieta"><span class="tile-ico">🍎</span><div><b>${r0(t.kcal - tot.kcal)} kcal restantes</b><small>${r0(tot.kcal)} de ${t.kcal} kcal hoje</small>${bar(tot.kcal / t.kcal)}</div></a>`;
}

export const routes = { dieta: { render: renderDiet, tab: 'dieta' } };
