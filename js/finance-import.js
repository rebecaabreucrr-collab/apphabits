// Leitura de fotos e arquivos para lançamentos — grátis e no próprio aparelho (nada vai para servidores).
// Foto: Tesseract.js (reconhecimento de texto). PDF: PDF.js. Extrato: CSV e OFX.
import { state } from './store.js';
import { dateKey } from './utils.js';
import { cats, ruleKey, ruleFor, isFixed, niceDesc, titleCase, findInst, addMonths } from './finance.js';

const LIB = new URL('../lib/', import.meta.url).href;
const loaded = {};
function loadScript(src) {
  return (loaded[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Não consegui carregar o leitor. Confira a internet na primeira vez.'));
    document.head.appendChild(s);
  }));
}

/* ---------------- reconhecimento de texto (foto) ---------------- */
let worker = null;
export async function ocr(image, progress) {
  await loadScript(LIB + 'tesseract/tesseract.min.js');
  if (!worker) {
    progress?.('Preparando o leitor (só na primeira vez)…', 0.02);
    worker = await window.Tesseract.createWorker('por', 1, {
      workerPath: LIB + 'tesseract/worker.min.js', corePath: LIB + 'tesseract/core', langPath: LIB + 'tesseract/lang', gzip: true,
      logger: (m) => { if (m.status === 'recognizing text') progress?.('Lendo a foto…', 0.1 + m.progress * 0.9); },
    });
  }
  const { data } = await worker.recognize(image);
  return data.text || '';
}
/** reduz e deixa em tons de cinza: lê melhor e mais rápido */
export async function prepImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Não consegui abrir a foto')); i.src = url; });
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d'); g.filter = 'grayscale(1) contrast(1.25)'; g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/* ---------------- PDF ---------------- */
async function pdfText(file, progress, password) {
  progress?.('Abrindo o PDF…', 0.05);
  const pdfjs = await import(LIB + 'pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = LIB + 'pdfjs/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...(password ? { password } : {}) }).promise
    .catch((e) => { throw e?.name === 'PasswordException' ? Object.assign(new Error(password ? 'A senha não abriu o PDF' : 'Esse PDF tem senha'), { needPassword: true }) : new Error('Não consegui abrir esse PDF'); });
  const n = Math.min(doc.numPages, 40);
  let out = '';
  for (let p = 1; p <= n; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const lines = [];
    for (const it of tc.items) {
      if (!it.str?.trim()) continue;
      const y = Math.round(it.transform[5]);
      let l = lines.find((q) => Math.abs(q.y - y) <= 3);
      if (!l) { l = { y, parts: [] }; lines.push(l); }
      l.parts.push({ x: it.transform[4], s: it.str });
    }
    lines.sort((a, b) => b.y - a.y);
    out += lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((q) => q.s).join(' ')).join('\n') + '\n';
    progress?.('Lendo o PDF…', 0.05 + (p / n) * 0.5);
  }
  if (out.replace(/\s/g, '').length > 30) return out;
  // PDF escaneado (sem texto): lê as primeiras páginas como foto
  let txt = '';
  for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    txt += await ocr(c, (m, v) => progress?.(`Lendo a página ${p}…`, v)) + '\n';
  }
  return txt;
}

/* ---------------- números, datas e categorias ---------------- */
const MONEY = /(?:R\$\s*)?(-?\d{1,3}(?:[.\s]\d{3})*,\d{2}|-?\d+,\d{2}|-?\d+\.\d{2}(?!\d))/g;
export function toNumber(s) {
  s = String(s).replace(/\s/g, '').replace(/R\$/i, '');
  if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s); return Number.isFinite(n) ? n : 0;
}
const moneysIn = (line) => [...line.matchAll(MONEY)].map((m) => toNumber(m[1])).filter((v) => v !== 0);
function toDate(d, m, y) {
  y = String(y || new Date().getFullYear()); if (y.length === 2) y = '20' + y;
  const dd = String(d).padStart(2, '0'), mm = String(m).padStart(2, '0');
  return Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31 ? `${y}-${mm}-${dd}` : null;
}
const DATE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/g;
const datesIn = (line) => [...line.matchAll(DATE)].map((m) => toDate(m[1], m[2], m[3])).filter(Boolean);
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const KEYWORDS = [
  ['fc-mercado', /supermerc|mercado|atacad|hortifruti|sacolao|padaria|acougue|carrefour|assai|atacadao|extra |pao de acucar|dia %|big |bretas|sonda/],
  ['fc-alimentacao', /ifood|restaurante|lanchonete|pizzaria|hamburg|burger|mc ?donald|bk |subway|cafeteria|cafe |sorveteria|delivery|rappi|ze delivery|bar /],
  ['fc-transporte', /uber|99 ?(pop|app|taxi)|taxi|posto|combustiv|gasolina|etanol|shell|ipiranga|petrobras|estacionamento|pedagio|onibus|metro|bilhete unico|sem parar/],
  ['fc-saude', /farmacia|drogaria|droga|raia|pacheco|pague menos|panvel|hospital|clinica|laborat|medic|consulta|dentista|unimed|amil|hapvida|odonto|exame/],
  ['fc-contas', /energia|eletric|enel|cemig|copel|light|celesc|coelba|cpfl|agua|saneamento|sabesp|copasa|cedae|embasa|internet|telefon|celular|vivo|claro|tim |oi |net |gas |comgas|naturgy/],
  ['fc-moradia', /aluguel|condominio|iptu|imobiliaria|financiamento habit/],
  ['fc-assinaturas', /netflix|spotify|amazon prime|prime video|disney|hbo|max |globoplay|youtube|deezer|apple\.com|icloud|google one|assinatura|mensalidade app/],
  ['fc-beleza', /salao|cabeleire|manicure|estetica|cosmet|perfumar|boticario|natura|sephora|beleza na web|epoca cosmeticos|sobrancelha|depila/],
  ['fc-educacao', /curso|faculdade|universidade|escola|livraria|udemy|alura|hotmart|pos-graduacao|pos graduacao|material escolar|mensalidade/],
  ['fc-lazer', /cinema|ingresso|show|teatro|viagem|hotel|airbnb|passagem|parque|clube/],
  ['fc-roupas', /renner|riachuelo|c&a|cea|zara|shein|shopee|magalu|magazine|americanas|mercado livre|amazon|loja|calcad|roupa/],
  ['fr-salario', /salario|folha de pag|vencimentos|pro-labore|pro labore/],
];
/** sugere a categoria: primeiro pelo que você já lançou antes, depois por palavras-chave */
const GENERIC = new Set(['compra', 'compras', 'cartao', 'debito', 'credito', 'pagamento', 'pagto', 'recebido', 'recebida', 'enviado', 'transferencia',
  'boleto', 'fatura', 'ltda', 'eireli', 'mei', 'servicos', 'comercio', 'brasil', 'paulo', 'janeiro', 'horizonte', 'belo', 'santo', 'santa', 'distribuicao',
  'loja', 'lojas', 'enviada', 'pelo', 'efetuado', 'movimentacao', 'online', 'parcela', 'conta', 'valor', 'total', 'mercadopago', 'pagseguro', 'stone', 'cielo', 'getnet', 'nubank', 'banco', 'para']);
const keyWords = (s) => norm(s).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !GENERIC.has(w) && !/^\d+$/.test(w));
export function guessCat(desc, kind, text = '') {
  const d = norm(desc); const words = keyWords(desc);
  const counts = {};
  for (const e of state.finance.entries) {
    if (e.kind !== kind) continue;
    const ed = norm(e.desc);
    if (ed === d) { counts[e.cat] = (counts[e.cat] || 0) + 5; continue; }
    const ew = keyWords(e.desc);
    const shared = words.filter((w) => ew.includes(w)).length;
    // aprende com lançamentos parecidos de verdade (mesmo estabelecimento)
    if (shared >= 2 || (shared === 1 && words.length === 1 && ew.length === 1)) counts[e.cat] = (counts[e.cat] || 0) + shared;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (best && cats(kind).some((c) => c.id === best[0])) return best[0];
  const hay = ` ${d} ${norm(text).slice(0, 2000)} `;
  for (const [id, re] of KEYWORDS) {
    const c = state.finance.categories.find((x) => x.id === id);
    if (c && c.kind === kind && re.test(hay)) return id;
  }
  // categorias que você criou: procura o nome delas no texto
  for (const c of cats(kind)) if (norm(c.name).length > 3 && hay.includes(norm(c.name))) return c.id;
  const others = cats(kind);
  return (others.find((c) => /outr/i.test(c.name)) || others[others.length - 1])?.id;
}

/* ---------------- interpretar textos (cupom, boleto, fatura, comprovante) ---------------- */
function firstName(lines) {
  for (const l of lines.slice(0, 8)) {
    const t = l.replace(/[^A-Za-zÀ-ú0-9&.\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length >= 4 && /[A-Za-zÀ-ú]{3}/.test(t) && !/cnpj|cpf|cupom|nota fiscal|documento|extrato|comprovante|danfe|nfc-?e|sat\b/i.test(t)) return t.slice(0, 40);
  }
  return '';
}
function valueNear(lines, re) {
  for (let i = 0; i < lines.length; i++) if (re.test(norm(lines[i]))) {
    const v = moneysIn(lines[i]).concat(moneysIn(lines[i + 1] || ''));
    if (v.length) return Math.abs(v[v.length - 1] > 0 ? v[v.length - 1] : v[0]);
  }
  return 0;
}
function dateNear(lines, re) {
  for (let i = 0; i < lines.length; i++) if (re.test(norm(lines[i]))) {
    const d = datesIn(lines[i]).concat(datesIn(lines[i + 1] || ''));
    if (d.length) return d[0];
  }
  return '';
}
export function parseDocText(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const t = norm(text);
  const today = dateKey();
  const all = lines.flatMap(moneysIn).map(Math.abs).filter((v) => v > 0 && v < 1e6);
  const anyDate = lines.flatMap(datesIn).find((d) => d <= today) || today;
  // comprovante de Pix / transferência
  if (/pix|transferencia|comprovante de (pagamento|transfer)/.test(t) && !/boleto|vencimento/.test(t)) {
    const amount = valueNear(lines, /valor/) || all[0] || 0;
    const received = /recebid|credito em conta|voce recebeu|pix recebido/.test(t);
    const who = (() => {
      for (let i = 0; i < lines.length; i++) {
        const l = norm(lines[i]).replace(/[:\s]+$/, '');
        const lab = l.match(/^(para|destino|recebedor|favorecido|de|origem|pagador|enviado por|quem recebeu|quem pagou)(\s*:?\s*(.*))?$/);
        if (!lab) continue;
        const inline = lines[i].split(/:\s*/)[1];
        const cand = inline && /[a-z]{3}/i.test(inline) ? inline : lines[i + 1];
        if (cand && /[a-z]{3}/i.test(cand) && !moneysIn(cand).length && !/^(valor|data|instituic|banco|cpf|cnpj|chave)/.test(norm(cand))) return cand.slice(0, 40);
      }
      return '';
    })();
    const desc = (received ? 'Pix recebido' : 'Pix') + (who ? ` – ${titleCase(who)}` : '');
    return [{ kind: received ? 'receita' : 'despesa', amount, desc, date: anyDate, status: 'pago', due: '', note: 'comprovante' }];
  }
  // boleto ou fatura (a pagar)
  if (/vencimento|boleto|linha digitavel|beneficiario|cedente|fatura|total a pagar/.test(t)) {
    const due = dateNear(lines, /vencimento|vence em|pagar ate|data de venc/) || '';
    const amount = valueNear(lines, /valor (do documento|cobrado|a pagar|total)|total (a pagar|da fatura)|\(=\) ?valor|valor$/) || (all.length ? Math.max(...all) : 0);
    let who = '';
    for (let i = 0; i < lines.length; i++) if (/beneficiario|cedente/.test(norm(lines[i]))) { who = (lines[i].split(/:\s*/)[1] || lines[i + 1] || '').replace(/cnpj.*$/i, '').trim(); break; }
    const desc = titleCase((who || firstName(lines) || (/fatura/.test(t) ? 'Fatura' : 'Boleto')).slice(0, 40));
    const paid = /pagamento efetuado|comprovante de pagamento|autenticacao mecanica|pago em/.test(t);
    return [{ kind: 'despesa', amount, desc, date: paid ? anyDate : today, status: paid || !due ? 'pago' : 'pendente', due: paid ? '' : due, note: /fatura/.test(t) ? 'fatura' : 'boleto' }];
  }
  // cupom / nota fiscal: um lançamento com o total
  const amount = valueNear(lines, /valor (total|a pagar|pago)|total (r\$|a pagar|geral)|^total\b|total\s*$|valor\s*total/) || (all.length ? Math.max(...all) : 0);
  const desc = titleCase(firstName(lines) || 'Compra');
  return amount ? [{ kind: 'despesa', amount, desc, date: anyDate, status: 'pago', due: '', note: /cupom|nfc-?e|nota fiscal|sat\b/.test(t) ? 'cupom fiscal' : '' }] : [];
}

/* ---------------- extratos ---------------- */
const instOf = (orig, v, card) => { const i = findInst(orig, card); return i ? { inst: { n: i.n, of: i.of, v } } : /\bparcelad[oa]\b|\bparcelamento\b/i.test(orig) ? { instAsk: true } : {}; };
const stLine = (v, orig, date, note, raw) => ({ ...(v < 0 ? instOf(orig, Math.abs(v), note === 'fatura') : {}), kind: v < 0 ? 'despesa' : 'receita', amount: Math.abs(v), desc: niceDesc(orig), orig: orig.replace(/\s+/g, ' ').trim().slice(0, 120), date, status: 'pago', due: '', note, raw });

export function parseOFX(text) {
  const out = [], card = /<(CCSTMTRS|CREDITCARDMSGSRSV1)>/i.test(text);
  for (const b of String(text).split(/<STMTTRN>/i).slice(1)) {
    const tag = (n) => (b.match(new RegExp(`<${n}>([^<\\r\\n]*)`, 'i')) || [])[1]?.trim() || '';
    const v = toNumber(tag('TRNAMT').replace(',', '.').includes('.') ? tag('TRNAMT').replace(',', '.') : tag('TRNAMT'));
    const orig = tag('MEMO') || tag('NAME') || 'Movimentação';
    if (!v || /^saldo/i.test(orig)) continue;
    const d = tag('DTPOSTED'); const date = /^\d{8}/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : dateKey();
    out.push(stLine(v, orig, date, card ? 'fatura' : 'extrato', `${tag('MEMO')} ${tag('NAME')}`));
  }
  return out;
}
export function parseCSV(text) {
  const rows = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (rows.length < 2) return [];
  let hi = rows.findIndex((r) => /data|date/i.test(r) && /valor|value|amount|d[eé]bito|cr[eé]dito/i.test(r));
  if (hi < 0) hi = 0;
  const cnt = (ch) => rows[hi].split(ch).length;
  const sep = [';', '\t', ','].reduce((a, ch) => (cnt(ch) > cnt(a) ? ch : a));
  const split = (l) => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const head = split(rows[hi]).map(norm);
  const col = (re) => head.findIndex((h) => re.test(h));
  const cD = col(/data|date/), cDesc = col(/descri|historico|lancamento|memo|estabelec|title|titulo/), cV = col(/^valor|value|amount|quantia/),
    cDeb = col(/debito|saida/), cCred = col(/credito|entrada/);
  // fatura de cartão (ex.: Nubank "date,title,amount"): compra vem positiva
  const isCard = (col(/^title$/) >= 0 && col(/^amount$/) >= 0) || /fatura/.test(norm(rows.slice(0, hi + 1).join(' ')));
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const c = split(r);
    let v = cV >= 0 ? toNumber(c[cV]) : 0;
    if (!v && cDeb >= 0 && toNumber(c[cDeb])) v = -Math.abs(toNumber(c[cDeb]));
    if (!v && cCred >= 0 && toNumber(c[cCred])) v = Math.abs(toNumber(c[cCred]));
    if (!v) continue;
    const dm = (c[cD] || '').match(/(\d{4})-(\d{2})-(\d{2})/) || (c[cD] || '').match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    const date = dm ? (dm[1].length === 4 ? `${dm[1]}-${dm[2]}-${dm[3]}` : toDate(dm[1], dm[2], dm[3])) : null;
    if (!date || /^\s*saldo/i.test(c[cDesc] || '')) continue;
    out.push(stLine(isCard ? -v : v, c[cDesc] || 'Movimentação', date, isCard ? 'fatura' : 'extrato', r));
  }
  return out;
}

/* ---------------- extrato ou fatura em PDF/foto: uma linha = um lançamento ---------------- */
const MES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const DAY_MONTH = /(?:^|\s)(\d{1,2})\s*(?:de\s*)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?:eiro|ereiro|co|il|o|ho|osto|embro|ubro)?\b\.?(?:\s*(?:de\s*)?(20\d{2})\b)?/i;
function lineDate(line) {
  const full = datesIn(line)[0]; if (full) return full;
  const today = dateKey(); const y = Number(today.slice(0, 4));
  const fix = (d) => (d && d > today ? `${y - 1}${d.slice(4)}` : d); // dd/mm sem ano: no futuro = ano passado
  let m = line.match(/(?:^|\s)(\d{1,2})[/.-](\d{1,2})(?![/.,-]?\d)/);
  if (m) return fix(toDate(m[1], m[2], y));
  m = norm(line).match(DAY_MONTH);
  if (m) return m[3] ? toDate(m[1], MES[m[2]], m[3]) : fix(toDate(m[1], MES[m[2]], y));
  return null;
}
const stripLine = (line) => line.replace(/[+-]?\s*(?:R\$\s*)?[+-]?\s*(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}\s*[-+]?/g, ' ').replace(DATE, ' ').replace(/(?:^|\s)[A-Z]?\d{1,2}[/.-]\d{1,2}(?=\s|$)/g, ' ')
  .replace(new RegExp(DAY_MONTH.source, 'gi'), ' ').replace(/\s[DC]\s*$/, ' ').replace(/R\$/g, ' ').replace(/\s+/g, ' ').trim();
const VAL = /([+-])?\s*(?:R\$\s*)?([+-])?\s*((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}|\d+\.\d{2}(?!\d))\s*(-(?=\s|$)|[DC]\b)?/g;
/** valores da linha, com sinal: "-10,00", "- R$ 10,00", "10,00-", "10,00 D" (signed = o sinal veio escrito) */
const signedIn = (line) => [...line.matchAll(VAL)].map((m) => { const neg = m[1] === '-' || m[2] === '-' || m[4] === '-' || m[4] === 'D'; const v = toNumber(m[3]); return { v: neg ? -v : v, signed: neg || m[1] === '+' || m[2] === '+' || m[4] === 'C' }; }).filter((x) => x.v);
const TYPE_RE = /^(transfer|compra|pagamento|pix|ted|doc|aplicacao|resgate|deposito|boleto|estorno|debito|credito|saque|tarifa|rendimento)/;
const IN_RE = /recebid|salario|deposito|estorno|rendimento|resgate|credito em conta|reembolso|ted recebida/;
export function parseStatement(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cfg = state.finance.names || {};
  const nameRe = [cfg.me, cfg.partner].filter(Boolean).map((n) => new RegExp(`\\b${norm(n).trim()}`));
  const all = norm(text);
  const isCard = /fatura|cartao de credito|limite de credito|total da fatura/.test(all) && !/total de (entradas|saidas)|extrato (da|de) conta/.test(all);
  const saldoCol = lines.some((l) => /\b(valor|debito|credito)\b.*\bsaldo\b/.test(norm(l)) && !signedIn(l).length);
  const grouped = /total de (entradas|saidas)/.test(all);
  const hasSigns = lines.some((l) => signedIn(l).some((x) => x.v < 0));
  const out = []; let owner = '', day = null, sect = 0, prev = '';
  for (const full of lines) {
    // a parcela "03/10" não pode ser confundida com data
    let ins = findInst(full.replace(/^\s*\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\s/, (m) => m.replace(/./g, ' ')), isCard) && findInst(full, isCard);
    if (ins && !lineDate(ins.rest) && !day && lineDate(full)) ins = null;
    const line = ins ? ins.rest : full;
    const n = norm(line), vals = signedIn(line), own = lineDate(line);
    // extrato agrupado por dia: a data e "Total de entradas/saídas" vêm no título
    if (own && (/total de (entradas|saidas)|saldo do dia/.test(n) || (!vals.length && stripLine(line).length < 4))) { day = own; if (!/total de/.test(n)) sect = 0; }
    if (/total de entradas/.test(n)) { sect = 1; prev = ''; continue; }
    if (/total de saidas/.test(n)) { sect = -1; prev = ''; continue; }
    const date = own || day;
    if (!vals.length || !date) {
      // cabeçalho de seção (ex.: "REBECA ABREU - final 1234") vale para as linhas de baixo
      if (!vals.length && nameRe.some((re) => re.test(n))) owner = line;
      if (!vals.length) prev = !isCard && TYPE_RE.test(n) ? line : '';
      continue;
    }
    if (/\bsaldo\b|\btotal\b|vencimento|\blimite\b|pagamento minimo|valor minimo|\bjuros\b|encargos|cotacao|iof previsto/.test(n.replace(/(sem|s\/)\s*juros/g, ''))) continue;
    let { v, signed } = vals[saldoCol && vals.length > 1 ? vals.length - 2 : vals.length - 1];
    // texto comprido quebra em duas linhas: o começo ("Transferência recebida…") fica na de cima
    let label = stripLine(line); if (prev && !TYPE_RE.test(norm(label))) label = `${prev} ${label}`.trim();
    prev = ''; if (label.length < 2) label = 'Movimentação';
    if (ins) label += ` Parcela ${ins.n}/${ins.of}`;
    if (isCard) v = v < 0 || /estorno|credito de|pagamento recebido/.test(n) ? Math.abs(v) : -Math.abs(v);
    else if (!signed) {
      if (grouped && sect) v = sect * Math.abs(v);
      else if (!hasSigns) v = IN_RE.test(n) && !/enviad/.test(n) ? Math.abs(v) : -Math.abs(v);
    }
    out.push(stLine(v, label, date, isCard ? 'fatura' : 'extrato', `${line} ${owner}`));
  }
  return out.length >= (grouped || /\bextrato\b/.test(all) ? 1 : 3) ? out : [];
}

/* ---------------- nomes no extrato: só o meu conta; com os dois nomes, metade ---------------- */
export function applyNames(entries) {
  const cfg = state.finance.names || {};
  if (cfg.on === false || !cfg.me) return entries;
  const has = (txt, n) => !!n && new RegExp(`\\b${norm(n).trim()}`).test(norm(txt));
  const tagged = entries.map((e) => ({ e, me: has(e.raw || e.desc, cfg.me), pa: has(e.raw || e.desc, cfg.partner) }));
  if (!tagged.some((x) => x.me || x.pa)) return entries; // arquivo sem nomes: segue normal
  const brl = (v) => v.toFixed(2).replace('.', ',');
  return tagged.map(({ e, me, pa }) => {
    if (me && pa) {
      const half = Math.round((e.amount / 2) * 100) / 100;
      return { ...e, amount: half, total: e.amount, who: 'metade', include: true, note: `${e.note ? e.note + ' · ' : ''}dividido com ${cfg.partner} (total R$ ${brl(e.amount)})` };
    }
    if (me) return { ...e, who: 'meu', include: true };
    return { ...e, who: pa ? 'outro' : 'sem', include: false };
  });
}

/* ---------------- parcelas ---------------- */
/** tira a "próxima parcela" que a fatura só avisa e, se o banco repete a data da compra, põe a parcela no mês certo */
export function fixInstallments(entries) {
  const k = (e) => `${ruleKey(e.orig)}|${e.inst.of}|${e.date}`;
  const list = entries.filter((e) => !(e.inst && entries.some((f) => f !== e && f.inst && f.inst.n < e.inst.n && k(f) === k(e) && Math.abs(f.inst.v - e.inst.v) <= 1)));
  const ref = list.reduce((a, e) => (e.date > a ? e.date : a), '');
  const old = (e) => e.inst?.n > 1 && (new Date(ref) - new Date(e.date)) / 86400000 > 31;
  if (list.some(old)) for (const e of list) if (e.inst?.n > 1) {
    e.note = `${e.note} · compra em ${e.date.split('-').reverse().join('/')}`; e.date = addMonths(e.date, e.inst.n - 1);
  }
  return list;
}

/* ---------------- o que já está no app ---------------- */
/** guardar e resgatar não é gasto nem ganho: fica na aba Poupança */
const INVEST_RE = /aplicacao (rdb|cdb|automatica|financeira|em |poup)|resgate (rdb|cdb|automatic|de |poup|fundo)|dinheiro (guardado|retirado)|(guardad|reservad)o na caixinha|tesouro direto|aplic\.? ?aut/;
const near = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;
export const bankId = (e) => `${e.date}|${e.kind}|${e.amount}|${ruleKey(e.orig)}`;
export function matchExisting(entries) {
  const used = new Set();
  const take = (fn) => { const f = state.finance.entries.find((q) => !used.has(q.id) && fn(q)); if (f) used.add(f.id); return f; };
  const st = entries.filter((e) => e.orig).map((e) => { e.bank = bankId(e); return e; });
  // parcela que já foi lançada quando apareceu a primeira: marca como paga em vez de repetir
  const inst = (e, q, tol) => q.inst && q.inst.n === e.inst.n && q.inst.of === e.inst.of && Math.abs(q.inst.v - e.inst.v) <= tol;
  for (const e of st) if (e.inst) {
    const q = take((x) => inst(e, x, 1) && x.inst.key === ruleKey(e.orig)) || take((x) => inst(e, x, 0.1) && x.status === 'pendente');
    if (!q) continue;
    if (q.status === 'pendente') { e.pays = q.id; e.desc = q.desc; e.cat = q.cat; if (q.amount !== q.inst.v) e.amount = q.amount; } else e.dup = true;
  }
  const other = (e, q) => e.inst && q.inst && !inst(e, q, 1);
  // primeiro o mesmo texto do banco; depois mesmo dia e valor (lançado à mão ou vindo de outro formato de arquivo)
  for (const e of st) if (!e.dup && !e.pays && take((q) => q.bank === e.bank && !other(e, q))) e.dup = true;
  for (const e of st) if (!e.dup && !e.pays && take((q) => !other(e, q) && (q.bank ? q.bank.startsWith(`${e.date}|${e.kind}|${e.amount}|`) : q.kind === e.kind && q.status !== 'pendente' && q.date === e.date && q.amount === e.amount))) e.dup = true;
  for (const e of st) {
    if (e.dup) { e.include = false; continue; }
    if (e.pays) continue;
    if (INVEST_RE.test(norm(e.orig))) { e.invest = true; e.include = false; continue; }
    // pagar a fatura do cartão não é receita
    if (e.note === 'fatura' && e.kind === 'receita' && /pagamento/.test(norm(e.orig))) { e.cardPay = true; e.include = false; continue; }
    const p = take((q) => q.kind === e.kind && q.status === 'pendente' && !other(e, q) && q.amount === e.amount && near(q.due || q.date, e.date) <= 10);
    if (p) { e.pays = p.id; e.desc = p.desc; e.cat = p.cat; e.wasFixed = isFixed(p); }
  }
  return entries;
}
/** bancos ainda usam o formato antigo de acentos (Windows-1252) */
async function readText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

/** lê uma foto ou arquivo e devolve { entries, text } com categoria sugerida */
export async function readFinanceFile(file, progress, password = '') {
  const name = (file.name || '').toLowerCase();
  let entries = [], text = '';
  if (file.type.startsWith('image/') || /\.(jpe?g|png|heic|webp)$/.test(name)) {
    progress?.('Preparando a foto…', 0.02);
    text = await ocr(await prepImage(file), progress);
    entries = parseStatement(text); if (!entries.length) entries = parseDocText(text);
  } else if (file.type === 'application/pdf' || name.endsWith('.pdf')) {
    text = await pdfText(file, progress, password);
    entries = /<STMTTRN>/i.test(text) ? parseOFX(text) : parseStatement(text);
    if (!entries.length) entries = parseDocText(text);
  } else {
    text = await readText(file);
    entries = /<STMTTRN>/i.test(text) || name.endsWith('.ofx') ? parseOFX(text) : (name.endsWith('.csv') || /;|,/.test(text.split('\n')[0]) ? parseCSV(text) : (parseStatement(text).length ? parseStatement(text) : parseDocText(text)));
  }
  progress?.('Pronto!', 1);
  // em extrato (várias linhas) cada lançamento olha só a própria descrição
  entries = applyNames(fixInstallments(entries));
  entries = entries.map((e) => {
    const r = e.orig && ruleFor(e); // do jeito que você ensinou da última vez
    return r ? { ...e, desc: r.desc, cat: r.cat, known: true } : { ...e, cat: guessCat(e.desc, e.kind, entries.length === 1 && !e.orig ? text : '') };
  });
  return { text, entries: matchExisting(entries) };
}
