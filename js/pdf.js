// Gerador simples de PDF (texto, linhas, retângulos e rosca), feito no próprio aparelho, sem internet.
const W1 = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const WB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const SPECIAL = { '–': 150, '—': 151, '•': 149, '…': 133, '“': 147, '”': 148, '‘': 145, '’': 146, '€': 128 };
/** só o que a letra padrão do PDF tem (sem emoji) */
const clean = (s) => [...String(s ?? '').normalize('NFC').replace(/−/g, '-').replace(/[\u00a0\u202f]/g, ' ')].filter((c) => (c >= ' ' && c <= '~') || (c >= '\u00a1' && c <= '\u00ff') || SPECIAL[c]).join('').replace(/ {2,}/g, ' ');
export function textWidth(s, size, bold = false) {
  let w = 0;
  for (const c of clean(s)) { const b = c.normalize('NFD').charCodeAt(0); w += (bold ? WB : W1)[b - 32] ?? 556; }
  return (w * size) / 1000;
}
const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
const n = (v) => (Math.round(v * 100) / 100).toString();

export class PDF {
  constructor() { this.w = 595; this.h = 842; this.pages = []; this.page(); }
  page() { this.ops = []; this.pages.push(this.ops); }
  /** y conta de cima para baixo */
  rect(x, y, w, h, color) { this.ops.push(`${rgb(color)} rg ${n(x)} ${n(this.h - y - h)} ${n(w)} ${n(h)} re f`); }
  line(x1, y1, x2, y2, color = '#dddddd', lw = 0.7) { this.ops.push(`${rgb(color)} RG ${lw} w ${n(x1)} ${n(this.h - y1)} m ${n(x2)} ${n(this.h - y2)} l S`); }
  text(s, x, y, { size = 10, bold = false, color = '#1f1724', align = 'left', max = 0 } = {}) {
    let t = clean(s);
    if (max && textWidth(t, size, bold) > max) { while (t && textWidth(`${t}…`, size, bold) > max) t = t.slice(0, -1); t = `${t.trim()}…`; }
    const tw = textWidth(t, size, bold); const px = align === 'right' ? x - tw : align === 'center' ? x - tw / 2 : x;
    const hex = [...t].map((c) => (SPECIAL[c] || c.charCodeAt(0)).toString(16).padStart(2, '0')).join('');
    this.ops.push(`BT /${bold ? 'B' : 'R'} ${size} Tf ${rgb(color)} rg ${n(px)} ${n(this.h - y)} Td <${hex}> Tj ET`);
  }
  /** rosca: parts = [{ v, color }] */
  ring(cx, cy, r, thick, parts) {
    const total = parts.reduce((a, p) => a + p.v, 0) || 1; let a = -Math.PI / 2; const Y = this.h - cy;
    for (const p of parts) {
      const end = a + (p.v / total) * Math.PI * 2, steps = Math.max(1, Math.ceil((end - a) / 0.08)), pts = [];
      for (let i = 0; i <= steps; i++) { const t = a + ((end - a) * i) / steps; pts.push([cx + r * Math.cos(t), Y - r * Math.sin(t)]); }
      for (let i = steps; i >= 0; i--) { const t = a + ((end - a) * i) / steps; pts.push([cx + (r - thick) * Math.cos(t), Y - (r - thick) * Math.sin(t)]); }
      this.ops.push(`${rgb(p.color)} rg 1 1 1 RG 1.2 w ${pts.map(([x, y], i) => `${n(x)} ${n(y)} ${i ? 'l' : 'm'}`).join(' ')} h ${parts.length > 1 ? 'B' : 'f'}`);
      a = end;
    }
  }
  blob() {
    const np = this.pages.length, objs = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = `<< /Type /Pages /Count ${np} /Kids [${this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`;
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    this.pages.forEach((ops, i) => {
      const body = ops.join('\n');
      objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.w} ${this.h}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
      objs[6 + i * 2] = `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
    });
    let out = '%PDF-1.4\n'; const at = [];
    for (let i = 1; i < objs.length; i++) { at[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const x = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
    return new Blob([out], { type: 'application/pdf' }); // só caracteres simples: 1 letra = 1 byte
  }
}
