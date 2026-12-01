// Dieta: meta de calorias (peso, altura, idade, atividade e objetivo), registro das refeições,
// busca de alimentos, scanner da tabela nutricional (leitura no próprio aparelho) e sugestões do que comer.
import { state, save } from './store.js';
import { esc, dateKey, addDays, fmtLong, uid } from './utils.js';
import { A, C, ui, sheet, rerender, toast, opt, confirmSheet, closeSheet, bar } from './ui.js';
import { FOODS, MEALS } from './foods.js';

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
  const base = FOODS.map(([name, kcal, p, c, f, pg, pl]) => ({ name, kcal, p, c, f, pg, pl }));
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
/* ---------- cardápio do dia: uma refeição de cada tipo, girando por dia, no tamanho da sua meta ---------- */
const SHARE = { cafe: 0.25, almoco: 0.35, lanche: 0.15, jantar: 0.25 }; // parte da meta em cada refeição
const dayNum = (k) => Math.round(new Date(k + 'T12:00').getTime() / 86400000);
function menuMeal(k, meal, kcalGoal) {
  const list = MEALS.filter((x) => x.meal === meal);
  const idea = list[(dayNum(k) + (D().swap?.[k]?.[meal] || 0)) % list.length];
  const foods = Object.fromEntries(allFoods().map((f) => [f.name, f]));
  const base = idea.items.reduce((a, [n, q]) => a + foods[n].kcal * foods[n].pg * q / 100, 0);
  const fac = Math.min(1.8, Math.max(0.6, (kcalGoal * SHARE[meal]) / base)); // porção maior ou menor conforme a meta
  const items = idea.items.map(([n, q]) => { const f = foods[n]; const g = Math.max(5, Math.round((f.pg * q * fac) / 5) * 5); return { f, g, kcal: r0(f.kcal * g / 100) }; });
  return { name: idea.name, items, kcal: items.reduce((a, x) => a + x.kcal, 0) };
}
function menuCard(k, t) {
  const meals = Object.keys(MEAL_NAMES).map((m) => ({ m, ...menuMeal(k, m, t.kcal) }));
  const log = dayLog(k);
  return `<section class="card dt-menu"><div class="card-head"><h2>📋 Cardápio do dia</h2><small>${meals.reduce((a, x) => a + x.kcal, 0)} kcal · meta ${t.kcal}</small></div>
    <p class="small muted">Feito para a sua meta, com refeições diferentes a cada dia. Troque o que não quiser.</p>
    ${meals.map((x) => `<div class="dt-mm"><div class="row between"><b>${MEAL_NAMES[x.m]}</b><small>${x.kcal} kcal</small></div>
      <p class="dt-mn">${esc(x.name)}</p>
      <ul>${x.items.map((i) => `<li>${esc(i.f.name)} <span>· ${i.g} g · ${i.kcal} kcal</span></li>`).join('')}</ul>
      <div class="row gap"><button class="btn small ghost" data-act="dtSwap" data-m="${x.m}">🔄 Trocar</button>
        ${log.some((e) => e.meal === x.m) ? '<small class="muted">✓ refeição já lançada</small>' : `<button class="btn small" data-act="dtMenuAdd" data-m="${x.m}">✓ Comi isso</button>`}</div></div>`).join('')}
  </section>`;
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
  <label class="btn primary block dt-plate">📷 Fotografar o prato<input type="file" accept="image/*" capture="environment" hidden data-change="dtPlate"></label>
  <div class="row gap mt"><label class="btn ghost grow">Tabela nutricional<input type="file" accept="image/*" capture="environment" hidden data-change="dtScan"></label>
    <button class="btn ghost grow" data-act="dtAdd" data-m="${k === dateKey() ? mealNow() : 'almoco'}">🔍 Buscar</button></div>
  ${ui.dtBusy ? `<p class="small muted mt">${esc(ui.dtBusy)}</p>` : ''}
  ${Object.entries(MEAL_NAMES).map(([m, name]) => { const xs = log.filter((x) => x.meal === m); const s = sum(xs);
    return `<section class="card dt-meal"><div class="card-head"><h2>${name}</h2><small>${r0(s.kcal)} kcal</small></div>
      ${xs.length ? `<ul class="dt-list">${xs.map((x) => `<li><div class="grow"><b>${esc(x.name)}</b><small>${x.g} g · C ${r0(x.c)} · P ${r0(x.p)} · G ${r0(x.f)}</small></div><b class="dt-k">${x.kcal}</b>
        <button class="icon-btn sm" data-act="dtDel" data-id="${x.id}" aria-label="Tirar">✕</button></li>`).join('')}</ul>` : ''}
      <button class="link" data-act="dtAdd" data-m="${m}">+ Adicionar alimento</button></section>`; }).join('')}
  ${menuCard(k, t)}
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
A.dtSwap = (el) => { const k = ui.dtDay || dateKey(); const sw = ((D().swap ||= {})[k] ||= {}); sw[el.dataset.m] = (sw[el.dataset.m] || 0) + 1; save(); rerender(); };
A.dtMenuAdd = (el) => {
  const k = ui.dtDay || dateKey(); const x = menuMeal(k, el.dataset.m, dietTarget(D().profile).kcal);
  for (const i of x.items) addEntry(k, el.dataset.m, i.f, i.g);
  toast(`${MEAL_NAMES[el.dataset.m]} lançado ✓`); rerender();
};
/** quanto comeu de um alimento (porções ou gramas) */
function amountSheet(f, meal) {
  sheet(f.name, `<form class="form">
    <p class="small muted">${f.kcal} kcal em 100 g · C ${f.c} g · P ${f.p} g · G ${f.f} g</p>
    <label class="field"><span>Refeição</span><select name="meal">${Object.entries(MEAL_NAMES).map(([k, l]) => opt(k, l, meal)).join('')}</select></label>
    <div class="row gap"><label class="field grow"><span>Quantidade</span><input name="q" inputmode="decimal" value="1"></label>
      <label class="field grow"><span>Medida</span><select name="u">${f.pg ? opt('p', f.pl ? `${f.pl} (${f.pg} g)` : `porção (${f.pg} g)`, 'p') : ''}${opt('g', 'gramas', f.pg ? '' : 'g')}</select></label></div>
    <p class="dt-calc" id="dt-calc"></p>
    <button class="btn primary block">Adicionar</button></form>`, {
    onMount: (root) => {
      const calc = () => { const q = Number(String(root.querySelector('[name=q]').value).replace(',', '.')) || 0; const g = root.querySelector('[name=u]').value === 'p' ? q * f.pg : q;
        root.querySelector('#dt-calc').textContent = `${r0(g)} g = ${r0(f.kcal * g / 100)} kcal`; };
      root.querySelector('[name=q]').addEventListener('input', calc); root.querySelector('[name=u]').addEventListener('change', (e) => { if (e.target.value === 'g') root.querySelector('[name=q]').value = f.pg || 100; else root.querySelector('[name=q]').value = 1; calc(); });
      if (!f.pg) root.querySelector('[name=q]').value = 100; calc();
    },
    onSubmit: (fd) => {
      const q = Number(String(fd.get('q')).replace(',', '.')) || 0; const g = fd.get('u') === 'p' ? q * f.pg : q;
      if (!(g > 0)) { toast('Informe a quantidade'); return false; }
      addEntry(ui.dtDay || dateKey(), fd.get('meal'), f, g); toast(`${f.name} adicionado ✓`);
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
C.dtScan = async (el) => {
  const file = el.files?.[0]; el.value = ''; if (!file) return;
  ui.dtBusy = 'Lendo a tabela nutricional…'; rerender();
  try {
    const { ocr, prepImage } = await import('./finance-import.js');
    const text = await ocr(await prepImage(file), (m) => { ui.dtBusy = m; });
    const v = parseLabel(text);
    ui.dtBusy = ''; rerender(); ui.dtMeal = mealNow();
    if (!v) { toast('Não consegui ler as calorias. Tente mais perto e com luz, ou digite.'); return foodSheet(); }
    foodSheet(v);
  } catch (err) { ui.dtBusy = ''; rerender(); toast(err.message || 'Não consegui ler a foto'); }
};

/* ---------- scanner de prato (Google Gemini, pelo WordPress) ---------- */
const W = () => window.MR_WP || null;
C.dtPlate = async (el) => {
  const file = el.files?.[0]; el.value = ''; if (!file) return;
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
