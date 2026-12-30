// Aba "Mais": rotina fixa, treinos, perfil, backup e instalação.
import { state, save, replaceState, resetState } from './store.js';
import { esc, WD, WD_FULL, dateKey, uid } from './utils.js';
import { A, C, ui, sheet, rerender, toast, pageHead, opt, pick, fold, confirmSheet, go, leave } from './ui.js';
import { taskSheet, avatarHtml, photoToDataUrl } from './forms.js';
import { COLORS, TASK_TYPES, TAB_DEFS, DASH, DASH_NAMES, CARD_NAMES, SQUARE_NAMES, defaultHome, defaultState, PHRASES } from './defaults.js';
import { svg } from './icons.js';
import { authEnabled, isLoggedIn, currentUser, changePassword } from './auth.js';
import { APP_VERSION } from './config.js';
import { syncInfo, syncNow } from './sync.js';
import { toMin } from './utils.js';
import { trainDays, workoutFor } from './logic.js';
import { applyLook, colorsNow, PALETTES, ORIGINAL, FONTS, SIZES, isHex, lightBg } from './look.js';
import { S, dragHandle, trashBtn, swipeActs, closeSwipe } from './drag.js';

const item = (href, icon, title, sub, color = 'rose') => `<a class="menu-item" href="${href}"><span class="t-icon bg-soft-${color}">${icon}</span>
  <div class="grow"><b>${title}</b><small>${sub}</small></div><span class="t-go">›</span></a>`;

/* telas que não estão na barra de baixo (o Desafio fica dentro de Metas) */
const SCREEN_COLORS = { agenda: 'sky', dieta: 'emerald', metas: 'violet', estudo: 'sky', ingles: 'violet', financas: 'violet', relatorio: 'pink', sono: 'sky', leitura: 'orange', skincare: 'pink', cabelo: 'rose', ciclo: 'pink', remedios: 'violet', treinos: 'rose', rotina: 'violet' };
const otherScreens = () => OPTIONAL_TABS.filter((id) => id !== 'desafio' && !state.settings.tabs.some((t) => t.id === id));
const isInstalled = () => window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;

function renderMore() {
  const si = syncInfo(), list = otherScreens();
  return `<header class="page-head top"><h1>Mais</h1></header>
  <section class="card profile-card">
    <div class="photo-wrap">
      <label class="photo-pick" aria-label="Escolher foto">${avatarHtml('big')}<span class="photo-badge">📷</span>
        <input type="file" accept="image/*" data-change="profilePhoto" hidden></label>
      ${state.profile.photo ? '<button class="link small" data-act="photoRemove">Remover foto</button>' : ''}
    </div>
    <label class="field grow"><span>Seu nome</span><input value="${esc(state.profile.name)}" data-change="profileName" placeholder="Seu nome"></label>
  </section>
  ${list.length ? `<h3 class="sec-title">Outras telas</h3>
  <nav class="more-grid" aria-label="Outras telas">${list.map((id) => `<a href="#/${id}"><span class="t-icon bg-soft-${SCREEN_COLORS[id] || 'rose'}">${svg(TAB_DEFS[id].icon)}</span><b>${TAB_DEFS[id].label}</b></a>`).join('')}</nav>` : ''}
  <h3 class="sec-title">Configurações</h3>
  <section class="card menu">
    ${item('#/aparencia', '🎨', 'Aparência', `Cores, letra e ${{ auto: 'tema automático', light: 'tema claro', dark: 'tema escuro' }[state.settings.theme]}`, 'violet')}
    ${item('#/inicio-config', '🧩', 'Tela Hoje', 'O que aparece e em que ordem', 'sky')}
    ${item('#/abas', '📱', 'Barra de baixo', state.settings.tabs.map((t) => esc(t.label)).join(', ') || 'só Hoje e Mais', 'rose')}
    ${item('#/config', '⚙️', 'Backup e conta', si.enabled ? (si.error ? '<span class="late-txt">Sincronização com erro</span>' : 'Sincronização ativa') : 'Salvar e restaurar seus dados', 'slate')}
  </section>
  <button class="btn ghost block" data-act="forceUpdate">🔄 Atualizar o app agora</button>
  <p class="center small muted">Versão ${APP_VERSION}</p>`;
}
C.profilePhoto = async (el) => {
  const f = el.files?.[0]; if (!f) return;
  try { state.profile.photo = await photoToDataUrl(f); save(); toast('Foto salva 💜'); rerender(); }
  catch (e) { toast(e.message); }
};
A.photoRemove = () => confirmSheet('Remover foto?', 'Volta a aparecer a inicial do seu nome.', 'Remover', () => { delete state.profile.photo; save(); });
A.logoutAsk = () => confirmSheet('Sair da conta?', 'Seus dados continuam salvos neste aparelho. Para ver de novo, é só entrar com o mesmo e-mail.', 'Sair', () => A.logout());
A.pwChange = () => sheet('Trocar senha', `<form class="form">
  <label class="field"><span>Nova senha</span><input type="password" name="pw" minlength="6" required autocomplete="new-password" placeholder="mínimo 6 caracteres"></label>
  <button class="btn primary block">Salvar</button></form>`, {
  onSubmit: (fd) => {
    const pw = String(fd.get('pw') || '');
    if (pw.length < 6) { toast('A senha precisa ter pelo menos 6 caracteres'); return false; }
    changePassword(pw).then(() => toast('Senha alterada 💜')).catch((e) => toast(e.message));
  },
});
A.forceUpdate = async () => {
  toast('Atualizando… seus dados continuam salvos');
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = (await caches?.keys?.()) || [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch { /* segue */ }
  const q = new URLSearchParams(location.search); q.set('v', Date.now());
  setTimeout(() => location.replace(location.pathname + '?' + q.toString() + '#/mais'), 600);
};
function syncCard() {
  const si = syncInfo();
  if (!si.enabled) return `<section class="card sync-card"><div class="menu-item"><span class="t-icon bg-soft-sky">🔄</span><div class="grow"><b>Sincronizar celular e PC</b>
    <small>Abra o app pelo seu WordPress (seusite.com/minha-rotina/) e instale de lá no iPhone. Assim tudo fica igual nos dois aparelhos.</small></div></div></section>`;
  const t = si.last ? new Date(si.last).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  return `<section class="card sync-card"><div class="menu-item"><span class="t-icon bg-soft-sky">🔄</span><div class="grow"><b>Sincronização ${si.error ? 'com erro' : 'ativa'}</b>
    <small>${si.error ? esc(si.error) : t ? `Tudo salvo no WordPress · última às ${t}` : 'Conectando…'}</small></div>
    <button class="btn small ghost" data-act="syncNow">Sincronizar</button></div></section>`;
}
A.syncNow = async () => { toast('Sincronizando…'); await syncNow(); rerender(); const si = syncInfo(); toast(si.error ? si.error : 'Sincronizado ✓'); };

/* ---------- Aparência ---------- */
const LOOK = [['main', 'Cor principal'], ['accent', 'Cor de destaque'], ['bg', 'Cor de fundo']];
/** nome da combinação pronta que está em uso ('' = cores próprias) */
const paletteNow = () => { const c = colorsNow().join().toUpperCase(); return (!state.settings.look && state.settings.layout) || Object.keys(PALETTES).find((k) => PALETTES[k].slice(1).join() === c) || ''; };
function renderLook() {
  const st = state.settings, now = colorsNow(), pal = paletteNow();
  return `${pageHead('Aparência', '#/mais')}
  <section class="card look">
    <div class="look-grid">${LOOK.map(([k, l], i) => `<div class="field"><span>${l}</span><div class="color-box"><label class="cb-dot" style="background:${now[i]}"><input type="color" value="${now[i].toLowerCase()}" data-change="lookColor" data-k="${k}" aria-label="${l}"></label>
      <input class="cb-code" value="${now[i]}" maxlength="7" autocapitalize="characters" autocomplete="off" spellcheck="false" data-change="lookColor" data-k="${k}" aria-label="Código da ${l.toLowerCase()}"></div></div>`).join('')}</div>
    <div class="field mt"><span>Tema</span><div class="seg">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([k, l]) => `<button class="${st.theme === k ? 'on' : ''}" data-act="setTheme" data-t="${k}">${l}</button>`).join('')}</div></div>
    <div class="look-two"><label class="field"><span>Tipo de letra</span><select data-change="lookSet" data-k="font">${Object.entries(FONTS).map(([k, l]) => opt(k, l, st.font)).join('')}</select></label>
      <label class="field"><span>Tamanho do texto</span><select data-change="lookSet" data-k="size">${SIZES.map((n) => opt(n, n, st.size)).join('')}</select></label></div>
    <label class="field mt"><span>Cores prontas</span><select data-change="lookPalette">${pal ? '' : opt('', 'Minhas cores', '')}${Object.entries(PALETTES).map(([k, [n]]) => opt(k, n, pal)).join('')}</select></label>
    <div class="look-try"><b>Como fica</b><p class="muted">Texto de exemplo com a letra escolhida.</p><div class="row gap wrap"><button class="btn small primary" type="button">Botão</button><button class="chip on" type="button">Marcado</button><span class="link">Destaque</span></div></div>
  </section>
  <p class="small muted">Automático segue o claro ou escuro do aparelho. No tema escuro o fundo fica escuro, com um toque da sua cor principal.</p>`;
}
const lookObj = () => { const [main, accent, bg] = colorsNow(); return { main, accent, bg }; };
C.lookColor = (el) => {
  let v = el.value.trim().toUpperCase(); if (v && v[0] !== '#') v = `#${v}`;
  if (!isHex(v)) { toast('Use um código de cor como #04316A'); return rerender(); }
  if (el.dataset.k === 'bg') { const l = lightBg(v); if (l !== v) toast('Clareei um pouco o fundo para dar para ler o texto'); v = l; }
  state.settings.look = { ...lookObj(), [el.dataset.k]: v }; save(); rerender();
};
// mostra a cor na hora, enquanto ela é escolhida
document.addEventListener('input', (e) => { if (e.target.type !== 'color' || e.target.dataset.change !== 'lookColor') return;
  const v = e.target.value.toUpperCase(); e.target.parentNode.style.background = v; applyLook({ ...lookObj(), [e.target.dataset.k]: e.target.dataset.k === 'bg' ? lightBg(v) : v }); });
C.lookSet = (el) => { state.settings[el.dataset.k] = el.dataset.k === 'size' ? Number(el.value) : el.value; save(); rerender(); };
C.lookPalette = (el) => {
  const k = el.value; if (!PALETTES[k]) return;
  if (ORIGINAL.includes(k)) { state.settings.layout = k; state.settings.look = null; } else { const [, main, accent, bg] = PALETTES[k]; state.settings.look = { main, accent, bg }; }
  save(); rerender();
};
A.setTheme = (el) => { state.settings.theme = el.dataset.t; save(); rerender(); };

/* ---------- Abas ---------- */
const OPTIONAL_TABS = ['agenda', 'dieta', 'metas', 'desafio', 'estudo', 'ingles', 'financas', 'relatorio', 'sono', 'leitura', 'skincare', 'cabelo', 'ciclo', 'remedios', 'treinos', 'rotina'];
function renderTabs() {
  const on = state.settings.tabs;
  const off = OPTIONAL_TABS.filter((id) => !on.some((t) => t.id === id));
  return `${pageHead('Barra de baixo', '#/mais')}
  <p class="sub">Escolha até 6 abas para a barra de baixo, toque para mudar o nome, segure e arraste para mudar a ordem. "Hoje" e "Mais" ficam sempre. As que não estiverem aqui continuam em Mais.</p>
  <section class="card"><h2>Na barra</h2><ul class="mini-list tabs-edit" data-sort="tabs">
    <li class="fixed"><span class="t-icon bg-soft-rose">${svg(TAB_DEFS.hoje.icon)}</span><div class="grow"><b>Hoje</b><small>fixa</small></div></li>
    ${on.map((t, i) => `<li data-si>${dragHandle(t.label)}<span class="t-icon bg-soft-violet">${svg(TAB_DEFS[t.id].icon)}</span>
      <button type="button" class="tab-name grow" data-act="tabName" data-i="${i}"><b>${esc(t.label)}</b></button>
      ${trashBtn('tabOff', `data-i="${i}"`, `Tirar ${t.label} da barra`)}</li>`).join('')}
    <li class="fixed"><span class="t-icon bg-soft-rose">${svg(TAB_DEFS.mais.icon)}</span><div class="grow"><b>Mais</b><small>fixa</small></div></li>
  </ul></section>
  ${off.length ? `<section class="card"><h2>Disponíveis</h2><ul class="mini-list">${off.map((id) => `<li><span class="t-icon bg-soft-sky">${svg(TAB_DEFS[id].icon)}</span>
    <div class="grow"><b>${TAB_DEFS[id].label}</b></div><button class="btn small ghost" data-act="tabOn" data-id="${id}">+ Adicionar</button></li>`).join('')}</ul></section>` : ''}
  <button class="btn ghost block" data-act="tabsReset">Voltar ao padrão</button>`;
}
A.tabOn = (el) => {
  if (state.settings.tabs.length >= 6) return toast('Máximo de 6 abas — tire uma antes');
  state.settings.tabs.push({ id: el.dataset.id, label: TAB_DEFS[el.dataset.id].label }); save(); rerender();
};
A.tabOff = (el) => { state.settings.tabs.splice(Number(el.dataset.i), 1); save(); rerender(); };
S.tabs = () => state.settings.tabs;
A.tabName = (el) => {
  const t = state.settings.tabs[Number(el.dataset.i)];
  sheet('Nome da aba', `<form class="form"><label class="field"><span>Nome (até 12 letras)</span><input name="label" maxlength="12" value="${esc(t.label)}" placeholder="${TAB_DEFS[t.id].label}"></label><button class="btn primary block">Salvar</button></form>`,
    { onSubmit: (fd) => { t.label = String(fd.get('label')).trim().slice(0, 12) || TAB_DEFS[t.id].label; save(); } });
};
A.tabsReset = () => { state.settings.tabs = ['metas', 'leitura', 'skincare', 'cabelo'].map((id) => ({ id, label: TAB_DEFS[id].label })); save(); rerender(); };

/* ---------- Tela inicial ---------- */
const sw = (key, label, sub = '') => `<label class="toggle-row"><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span>
  <input type="checkbox" class="switch" data-change="homeFlag" data-k="${key}" ${state.settings.home[key] ? 'checked' : ''}></label>`;
/** onde mais o mesmo assunto já aparece na tela Hoje */
function shownIn(id) {
  const on = (b) => state.settings.dash.find((x) => x.id === b)?.on;
  if (on('resumo') && state.settings.home.square2 === id) return 'já aparece no quadrado';
  return ['agua', 'desafio'].includes(id) && on(id) ? 'já aparece no bloco próprio' : '';
}
/** opções de cada bloco, abertas no próprio bloco */
const BLOCK_OPTS = {
  frase: (H) => `<label class="field"><span>Suas frases, uma por linha (em branco = ${PHRASES.length} frases prontas)</span>
      <textarea rows="4" data-change="homePhrase" placeholder="Ex.: Eu sou capaz! 💜">${esc(H.phrase)}</textarea></label>`,
  resumo: (H) => `<p class="small muted">O que mostrar ao lado de Hábitos:</p><div class="chips">${Object.entries(SQUARE_NAMES).map(([k, l]) =>
    `<button class="chip ${H.square2 === k ? 'on' : ''}" data-act="homeSquare" data-k="${k}">${l}</button>`).join('')}</div>`,
  semana: () => sw('showWeekCycle', 'Mostrar fases do ciclo', 'bolinhas de menstruação e período fértil'),
  agua: () => `<div class="toggle-row"><span><b>Meta por dia</b></span>${waterSelect()}</div>`,
  cards: (H) => `<div class="seg">${[['grid', 'Grandes'], ['small', 'Pequenos'], ['lista', 'Lista']].map(([k, l]) => `<button class="${H.cardsLayout === k ? 'on' : ''}" data-act="homeLayout" data-k="${k}">${l}</button>`).join('')}</div>
    <ul class="mini-list" data-sort="cards">${H.cards.map((c, i) => { const dup = c.on ? shownIn(c.id) : ''; return `<li class="row-li" data-si>${dragHandle(CARD_NAMES[c.id])}<label class="toggle-line grow"><input type="checkbox" data-change="cardToggle" data-i="${i}" ${c.on ? 'checked' : ''}><span>${CARD_NAMES[c.id]}${dup ? `<small class="muted">${dup}</small>` : ''}</span></label></li>`; }).join('')}</ul>`,
  rotina: () => `${sw('groupRoutine', 'Separar por manhã, tarde e noite')}${sw('hideDone', 'Esconder tarefas já feitas')}${sw('showFilters', 'Mostrar filtros', 'Todas, Feitas, Pendentes e Atrasadas')}`,
};
function renderHomeCfg() {
  const H = state.settings.home, D = state.settings.dash;
  D.sort((a, b) => b.on - a.on); // os que aparecem vêm primeiro, na ordem da tela
  const on = D.filter((x) => x.on), off = D.filter((x) => !x.on);
  return `${pageHead('Tela Hoje', '#/mais', '<a class="link" href="#/hoje">Ver a tela</a>')}
  <h3 class="sec-title">Aparece agora</h3>
  <p class="small muted home-tip">Segure e arraste para mudar a ordem. Toque no nome para ajustar.</p>
  <ul class="list home-cfg" data-sort="dash">${on.map((x, i) => { const open = ui.homeOpen === x.id, has = !!BLOCK_OPTS[x.id], [name, icon, desc] = DASH[x.id]; return `<li data-si class="${open ? 'open' : ''}"><div class="hc-row">${dragHandle(name)}
    <span class="t-icon bg-soft-violet">${icon}</span><div class="grow" ${has ? `data-act="homeOpts" data-k="${x.id}" role="button" tabindex="0" aria-expanded="${open}"` : ''}><b>${name}</b><small>${has ? (open ? 'Fechar ajustes' : 'Ajustar') : desc}</small></div>
    ${trashBtn('homeOff', `data-i="${i}"`, `Tirar ${name} da tela`)}</div>
    ${open && has ? `<div class="hc-opts">${BLOCK_OPTS[x.id](H)}</div>` : ''}</li>`; }).join('')}</ul>
  ${off.length ? `<h3 class="sec-title">Dá para adicionar</h3><section class="card"><ul class="mini-list home-off">${off.map((x) => { const [name, icon, desc] = DASH[x.id]; return `<li><span class="t-icon bg-soft-sky">${icon}</span><div class="grow"><b>${name}</b><small>${desc}</small></div>
    <button class="btn small ghost" data-act="homeOn" data-k="${x.id}" aria-label="Adicionar ${name}">+ Adicionar</button></li>`; }).join('')}</ul></section>` : ''}
  ${fold('home-top', 'Topo e botão +', 'Saudação, foto e botão de nova tarefa', `${sw('showHello', 'Mostrar a saudação', 'Bom dia, boa tarde e boa noite')}${sw('showPhoto', 'Mostrar a minha foto')}${sw('showFab', 'Mostrar o botão +', 'atalho para nova tarefa')}`)}
  <button class="btn ghost block" data-act="homeReset">Voltar ao padrão</button>`;
}
A.homeOn = (el) => { const D = state.settings.dash, x = D.find((q) => q.id === el.dataset.k); D.splice(D.indexOf(x), 1); x.on = true; D.splice(D.filter((q) => q.on).length, 0, x); save(); toast(`${DASH_NAMES[x.id]} entrou no fim da tela. Segure e arraste para mudar de lugar`); rerender(); };
A.homeOff = (el) => {
  const D = state.settings.dash, x = D[Number(el.dataset.i)];
  const run = () => { x.on = false; D.sort((a, b) => b.on - a.on); save(); toast(`${DASH_NAMES[x.id]} saiu da tela. Está em "Dá para adicionar"`); };
  if (x.id === 'rotina') return confirmSheet('Tirar a rotina da página inicial?', 'Suas tarefas continuam salvas, mas não aparecem mais em Hoje.', 'Tirar', run, false);
  run(); rerender();
};
A.homeOpts = (el) => { ui.homeOpen = ui.homeOpen === el.dataset.k ? '' : el.dataset.k; rerender(); };
/* meta de água: em Tela Hoje → Água e no próprio cartão de água */
const waterSelect = () => `<select class="mini-select" data-change="waterGoal" aria-label="Meta de água por dia">${[...new Set([1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, state.water.goal])].sort((a, b) => a - b).map((v) => opt(v, `${v} ml`, state.water.goal)).join('')}</select>`;
C.waterGoal = (el) => { state.water.goal = Number(el.value); save(); toast('Meta de água atualizada'); rerender(); };
A.waterGoalEdit = () => sheet('Meta de água', `<div class="form"><div class="toggle-row"><span><b>Quanto beber por dia</b></span>${waterSelect()}</div><button class="btn primary block" data-act="closeSheet">Pronto</button></div>`);
S.dash = () => state.settings.dash;
C.homeFlag = (el) => { state.settings.home[el.dataset.k] = el.checked; save(); };
A.homeSquare = (el) => { state.settings.home.square2 = el.dataset.k; save(); rerender(); toast(el.dataset.k === 'nenhum' ? 'Hábitos agora ocupa a largura toda' : `Quadrado: ${SQUARE_NAMES[el.dataset.k]}`); };
C.homePhrase = (el) => { state.settings.home.phrase = el.value; save(); toast('Frases salvas'); };
A.homeLayout = (el) => { state.settings.home.cardsLayout = el.dataset.k; save(); rerender(); };
C.cardToggle = (el) => { state.settings.home.cards[Number(el.dataset.i)].on = el.checked; save(); rerender(); };
S.cards = () => state.settings.home.cards;
A.homeReset = () => confirmSheet('Voltar ao padrão?', 'A tela inicial volta a ter os blocos e cards originais.', 'Voltar ao padrão', () => {
  state.settings.home = defaultHome();
  state.settings.dash = defaultState().settings.dash;
  save();
}, false);

/* ---------- Rotina fixa ---------- */
function renderRoutine(p) {
  const sorted = [...state.routine].sort((a, b) => toMin(a.time) - toMin(b.time));
  const dayFilter = ui.routineFilter ?? -1;
  const list = dayFilter < 0 ? sorted : sorted.filter((r) => r.days.includes(dayFilter));
  return `${pageHead('Rotina fixa', p?.get?.('de') === 'hoje' ? '#/hoje' : '#/mais', '<button class="link" data-act="routineNew">+ Tarefa</button>')}
  <p class="sub">Arraste para o lado para editar ou excluir.</p>
  <div class="pick-row">${pick('Mostrar', 'routineFilter', [[-1, 'Todos os dias'], ...[1, 2, 3, 4, 5, 6, 0].map((d) => [d, WD_FULL[d][0].toUpperCase() + WD_FULL[d].slice(1)])], dayFilter)}</div>
  <ul class="list routine">${list.map((r) => `<li class="swipe"><div class="sw-body" data-act="routineEdit" data-id="${r.id}">
    <span class="t-time">${esc(r.time || '—')}</span><span class="t-icon bg-soft-${r.color || 'rose'}">${r.icon}</span>
    <div class="grow"><b>${esc(r.title)}</b><small>${r.days.length === 7 ? 'Todos os dias' : r.days.map((d) => WD[d]).join(r.flexWeekly ? ' ou ' : ', ')}${r.end ? ` · até ${r.end}` : ''}${r.type !== 'normal' ? ' · ' + TASK_TYPES[r.type].split(' (')[0] : ''}</small></div>
    <span class="t-go">›</span></div>${swipeActs([{ act: 'routineEdit', data: `data-id="${r.id}"`, icon: 'pencil', label: 'Editar', cls: 'sw-edit' }, { act: 'routineDel', data: `data-id="${r.id}"`, icon: 'trash', label: 'Excluir', cls: 'sw-del' }])}</li>`).join('')}</ul>`;
}
C.routineFilter = (el) => { ui.routineFilter = Number(el.value); rerender(); };
A.routineEdit = (el) => { closeSwipe(); taskSheet(state.routine.find((r) => r.id === el.dataset.id)); };
A.routineDel = (el) => {
  closeSwipe();
  const t = state.routine.find((r) => r.id === el.dataset.id); if (!t) return;
  confirmSheet('Excluir da rotina?', `"${t.title}" deixa de aparecer em todos os dias.`, 'Excluir', () => { state.routine = state.routine.filter((r) => r !== t); save(); toast('Tarefa excluída'); });
};
A.routineNew = () => taskSheet(undefined, { defaultRepeat: 'routine' });

/* ---------- Treinos ---------- */
function renderWorkouts() {
  const W = state.workouts; const td = trainDays(); const hoje = workoutFor(dateKey());
  return `${pageHead('Treinos', '#/mais', '<button class="link" data-act="workoutNew">+ Treino</button>')}
  <a class="card fx-due" href="#/treino"><span class="t-icon bg-soft-rose">🏋️‍♀️</span><span class="grow"><b>${hoje ? esc(hoje.name) : 'Descanso'}</b><small>treino de hoje · toque para abrir</small></span><span class="t-go">›</span></a>
  <section class="card"><div class="card-head"><h2>Minha semana</h2><small>${td.length} dia${td.length === 1 ? '' : 's'} de treino</small></div>
    ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="plan-row ${td.includes(d) ? '' : 'is-off'}"><span>${WD_FULL[d]}</span><select data-change="planSet" data-d="${d}">
      ${opt('off', 'Sem treino', td.includes(d) ? W.plan[d] || '' : 'off')}${W.list.map((w) => opt(w.id, w.name, td.includes(d) ? W.plan[d] || '' : 'off')).join('')}${opt('', 'Academia, treino livre', td.includes(d) ? W.plan[d] || '' : 'off')}</select></label>`).join('')}
  </section>
  <section><div class="card-head pad"><h2>Meus treinos</h2></div>
  ${W.list.map((w) => `<a class="card care-card" href="#/treino-edit?id=${w.id}"><span class="t-icon bg-soft-${w.color}">🏋️‍♀️</span>
    <div class="grow"><b>${esc(w.name)}</b><small>${w.exercises.length} exercícios · ${Object.entries(W.plan).filter(([, v]) => v === w.id).map(([d]) => WD[d]).join(', ') || 'fora do plano'}</small></div><span class="t-go">›</span></a>`).join('')}
  </section>`;
}
/** um menu por dia: sem treino, um treino da lista ou academia sem treino definido */
C.planSet = (el) => {
  const d = Number(el.dataset.d), on = el.value !== 'off';
  let ts = state.routine.filter((r) => r.type === 'treino');
  if (!ts.length) { const t = { id: uid(), time: '06:10', title: 'Academia', icon: '🏋️‍♀️', color: 'rose', days: [0, 1, 2, 3, 4, 5, 6], type: 'treino' }; state.routine.push(t); ts = [t]; }
  for (const t of ts) t.days = on ? [...new Set([...t.days, d])].sort() : t.days.filter((x) => x !== d);
  if (on) state.workouts.plan[d] = el.value || null; // sem treino: guarda o que estava no plano, para quando voltar
  save(); toast('Semana atualizada'); rerender();
};
A.workoutNew = () => sheet('Novo treino', `<form class="form">
  <label class="field"><span>Nome</span><input name="name" required placeholder="Ex.: Quadríceps"></label>
  <button class="btn primary block">Criar</button></form>`, {
  onSubmit: (fd) => { const w = { id: uid(), name: fd.get('name').trim(), color: COLORS[state.workouts.list.length % COLORS.length], exercises: [] };
    state.workouts.list.push(w); save(); setTimeout(() => go(`#/treino-edit?id=${w.id}`)); },
});

function renderWorkoutEdit(p) {
  const w = state.workouts.list.find((x) => x.id === p.get('id'));
  if (!w) return `${pageHead('Treino', '#/treinos')}<p>Treino não encontrado.</p>`;
  return `${pageHead('Editar treino', '#/treinos')}
  <section class="card">
    <label class="field"><span>Nome do treino</span><input value="${esc(w.name)}" data-change="wName" data-w="${w.id}"></label>
    <div class="field"><span>Cor</span><div class="color-row">${COLORS.map((c) => `<button class="${c === w.color ? 'sel' : ''}" data-act="wColor" data-w="${w.id}" data-c="${c}" aria-label="${c}"><span class="dot bg-${c}"></span></button>`).join('')}</div></div>
  </section>
  <section class="card"><div class="card-head"><h2>Exercícios</h2><button class="link" data-act="exEdit" data-w="${w.id}">+ Exercício</button></div>
  <ol class="list steps" data-sort="ex" data-w="${w.id}">${w.exercises.map((e) => `<li data-si>${dragHandle(e.name)}<div class="grow" data-act="exEdit" data-w="${w.id}" data-e="${e.id}"><b>${esc(e.name)}</b>
    <small>${e.sets} × ${esc(e.reps)}${e.load ? ' · ' + esc(e.load) : ''}${e.notes ? ' · ' + esc(e.notes) : ''}</small></div>
    ${trashBtn('exDel', `data-w="${w.id}" data-e="${e.id}"`, `Excluir ${e.name}`)}</li>`).join('') || '<p class="muted">Nenhum exercício ainda.</p>'}</ol></section>
  <button class="btn danger-ghost block" data-act="wDel" data-w="${w.id}">Excluir treino</button>`;
}
const W = (id) => state.workouts.list.find((x) => x.id === id);
C.wName = (el) => { W(el.dataset.w).name = el.value.trim() || 'Treino'; save(); toast('Nome salvo'); };
A.wColor = (el) => { W(el.dataset.w).color = el.dataset.c; save(); rerender(); };
S.ex = (el) => W(el.dataset.w).exercises;
A.exDel = (el) => {
  const w = W(el.dataset.w), e = w.exercises.find((x) => x.id === el.dataset.e);
  confirmSheet('Excluir exercício?', `"${e.name}" sai deste treino.`, 'Excluir', () => { w.exercises = w.exercises.filter((x) => x !== e); save(); });
};
A.wDel = (el) => confirmSheet('Excluir treino?', 'Ele também sai do plano da semana.', 'Excluir', () => {
  const id = el.dataset.w;
  state.workouts.list = state.workouts.list.filter((x) => x.id !== id);
  for (const d of Object.keys(state.workouts.plan)) if (state.workouts.plan[d] === id) state.workouts.plan[d] = null;
  save(); leave('#/treinos');
});
A.exEdit = (el) => {
  const w = W(el.dataset.w); const e = w.exercises.find((x) => x.id === el.dataset.e);
  sheet(e ? 'Editar exercício' : 'Novo exercício', `<form class="form">
    <label class="field"><span>Exercício</span><input name="name" required value="${esc(e?.name || '')}" placeholder="Ex.: Cadeira extensora"></label>
    <div class="row gap"><label class="field grow"><span>Séries</span><input type="number" inputmode="numeric" name="sets" min="1" value="${e?.sets || 3}"></label>
    <label class="field grow"><span>Repetições</span><input name="reps" value="${esc(e?.reps || '12')}"></label>
    <label class="field grow"><span>Carga</span><input name="load" value="${esc(e?.load || '')}" placeholder="kg"></label></div>
    <label class="field"><span>Observações</span><input name="notes" value="${esc(e?.notes || '')}" placeholder="Ex.: descanso 60s, drop-set na última"></label>
    <button class="btn primary block mt">Salvar</button>
    ${e ? '<button type="button" class="btn danger-ghost block" id="del">Excluir exercício</button>' : ''}</form>`, {
    onMount: (root) => root.querySelector('#del')?.addEventListener('click', () => { w.exercises = w.exercises.filter((x) => x !== e); save(); A.closeSheet(); rerender(); }),
    onSubmit: (fd) => {
      const data = { name: fd.get('name').trim(), sets: Number(fd.get('sets')) || 1, reps: fd.get('reps').trim(), load: fd.get('load').trim(), notes: fd.get('notes').trim() };
      if (e) Object.assign(e, data); else w.exercises.push({ id: uid(), ...data });
      save();
    },
  });
};

/* ---------- Perfil e backup ---------- */
function renderConfig() {
  return `${pageHead('Backup e conta', '#/mais')}
  ${syncCard()}
  ${authEnabled() && isLoggedIn() ? `<section class="card menu account">
    <div class="menu-item"><span class="t-icon bg-soft-violet">👤</span><div class="grow"><b>Minha conta</b><small>${esc(currentUser()?.email || '')}</small></div></div>
    <div class="row gap"><button class="btn ghost grow" data-act="pwChange">Trocar senha</button><button class="btn danger-ghost grow" data-act="logoutAsk">Sair</button></div>
  </section>` : ''}
  <section class="card"><h2>Backup</h2>
    <p class="small muted">Uma cópia de tudo, para guardar no app Arquivos ou no iCloud.</p>
    <button class="btn primary block" data-act="exportData">⬇︎ Salvar backup</button>
    <label class="btn ghost block file-btn">⬆︎ Restaurar backup<input type="file" accept="application/json,.json" data-change="importData" hidden></label>
  </section>
  ${isInstalled() ? '' : `<section class="card menu">${item('#/instalar', '📲', 'Instalar no iPhone', 'Coloque o app na tela de início', 'violet')}</section>`}
  <section class="card"><h2>Zona de perigo</h2>
    <button class="btn danger-ghost block" data-act="resetAll">Apagar tudo e recomeçar</button></section>`;
}
C.profileName = (el) => { state.profile.name = el.value.trim(); save(); toast('Nome salvo'); rerender(); };
A.exportData = async () => {
  const json = JSON.stringify(state, null, 2);
  const name = `minha-rotina-backup-${dateKey()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Backup Minha Rotina' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
C.importData = (el) => {
  const f = el.files?.[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const obj = JSON.parse(r.result);
      if (!obj || typeof obj !== 'object' || !Array.isArray(obj.routine)) throw new Error('inválido');
      confirmSheet('Restaurar backup?', 'Os dados atuais serão substituídos pelos do arquivo.', 'Restaurar', () => { replaceState(obj); toast('Backup restaurado ✅'); }, false);
    } catch { toast('Arquivo de backup inválido'); }
  };
  r.readAsText(f);
};
A.resetAll = () => confirmSheet('Apagar tudo?', 'Todas as tarefas, registros, livros e desafios serão apagados. Isso não pode ser desfeito.', 'Apagar tudo', () => { resetState(); toast('App reiniciado'); });

/* ---------- Instalar ---------- */
function renderInstall() {
  return `${pageHead('Instalar no iPhone', '#/config')}
  ${isInstalled() ? '<section class="card done-card"><h2>✅ Já instalado!</h2><p>Você está usando o app pela tela de início.</p></section>' : ''}
  <section class="card"><ol class="install">
    <li><b>Abra este endereço no Safari</b><small>(precisa ser o Safari no iPhone)</small></li>
    <li><b>Toque em Compartilhar</b> <span class="kbd">⬆︎</span><small>o quadrado com a seta, na barra de baixo</small></li>
    <li><b>Escolha "Adicionar à Tela de Início"</b><small>role a lista se não aparecer de cara</small></li>
    <li><b>Toque em "Adicionar"</b><small>o ícone "Minha Rotina" aparece junto dos seus apps e abre em tela cheia, até sem internet</small></li>
  </ol></section>`;
}

export const routes = {
  mais: { render: renderMore, tab: 'mais' },
  rotina: { render: renderRoutine, tab: 'rotina' },
  treinos: { render: renderWorkouts, tab: 'treinos' },
  'treino-edit': { render: renderWorkoutEdit, tab: 'treinos' },
  aparencia: { render: renderLook, tab: 'mais' },
  abas: { render: renderTabs, tab: 'mais' },
  'inicio-config': { render: renderHomeCfg, tab: 'mais' },
  config: { render: renderConfig, tab: 'mais' },
  instalar: { render: renderInstall, tab: 'mais' },
};
