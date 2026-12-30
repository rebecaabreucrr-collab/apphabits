// Aparência: três cores escolhidas, tema, tipo de letra e tamanho do texto.
import { state } from './store.js';

/** cores prontas: [principal, destaque, fundo]; as quatro primeiras são os visuais originais do app */
export const PALETTES = {
  rosa: ['Rosa', '#8B5CF6', '#EC4899', '#FFF7F8'], lavanda: ['Lavanda', '#8B5CF6', '#38BDF8', '#F7F5FF'], ceu: ['Céu', '#0EA5E9', '#A78BFA', '#F2F9FF'], minimal: ['Minimalista', '#EC4899', '#8B5CF6', '#FBFAFC'],
  marinho: ['Azul-marinho e rosa', '#04316A', '#D33B76', '#FBF6F8'], verde: ['Verde e pêssego', '#2F6B57', '#D9734E', '#F8FAF6'], vinho: ['Vinho e areia', '#7A2340', '#B7791F', '#FBF7F2'], grafite: ['Grafite e lilás', '#3B3F58', '#8B6BD9', '#F7F7FA'],
};
export const ORIGINAL = ['rosa', 'lavanda', 'ceu', 'minimal'];
const SYS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
export const FONTS = { padrao: 'Padrão do aparelho', montserrat: 'Montserrat', poppins: 'Poppins', inter: 'Inter', nunito: 'Nunito', quicksand: 'Quicksand', raleway: 'Raleway', lora: 'Lora' };
export const fontFamily = (k) => (FONTS[k] && k !== 'padrao' ? `"MR ${FONTS[k]}", ${k === 'lora' ? 'Georgia, serif' : SYS}` : SYS);
export const SIZES = [13, 14, 15, 16, 17, 18, 19, 20];

export const isHex = (s) => /^#[0-9a-f]{6}$/i.test(s);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (a) => `#${a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** aproxima a cor de "to" até dar para ler sobre "on" */
const until = (c, on, ratio, to) => { let out = c; for (let t = 0.06; contrast(out, on) < ratio && t <= 1; t += 0.06) out = mix(c, to, t); return out; };
/** fundo claro o bastante para o texto escuro */
export const lightBg = (c) => until(c, '#1F1724', 13, '#FFFFFF');

/** cores que valem agora: as escolhidas ou as do visual pronto */
export const colorsNow = () => { const l = state.settings.look; return l ? [l.main, l.accent, l.bg] : (PALETTES[state.settings.layout] || PALETTES.rosa).slice(1); };
export const isDark = () => state.settings.theme === 'dark' || (state.settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);

function vars([main, accent, bg], dark) {
  const surf = dark ? mix('#1F1823', main, 0.1) : '#FFFFFF';
  let m = until(main, '#FFFFFF', 4.6, '#000000'); if (dark) m = until(m, surf, 1.7, '#FFFFFF');
  const a = until(accent, surf, 4.5, dark ? '#FFFFFF' : '#000000'), mt = until(main, surf, 4.5, dark ? '#FFFFFF' : '#000000');
  const m2 = until(mix(m, accent, 0.45), '#FFFFFF', 4.5, '#000000'), base = dark ? mix('#140F17', main, 0.1) : bg;
  return {
    '--bg': base, '--surface': surf, '--surface-2': dark ? mix('#2A2130', main, 0.12) : mix(bg, main, 0.05), '--line': dark ? mix('#33283A', main, 0.15) : mix(bg, main, 0.11),
    '--accent': a, '--accent-2': mt, '--ok': mt, '--warn': a, '--hero': `linear-gradient(135deg, ${m} 0%, ${m2} 100%)`, '--btn-grad': `linear-gradient(135deg, ${m}, ${m})`, '--bar-grad': `linear-gradient(90deg, ${mt}, ${a})`,
    '--glow': `${m}38`, '--c-violet': mt, '--c-slate': mt, '--c-pink': a, '--c-rose': a,
  };
}
const NAMES = ['--bg', '--surface', '--surface-2', '--line', '--accent', '--accent-2', '--ok', '--warn', '--hero', '--btn-grad', '--bar-grad', '--glow', '--c-violet', '--c-slate', '--c-pink', '--c-rose'];

export function applyLook(preview) {
  const st = state.settings, root = document.documentElement, own = preview || st.look;
  root.className = `layout-${own ? 'rosa look-own' : st.layout || 'rosa'}`;
  if (st.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = st.theme;
  const v = own ? vars([own.main, own.accent, own.bg], isDark()) : {};
  for (const n of NAMES) if (v[n]) root.style.setProperty(n, v[n]); else root.style.removeProperty(n);
  root.style.setProperty('--font', fontFamily(st.font));
  root.style.setProperty('--fs', String((Number(st.size) || 16) / 16));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (state) applyLook(); });
