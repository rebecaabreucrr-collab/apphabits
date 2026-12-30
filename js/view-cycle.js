// Tela "Meu ciclo": roda do ciclo, calendário, previsões e registro diário.
import { state, save } from './store.js';
import { esc, dateKey, addDays, diffDays, fmtShort, fmtLong, weekday, MONTHS, WD, pad } from './utils.js';
import { A, C, ui, rerender, toast, pageHead, sheet, fold } from './ui.js';
import { iconize } from './icons.js';
import { PHASES, FLOWS, SYMPTOMS, MOODS, cycleStats, predictions, dayInfo, cycleSummary, markPeriodStart, markPeriodEnd,
  togglePeriodDay, cycleLog } from './cycle.js';

const SEX = { protegida: '❤️ Com proteção', desprotegida: '❤️ Sem proteção' };
const TIPS = {
  menstruacao: 'Seu corpo está eliminando o endométrio. Descanse, beba bastante água e, se tiver cólica, prefira treinos mais leves.',
  prevista: 'Sua menstruação deve chegar por esses dias. Deixe o absorvente por perto. 😉',
  folicular: 'O estrogênio está subindo: mais energia e disposição. Ótima fase para treinos intensos e para começar coisas novas.',
  fertil: 'Janela fértil: maior chance de engravidar. O muco costuma ficar mais transparente e elástico.',
  ovulacao: 'Dia provável da ovulação: o pico da fertilidade do ciclo. Muitas mulheres sentem mais energia e libido.',
  lutea: 'A progesterona aumenta. Nos últimos dias podem aparecer inchaço, sensibilidade e sintomas de TPM.',
};

export function cycleWheel(sum, size = 270) {
  const { st, pred, info } = sum;
  const today = dateKey();
  const len = info.len || st.cycleLen;
  const R = size / 2 - (size < 200 ? 9 : 18), c = size / 2;
  let dots = '';
  for (let i = 0; i < len; i++) {
    const d = addDays(info.start, i);
    const ph = dayInfo(d, st, pred).phase;
    const a = (-90 + (i * 360) / len) * (Math.PI / 180);
    const isT = d === today;
    dots += `<circle class="cw cw-${PHASES[ph]?.color || 'neutral'} ${isT ? 'cw-today' : ''}" cx="${(c + R * Math.cos(a)).toFixed(1)}" cy="${(c + R * Math.sin(a)).toFixed(1)}" r="${(isT ? 11 : len > 32 ? 4.5 : 5.5) * (size < 200 ? 0.6 : 1)}"/>`;
  }
  return `<div class="wheel ${size < 200 ? 'sm' : ''}" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" aria-hidden="true">${dots}</svg>
    <div class="wheel-center" style="inset:${Math.round(size * 0.165)}px"><small>${sum.inPeriod || sum.late || sum.next === dateKey() ? 'Menstruação' : 'Faltam'}</small><b>${sum.title}</b><small>${sum.sub}</small>
    <span class="wheel-day">Dia ${info.cycleDay} do ciclo</span></div></div>`;
}

function monthCal(ym, edit, sum) {
  const st = sum.st, pred = sum.pred, today = dateKey();
  const first = `${ym}-01`;
  const offset = (weekday(first) + 6) % 7;
  const [y, m] = ym.split('-').map(Number);
  const nDays = new Date(y, m, 0).getDate();
  let cells = '<span></span>'.repeat(offset);
  for (let i = 1; i <= nDays; i++) {
    const d = `${ym}-${pad(i)}`;
    const ph = dayInfo(d, st, pred).phase;
    const l = state.cycle.logs[d];
    const hasLog = l && (l.flow || l.symptoms?.length || l.moods?.length || l.notes);
    const sex = l?.sex ? '<em class="sx"></em>' : '';
    cells += `<button class="cal-d cal-${PHASES[ph]?.color || 'none'} ${d === today ? 'today' : ''} ${d === ui.cycDay ? 'sel' : ''}"
      data-act="${edit ? 'cycToggleDay' : 'cycPickDay'}" data-d="${d}">${i}${hasLog ? '<i></i>' : ''}${sex}</button>`;
  }
  return `<div class="cal-head"><button class="icon-btn" data-act="cycMonth" data-n="-1" aria-label="Mês anterior">‹</button>
      <b>${MONTHS[m - 1][0].toUpperCase() + MONTHS[m - 1].slice(1)} ${y}</b>
      <button class="icon-btn" data-act="cycMonth" data-n="1" aria-label="Próximo mês">›</button></div>
    <div class="cal-grid">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<small>${WD[d][0]}</small>`).join('')}${cells}</div>`;
}

function chips(list, selected, act, multi = true) {
  return `<div class="chips">${list.map((v) => {
    const on = multi ? selected.includes(v) : selected === v;
    return `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}">${esc(v)}</button>`;
  }).join('')}</div>`;
}

function renderCycle() {
  const today = dateKey();
  ui.cycDay ||= today;
  ui.cycMonth ||= today.slice(0, 7);
  const sum = cycleSummary(today);
  if (sum.empty) {
    return `${pageHead('Meu ciclo', '#/hoje')}
    <section class="card cycle-hero center-col"><div class="empty-icon">🌸</div><h2>Vamos acompanhar seu ciclo</h2>
      <p class="muted">Marque o primeiro dia da sua última menstruação no calendário para o app calcular as previsões.</p>
      <button class="btn primary block" data-act="cycStart" data-d="${today}">🩸 Minha menstruação desceu hoje</button></section>
    <section class="card"><p class="small muted">Ou toque no dia em que ela começou:</p>${monthCal(ui.cycMonth, false, sum)}</section>`;
  }
  const { st, info } = sum;
  const edit = !!ui.cycEdit;
  const ph = PHASES[info.phase] || PHASES.folicular;
  const history = st.ps.slice(-6).map((p, i, arr) => {
    const nextStart = arr[i + 1]?.start;
    const len = nextStart ? diffDays(p.start, nextStart) : null;
    const plen = diffDays(p.start, p.end) + 1;
    const total = len || Math.max(st.cycleLen, diffDays(p.start, today) + 1);
    return `<li><div class="row between"><b>${fmtShort(p.start)}</b><small>${len ? `ciclo de ${len} dias` : 'ciclo atual'} · ${plen} dia${plen > 1 ? 's' : ''} de menstruação</small></div>
      <div class="hbar"><span class="hb-period" style="width:${(plen / 45) * 100}%"></span><span class="hb-rest" style="width:${((total - plen) / 45) * 100}%"></span></div></li>`;
  }).reverse().join('');

  return `${pageHead('Meu ciclo', '#/hoje')}
  <section class="card cycle-hero">
    ${cycleWheel(sum)}
    <div class="cycle-pills">
      <span class="cpill cp-${ph.color}">${ph.icon} ${ph.label}</span>
      <span class="cpill cp-fertile">🌱 Chance de engravidar: <b>${sum.chance}</b></span>
    </div>
    <p class="center fert-line">${sum.fertileText}</p>
    ${sum.inPeriod
      ? `<button class="btn primary block" data-act="cycEnd">✓ Minha menstruação terminou hoje</button>`
      : `<button class="btn primary block" data-act="cycStart" data-d="${today}">🩸 Minha menstruação desceu hoje</button>`}
  </section>

  <section class="card" id="cyc-cal">
    <p class="${edit ? 'edit-hint' : 'small muted center cyc-tip'}">${edit ? '✏️ Toque nos dias em que você menstruou para marcar ou desmarcar.' : 'Toque num dia para registrar'}</p>
    ${monthCal(ui.cycMonth, edit, sum)}
    <div class="legend cyc-legend"><span><i class="lg lg-period"></i>Menstruação</span><span><i class="lg lg-predicted"></i>Prevista</span>
      <span><i class="lg lg-fertile"></i>Fértil</span><span><i class="lg lg-ovulation"></i>Ovulação</span><span><i class="lg lg-sex"></i>Relação</span></div>
    ${edit ? '<button class="btn primary block" data-act="cycEdit">Concluir</button>' : ''}
  </section>

  <div class="stats">
    <div class="stat"><span>🩸</span><b>${fmtShort(sum.next)}</b><small>próxima menstruação</small></div>
    <div class="stat"><span>🥚</span><b>${fmtShort(sum.ovu)}</b><small>ovulação prevista</small></div>
    <div class="stat"><span>🌱</span><b>${fmtShort(sum.fertileStart)}–${fmtShort(sum.fertileEnd)}</b><small>período fértil</small></div>
    <div class="stat"><span>🔄</span><b>${st.cycleLen} dias</b><small>ciclo · ${st.periodLen} dias de menstruação</small></div>
  </div>

  ${TIPS[info.phase] ? fold('cyc-tip', `${ph.icon} ${ph.label}`, 'Como o corpo costuma ficar nesta fase', `<p>${TIPS[info.phase]}</p>`) : ''}
  ${history ? fold('cyc-hist', 'Histórico de ciclos', `${st.ps.length} registrado${st.ps.length > 1 ? 's' : ''}`, `<ul class="cyc-hist">${history}</ul>`) : ''}
  ${fold('cyc-set', 'Ajustes', 'Duração do ciclo e marcar vários dias', `
    <button class="btn ghost block" data-act="cycEdit">Marcar vários dias de menstruação</button>
    <p class="small muted">As durações são usadas enquanto o app ainda não tem histórico suficiente. Depois de 2 ciclos, ele calcula a média sozinho.</p>
    <div class="row gap">
      <label class="field grow"><span>Duração do ciclo (dias)</span><input type="number" inputmode="numeric" min="18" max="50" value="${state.cycle.cycleLength}" data-change="cycSet" data-k="cycleLength"></label>
      <label class="field grow"><span>Duração da menstruação</span><input type="number" inputmode="numeric" min="1" max="10" value="${state.cycle.periodLength}" data-change="cycSet" data-k="periodLength"></label>
    </div>`)}
  <p class="small muted center disclaimer">As previsões são estimativas baseadas nos seus registros e não servem como método contraceptivo.</p>`;
}

/* ---------- registro do dia (abre ao tocar no calendário) ---------- */
function dayBody() {
  const d = ui.cycDay, sum = cycleSummary(dateKey()), info = dayInfo(d, sum.st, sum.pred);
  const log = { flow: '', symptoms: [], moods: [], notes: '', ...state.cycle.logs[d] }, on = !!state.cycle.periodDays[d], ph = PHASES[info.phase];
  if (d > dateKey()) return `${ph ? `<p><span class="cpill cp-${ph.color} sm">${ph.icon} ${ph.label}</span></p>` : ''}<p class="muted">Esse dia ainda não chegou. Dá para registrar quando ele vier.</p>`;
  return `${ph ? `<p class="cyc-ph"><span class="cpill cp-${ph.color} sm">${ph.icon} ${ph.label}</span>${info.cycleDay ? ` <small>dia ${info.cycleDay} do ciclo</small>` : ''}</p>` : ''}
    <div class="field"><span>Menstruação</span><div class="chips"><button class="chip ${on ? 'on' : ''}" data-act="cycPeriod" aria-pressed="${on}">🩸 Menstruei neste dia</button>
      ${on ? '' : '<button class="chip" data-act="cycBegan">Começou neste dia</button>'}</div></div>
    <div class="field mt"><span>Fluxo</span>${chips(Object.values(FLOWS), FLOWS[log.flow] || '', 'cycFlow', false)}</div>
    <div class="field mt"><span>Relação sexual</span>${chips(Object.values(SEX), SEX[log.sex] || '', 'cycSex', false)}</div>
    <div class="field mt"><span>Sintomas</span>${chips(SYMPTOMS, log.symptoms, 'cycSym')}</div>
    <div class="field mt"><span>Humor</span>${chips(MOODS, log.moods, 'cycMood')}</div>
    <label class="field mt"><span>Anotações</span><textarea rows="2" data-change="cycNotes" data-d="${d}" placeholder="O que quiser lembrar deste dia">${esc(log.notes)}</textarea></label>
    <button class="btn primary block mt" data-act="closeSheet">Pronto</button>`;
}
/** redesenha a tela atrás e a folha, sem fechar */
function refresh() { rerender(); const box = document.getElementById('cyc-day'); if (box) { box.innerHTML = dayBody(); iconize(box); } }

A.cycStart = (el) => {
  const k = el.dataset.d;
  markPeriodStart(k);
  toast('Menstruação registrada 🩸 previsões atualizadas');
  rerender();
};
A.cycEnd = () => { markPeriodEnd(dateKey()); toast('Fim da menstruação registrado'); rerender(); };
A.cycEdit = () => { ui.cycEdit = !ui.cycEdit; rerender(); if (ui.cycEdit) document.getElementById('cyc-cal')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
A.cycToggleDay = (el) => { togglePeriodDay(el.dataset.d); rerender(); };
A.cycPickDay = (el) => { ui.cycDay = el.dataset.d; rerender(); sheet(ui.cycDay === dateKey() ? 'Hoje' : fmtLong(ui.cycDay), `<div id="cyc-day">${dayBody()}</div>`); };
A.cycPeriod = () => { togglePeriodDay(ui.cycDay); refresh(); };
A.cycBegan = () => { markPeriodStart(ui.cycDay); toast('Menstruação registrada 🩸 previsões atualizadas'); refresh(); };
A.cycMonth = (el) => {
  const [y, m] = ui.cycMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + Number(el.dataset.n), 1);
  ui.cycMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; rerender();
};
A.cycFlow = (el) => {
  const l = cycleLog(ui.cycDay);
  const key = Object.keys(FLOWS).find((k) => FLOWS[k] === el.dataset.v);
  l.flow = l.flow === key ? '' : key;
  if (l.flow && !state.cycle.periodDays[ui.cycDay]) state.cycle.periodDays[ui.cycDay] = true;
  save(); refresh();
};
A.cycSex = (el) => {
  const l = cycleLog(ui.cycDay);
  const key = Object.keys(SEX).find((k) => SEX[k] === el.dataset.v);
  l.sex = l.sex === key ? '' : key;
  save(); refresh();
};
const toggleIn = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };
A.cycSym = (el) => { toggleIn(cycleLog(ui.cycDay).symptoms, el.dataset.v); save(); refresh(); };
A.cycMood = (el) => { toggleIn(cycleLog(ui.cycDay).moods, el.dataset.v); save(); refresh(); };
C.cycNotes = (el) => { cycleLog(el.dataset.d).notes = el.value; save(); };
C.cycSet = (el) => {
  const v = Number(el.value); const k = el.dataset.k;
  const [min, max] = k === 'cycleLength' ? [18, 50] : [1, 10];
  if (!v || v < min || v > max) { toast(`Use um valor entre ${min} e ${max}`); return rerender(); }
  state.cycle[k] = v; save(); toast('Ajuste salvo'); rerender();
};

export const routes = { ciclo: { render: renderCycle, tab: 'ciclo' } };
