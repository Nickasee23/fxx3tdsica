import { useEffect, useState, useCallback, useRef } from 'preact/hooks';
import { api, mediaUrl, uploadFile, registerYadisk } from './api.js';
import { bgSrc } from './lib/bgsrc.js';
import { TrainIcon } from './lib/trains.jsx';
import { tx } from './lib/texts.js';

export const TZ = 'Asia/Yekaterinburg';
export const fmtDate = (iso, opts = { dateStyle: 'medium', timeStyle: 'short' }) => (iso ? new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, ...opts }).format(new Date(iso)) : '—');
/** ISO UTC → значение для <input type="datetime-local"> по Екатеринбургу */
export const toEkbInput = (iso) => (iso ? new Date(Date.parse(iso) + 5 * 3600e3).toISOString().slice(0, 16) : '');
/** <input type="datetime-local"> (Екатеринбург) → ISO UTC */
export const fromEkbInput = (v) => (v ? new Date(Date.parse(v + ':00+05:00')).toISOString() : null);

export const navigate = (path) => { location.hash = '#' + path; };

/** Как обращаться: «Как к вам обращаться» из личного кабинета, иначе имя из ФИО (Фамилия Имя Отчество → Имя). */
export function callName(u) {
  if (!u) return '';
  if (u.first_name) return u.first_name;
  const p = String(u.full_name || '').trim().split(/\s+/);
  return p.length >= 2 ? p[1] : p[0] || '';
}

// ===== Оформление: настройки владельца → CSS-переменные =====
export const FONTS = {
  system: ["Как в библиотеке (системный)", "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"],
  arial: ['Arial / Helvetica', "Arial, 'Helvetica Neue', Helvetica, sans-serif"],
  serif: ['С засечками (Georgia)', "Georgia, 'PT Serif', 'Times New Roman', serif"],
  rounded: ['Округлый', "'SF Pro Rounded', 'Nunito', 'Segoe UI', Roboto, sans-serif"],
  mono: ['Моноширинный', "ui-monospace, Menlo, Consolas, monospace"],
};
export const THEME_DEFAULTS = { accent: '#0a5bd8', header_bg: '#0b1f3a', bg_color: '#eef2f7', text_color: '#14181f', button_color: '', button_text_color: '#ffffff', font: 'system', heading_scale: 1, glass: 0.55, dim: 0.35, test_theme: 'blue', tile_size: 'l', tile_layout: 'grid', login_bg_mode: 'color', login_bg_color: '#0b1f3a' };
export function themeVars(site = {}) {
  const t = { ...THEME_DEFAULTS, ...Object.fromEntries(Object.entries(site).filter(([, v]) => v !== '' && v != null)) };
  return {
    '--accent': t.accent, '--header': t.header_bg, '--bg': t.bg_color, '--text': t.text_color,
    '--btn': t.button_color || t.accent, '--btn-text': t.button_text_color, '--font': (FONTS[t.font] || FONTS.system)[1],
    '--h-scale': String(Number(t.heading_scale) || 1), '--glass': String(Math.min(Math.max(Number(t.glass), 0.05), 0.95)), '--dim': String(Math.min(Math.max(Number(t.dim), 0), 0.9)),
  };
}
export function applyTheme(site) {
  const el = document.documentElement;
  for (const [k, v] of Object.entries(themeVars(site))) el.style.setProperty(k, v);
  el.dataset.tiles = site.tile_size || 'l';
}

/** Аватар пользователя (или инициалы) */
export function Avatar({ user, size = 40, id }) {
  const url = useMediaUrl(id ?? user?.avatar_media_id);
  const ini = String(user?.full_name || '?').split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  return url ? <img class="avatar" src={url} alt="" style={{ width: `${size}px`, height: `${size}px` }} /> : <span class="avatar avatar-ini" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px` }}>{ini}</span>;
}

export function useAsync(fn, deps = []) {
  const [state, set] = useState({ loading: true, data: null, error: null });
  const run = useCallback(() => {
    set((s) => ({ ...s, loading: true }));
    return fn().then((data) => set({ loading: false, data, error: null }), (error) => set({ loading: false, data: null, error }));
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}

/** Постраничная навигация для списков админки: total/limit/offset приходят с сервера */
export function Pager({ data, onOffset }) {
  if (!data || !data.total || data.total <= data.limit) return data?.total ? <p class="muted small">Всего: {data.total}</p> : null;
  const from = data.offset + 1, to = Math.min(data.offset + data.limit, data.total);
  return (
    <div class="row pager" style="align-items:center;justify-content:center;gap:12px;margin:12px 0">
      <button class="btn btn-secondary" disabled={data.offset <= 0} onClick={() => onOffset(Math.max(0, data.offset - data.limit))}>← Назад</button>
      <span class="muted small">{from}–{to} из {data.total}</span>
      <button class="btn btn-secondary" disabled={to >= data.total} onClick={() => onOffset(data.offset + data.limit)}>Далее →</button>
    </div>
  );
}

// ===== Иконки в стиле iOS (линейные, в полупрозрачной плитке) =====
const P = {
  // ТЗ 06.12: силуэт волонтёра (человек с поднятой рукой) и фонарик «Проекта Тьма»
  volunteer: 'M12 6.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM7 9.5l5 1 5-4M12 10.5V15m0 0-3 6m3-6 3 6M9 13l-3 2',
  flashlight: 'M7 3h10v4l-3 4v9a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-9L7 7V3zm0 4h10M12 14v2M3 3l2 2M21 3l-2 2',
  hockey: 'M4 4l7 12h7a2 2 0 0 1 0 4H9L3 5M15 20h3',
  basket: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10zM9 11h6M12 8v6',
  shield2: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3zm-3 9h6m-3-3v6',
  train: 'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm-3 8h16M8 21l2-3m6 3-2-3M8 14.5h.01M16 14.5h.01',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4 3.5 2.5-1.3 4h-4.4l-1.3-4zM12 3v4m3.5 2.5 4.6-1.5M14.2 13.5l2.8 3.8m-7.2-3.8L7 17.3M8.5 9.5 3.9 8',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm7.4 3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5zm0 16a2 2 0 0 1 2-2h13v2H6a2 2 0 0 1-2 0zM8 7h7M8 11h5',
  check: 'M9 11l2.5 2.5L16 9M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  ticket: 'M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4V8zm7-2v12',
  play: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-2 5.5v7l6-3.5z',
  note: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 8v5m0-8h.01',
  chat: 'M4 5h16v11H9l-5 4V5zm4 5h.01M12 10h.01M16 10h.01',
  chart: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0m1-10a3 3 0 1 0 0-6m5 16a6 6 0 0 0-4-5.7',
  image: 'M4 5h16v14H4zm0 11 5-5 4 4 2-2 5 5M15 9h.01',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z',
  spark: 'M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 15l1 2 2 1-2 1-1 2-1-2-2-1 2-1z',
  calendar: 'M5 5h14v15H5zM5 9h14M9 3v4m6-4v4',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  back: 'M15 5l-7 7 7 7',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  review: 'M4 4h16v12H8l-4 4zM8 9l2 2 4-4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 20h16',
  plus: 'M12 5v14M5 12h14',
  volume: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6m2.5-8.5a7.5 7.5 0 0 1 0 11',
  pause: 'M8 5v14M16 5v14',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  download: 'M12 4v12m-5-5 5 5 5-5M4 20h16',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 2',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm3 15h2',
  monitor: 'M3 5h18v11H3zM8 20h8M12 16v4',
  shuffle: 'M4 7h3l10 10h3M4 17h3l3-3m4-4 3-3h3M17 4l3 3-3 3M17 14l3 3-3 3',
  doc: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5',
  // из Tabler Icons (MIT)
  home: 'M5 12l-2 0l9 -9l9 9l-2 0M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6',
  grid: 'M4 4h6v6h-6zM14 4h6v6h-6zM4 14h6v6h-6zM14 14h6v6h-6z',
  palette: 'M12 21a9 9 0 0 1 0 -18c4.97 0 9 3.582 9 8c0 1.06 -.474 2.078 -1.318 2.828c-.844 .75 -1.989 1.172 -3.182 1.172h-2.5a2 2 0 0 0 -1 3.75a1.3 1.3 0 0 1 -1 2.25 M8.5 10.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M12.5 7.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M16.5 10.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
  telegram: 'M15 10l-4 4l6 6l4 -16l-18 7l4 2l2 6l3 -4',
  vk: 'M14 19h-4a8 8 0 0 1 -8 -8v-5h4v5a4 4 0 0 0 4 4h0v-9h4v4.5l.03 0a4.531 4.531 0 0 0 3.97 -4.496h4l-.342 1.711a6.858 6.858 0 0 1 -3.658 4.789h0a5.34 5.34 0 0 1 3.566 4.111l.434 2.389h0h-4a4.531 4.531 0 0 0 -3.97 -4.496v4.5z',
  cloud: 'M6.657 18c-2.572 0 -4.657 -2.007 -4.657 -4.483c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 1.927 -1.551 3.487 -3.465 3.487h-11.878',
  news: 'M16 6h3a1 1 0 0 1 1 1v11a2 2 0 0 1 -4 0v-13a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1v12a3 3 0 0 0 3 3h11 M8 8l4 0 M8 12l4 0 M8 16l4 0',
  flag: 'M5 5a5 5 0 0 1 7 0a5 5 0 0 0 7 0v9a5 5 0 0 1 -7 0a5 5 0 0 0 -7 0v-9z M5 21v-7',
  copy: 'M7 7m0 2.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1',
  cash: 'M7 15h-3a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v3 M7 9m0 1a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z M12 14a2 2 0 1 0 4 0a2 2 0 0 0 -4 0',
  wallet: 'M17 8v-3a1 1 0 0 0 -1 -1h-10a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1 -1 1h-12a2 2 0 0 1 -2 -2v-12 M20 12v4h-4a2 2 0 0 1 0 -4h4',
  moon: 'M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z',
  sun: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7',
  layers: 'M12 4l-8 4l8 4l8 -4l-8 -4 M4 12l8 4l8 -4 M4 16l8 4l8 -4',
  tree: 'M3 15m0 2a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2z M15 15m0 2a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2z M9 3m0 2a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2z M6 15v-1a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v1 M12 9l0 3',
  alert: 'M12 9v4 M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z M12 16h.01',
  refresh: 'M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4 M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4',
  star: 'M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z',
  wifioff: 'M12 18l.01 0 M9.172 15.172a4 4 0 0 1 5.656 0 M6.343 12.343a7.963 7.963 0 0 1 3.864 -2.14m4.163 .155a7.965 7.965 0 0 1 3.287 2 M3.515 9.515a12 12 0 0 1 3.544 -2.455m3.101 -.92a12 12 0 0 1 10.325 3.374 M3 3l18 18',
  skate: 'M5.905 5h3.418a1 1 0 0 1 .928 .629l1.143 2.856a3 3 0 0 0 2.207 1.83l4.717 .926a2.084 2.084 0 0 1 1.682 2.045v.714a1 1 0 0 1 -1 1h-13.895a1 1 0 0 1 -1 -1.1l.8 -8a1 1 0 0 1 1 -.9z M3 19h17a1 1 0 0 0 1 -1 M9 15v4 M15 15v4',
  map: 'M3 7l6 -3l6 3l6 -3v13l-6 3l-6 -3l-6 3v-13 M9 4v13 M15 7v13',
  camera: 'M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2 M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
  gift: 'M3 8m0 1a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1z M12 8l0 13 M19 12v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-7 M7.5 8a2.5 2.5 0 0 1 0 -5a4.8 8 0 0 1 4.5 5a4.8 8 0 0 1 4.5 -5a2.5 2.5 0 0 1 0 5',
  repeat: 'M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3 M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3',
  percent: 'M17 17m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M7 7m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M6 18l12 -12',
  calc: 'M4 3m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z M8 7m0 1a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v1a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1z M8 14l0 .01 M12 14l0 .01 M16 14l0 .01 M8 17l0 .01 M12 17l0 .01 M16 17l0 .01',
  eye: 'M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6',
  eyeoff: 'M10.585 10.587a2 2 0 0 0 2.829 2.828 M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87 M3 3l18 18',
  lock: 'M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0 M8 11v-4a4 4 0 1 1 8 0v4',
  trophy: 'M8 21l8 0 M12 17l0 4 M7 4l10 0 M17 4v8a5 5 0 0 1 -10 0v-8 M5 9m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M19 9m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  stadium: 'M12 12m-8 0a8 2 0 1 0 16 0a8 2 0 1 0 -16 0 M4 12v7c0 .94 2.51 1.785 6 2v-3h4v3c3.435 -.225 6 -1.07 6 -2v-7 M15 6h4v-3h-4v7 M7 6h4v-3h-4v7',
  whistle: 'M18 8a3 3 0 0 1 0 6 M10 8v11a1 1 0 0 1 -1 1h-1a1 1 0 0 1 -1 -1v-5 M12 8h0l4.524 -3.77a.9 .9 0 0 1 1.476 .692v12.156a.9 .9 0 0 1 -1.476 .692l-4.524 -3.77h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h8',
  route: 'M3 19a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M19 7a2 2 0 1 0 0 -4a2 2 0 0 0 0 4z M11 19h5.5a3.5 3.5 0 0 0 0 -7h-8a3.5 3.5 0 0 1 0 -7h4.5',
  coffee: 'M3 14c.83 .642 2.077 1.017 3.5 1c1.423 .017 2.67 -.358 3.5 -1c.83 -.642 2.077 -1.017 3.5 -1c1.423 -.017 2.67 .358 3.5 1 M8 3a2.4 2.4 0 0 0 -1 2a2.4 2.4 0 0 0 1 2 M12 3a2.4 2.4 0 0 0 -1 2a2.4 2.4 0 0 0 1 2 M3 10h14v5a6 6 0 0 1 -6 6h-2a6 6 0 0 1 -6 -6v-5z M16.746 16.726a3 3 0 1 0 .252 -5.555',
  door: 'M13 12v.01 M3 21h18 M5 21v-16a2 2 0 0 1 2 -2h7.5m2.5 10.5v7.5 M14 7h7m-3 -3l3 3l-3 3',
  msg: 'M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z M12 8v3 M12 14v.01',
  sliders: 'M4 10a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M6 4v4 M6 12v8 M10 16a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M12 4v10 M12 18v2 M16 7a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M18 4v1 M18 9v11',
  wind: 'M5 8h8.5a2.5 2.5 0 1 0 -2.34 -3.24 M3 12h15.5a2.5 2.5 0 1 1 -2.34 3.24 M4 16h5.5a2.5 2.5 0 1 1 -2.34 3.24',
  drop: 'M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0c2.602 -2.105 3.262 -5.708 1.566 -8.546l-4.89 -7.26c-.42 -.625 -1.287 -.803 -1.936 -.397a1.376 1.376 0 0 0 -.41 .397l-4.893 7.26c-1.695 2.838 -1.035 6.441 1.567 8.546z',
  temp: 'M10 13.5a4 4 0 1 0 4 0v-8.5a2 2 0 0 0 -4 0v8.5 M10 9l4 0',
  list: 'M13 5h8 M13 9h5 M13 15h8 M13 19h5 M3 4m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z M3 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z',
  box: 'M3 4m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v0a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-10 M10 12l4 0',
  edit: 'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4 M13.5 6.5l4 4',
  trash: 'M4 7l16 0 M10 11l0 6 M14 11l0 6 M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12 M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3',
  dup: 'M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z M4.012 16.737a2 2 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1 M11 14h6 M14 11v6',
  arrowup: 'M12 5l0 14 M18 11l-6 -6 M6 11l6 -6',
  arrowright: 'M5 12h14 M13 6l6 6 -6 6',
  arrowdown: 'M12 5l0 14 M18 13l-6 6 M6 13l6 6',
  external: 'M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6 M11 13l9 -9 M15 4h5v5',
  save: 'M6 4h10l4 4v10a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2 M12 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M14 4l0 4l-6 0l0 -4',
  checkcircle: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M9 12l2 2l4 -4',
  x: 'M18 6l-12 12 M6 6l12 12',
  filter: 'M4 4h16v2.172a2 2 0 0 1 -.586 1.414l-4.414 4.414v7l-6 2v-8.5l-4.48 -4.928a2 2 0 0 1 -.52 -1.345v-2.227z',
  history: 'M12 8l0 4l2 2 M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5',
  loyal: 'M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572 M12 6l-3.293 3.293a1 1 0 0 0 0 1.414l.543 .543c.69 .69 1.81 .69 2.5 0l1 -1a3.182 3.182 0 0 1 4.5 0l2.25 2.25 M12.5 15.5l2 2 M15 13l2 2',
  book2: 'M19 4v16h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12z M19 16h-12a2 2 0 0 0 -2 2 M9 8h6',
  offline: 'M19 18a3.5 3.5 0 0 0 0 -7h-1a5 4.5 0 0 0 -11 -2a4.6 4.4 0 0 0 -2.1 8.4 M12 13l0 9 M9 19l3 3l3 -3',
  vid: 'M15 10l4.553 -2.276a1 1 0 0 1 1.447 .894v6.764a1 1 0 0 1 -1.447 .894l-4.553 -2.276v-4z M3 6m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z',
};
let LIB = null, libWait = null;
export const loadIconLib = () => (libWait ||= import('./lib/icons-lib.js').then((m) => { LIB = Object.fromEntries(m.ICON_LIB.map((x) => [x.id, x.svg])); return m; }));
function LibIcon({ id, size, stroke }) {
  const [, force] = useState(0);
  useEffect(() => { if (!LIB) loadIconLib().then(() => force(1)); }, []);
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: LIB?.[id] || '' }} />;
}
export function Icon({ name, size = 24, stroke = 'currentColor' }) {
  if (typeof name === 'string' && name.startsWith('tb:')) return <LibIcon id={name.slice(3)} size={size} stroke={stroke} />;
  if (typeof name === 'string' && name.startsWith('train:')) return <TrainIcon id={name.slice(6)} size={size} />;
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[name] || P.info} /></svg>);
}
export const ICONS = Object.keys(P);

/** T25: цвет плитки значка по смыслу; белый значок на насыщенном фоне — контраст ≥ 4.5:1 (WCAG AA) */
const TONES = ['#1d4ed8', '#047857', '#b45309', '#b91c1c', '#6d28d9', '#0f766e', '#475569', '#be185d', '#4338ca', '#0e7490'];
const TONE = { train: '#1d4ed8', ball: '#047857', stadium: '#1d4ed8', gear: '#475569', book: '#4338ca', book2: '#4338ca', check: '#047857', ticket: '#b45309', play: '#b91c1c', vid: '#b91c1c', note: '#0f766e', info: '#1d4ed8', chat: '#6d28d9', chart: '#0e7490', trophy: '#b45309', loyal: '#b45309', users: '#047857', user: '#0f766e', calendar: '#be185d', clock: '#0e7490', image: '#be185d', palette: '#be185d', folder: '#475569', news: '#0e7490', sun: '#b45309', question: '#6d28d9', bell: '#b91c1c', list: '#4338ca', star: '#b45309' };
export function iconTone(name) {
  const k = String(name || '').replace(/^tb:/, '');
  if (TONE[k]) return TONE[k];
  let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

/** Плитки раздела: крупные «стеклянные» (iOS Materials). Размер, раскладка, порядок, иконка, обложка и подпись — из оформления. */
export function Tiles({ tiles, onOpen, layout = 'grid', size = 'l' }) {
  const list = tiles.filter((t) => t.visible !== false);
  return (
    <div class={`tiles tiles-${layout} tiles-${size} tiles-n${Math.min(list.length, 4)}`}>
      {list.map((t) => (
        <button class="tile glass" onClick={() => onOpen(t)} key={t.id}>
          <span class={`tile-icon ${t.image_url ? 'has-photo' : 'toned'} ${String(t.icon || '').startsWith('train:') ? 'is-train' : ''}`} style={{ ...(t.image_url ? { backgroundImage: `url(${t.image_url})` } : { backgroundColor: t.icon_bg || iconTone(t.icon), color: t.icon_color || '#fff' }) }}>{!t.image_url && <Icon name={t.icon} size={String(t.icon || '').startsWith('train:') ? (size === 's' ? 40 : 56) : size === 's' ? 26 : 34} />}</span>
          <span class="tile-text"><span class="tile-title">{t.title}</span>{t.caption && <span class="tile-cap">{t.caption}</span>}</span>
        </button>
      ))}
    </div>
  );
}

/** Превью площадки без ключа: YouTube отдаёт кадр по адресу img.youtube.com (ТЗ 29.11, A44) */
export function platformThumb(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  return m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : null;
}
/** Обложка видео по порядку: своя / кадр из ролика → превью площадки → обложка темы → фирменная (закреплённая владельцем) → пиктограмма */
export function videoFallback(settings, topic) {
  const u = settings?.image_urls || {};
  return (topic && u[`video_topic:${topic}`]) || u.video_default || null;
}
export function VideoCover({ v, settings, icon = 'play' }) {
  const thumb = !v.cover_media_id ? platformThumb(v.external_url) || videoFallback(settings, v.topic) : null;
  if (thumb) return <div class="cover"><img src={thumb} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" /></div>;
  return <Cover id={v.cover_media_id} icon={icon} />;
}
/** Обложка (видео, урок): одинаковые пропорции 16:9, при отсутствии — пиктограмма */
export function Cover({ id, icon = 'play', title }) {
  const url = useMediaUrl(id);
  return <div class="cover">{url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <span class="cover-ph"><Icon name={icon} size={40} /></span>}{title && <span class="sr-only">{title}</span>}</div>;
}

/** Панель выбранных фильтров с кнопкой «Сбросить» */
export function ActiveFilters({ items, onReset }) {
  const act = items.filter((x) => x.value);
  if (!act.length) return null;
  return <div class="chips">{act.map((x) => <span class="chip" key={x.label}>{x.label}: <b>{x.text || x.value}</b>{x.clear && <button aria-label="Убрать" onClick={x.clear}>✕</button>}</span>)}<button class="btn btn-ghost" onClick={onReset}>Сбросить</button></div>;
}

/** Фон раздела: фото владельца с затемнением (настройка «Затемнение»), без фото — спокойный цвет */
export function SectionBg({ url, mobileUrl }) {
  if (!url && !mobileUrl) return <div class="page-bg page-bg-plain" />;
  const mb = bgSrc(mobileUrl), db = bgSrc(url || mobileUrl);
  return (<div class="page-bg"><picture>{mobileUrl && <source media="(max-width: 700px)" srcSet={mb.srcSet || mobileUrl} sizes={mb.sizes} />}<img src={url || mobileUrl} srcSet={db.srcSet} sizes={db.sizes} alt="" decoding="async" fetchpriority="low" /></picture><div class="page-bg-dim" /></div>);
}
export const Bg = SectionBg;

export function Header({ title, back, right }) {
  return (
    <div class="subhead">
      {back && <button class="icon-btn" onClick={() => (typeof back === 'string' ? navigate(back) : history.back())} aria-label="Назад"><Icon name="back" /></button>}
      <h1>{typeof title === 'string' ? tx(typeof window !== 'undefined' ? window.__ucSettings : null, 'h:' + title, title) : title}</h1>
      <div class="grow" />
      {right}
    </div>
  );
}

export const Card = ({ children, class: cls = '', ...p }) => <div class={`card ${cls}`} {...p}>{children}</div>;
export const Btn = ({ children, kind = 'primary', ...p }) => <button class={`btn btn-${kind}`} {...p}>{children}</button>;
export const Badge = ({ children, tone = 'gray' }) => <span class={`badge badge-${tone}`}>{children}</span>;
export const SampleBadge = ({ show }) => (show ? <Badge tone="orange">Пример</Badge> : null);
export const StatusBadge = ({ status }) => {
  const m = { draft: ['Черновик', 'gray'], published: ['Опубликовано', 'green'], unpublished: ['Снято', 'red'], closed: ['Закрыт', 'gray'], in_progress: ['В процессе', 'blue'], pending_review: ['Ожидает проверки', 'orange'], graded: ['Оценено', 'green'] };
  const [t, tone] = m[status] || [status, 'gray'];
  return <Badge tone={tone}>{t}</Badge>;
};
export const Loading = () => <div class="loading"><span class="spinner" /> Загрузка…</div>;
export const ErrorBox = ({ error }) => (error ? <div class="error">{error.message || String(error)}</div> : null);
export const Empty = ({ children }) => <div class="empty">{children}</div>;

export function Field({ label, hint, children }) {
  return (<label class="field"><span class="field-label">{label}</span>{children}{hint && <span class="field-hint">{hint}</span>}</label>);
}

// ---- Окна редактирования (ТЗ 05.12.2026, стр. 2) ----
// • Основная кнопка закреплена у нижнего края окна, прокручивается только содержимое (CSS .modal-body + последний ряд кнопок).
// • Клик рядом, крестик, Esc или переход по ссылке сайта: если значения полей совпадают с исходными — окно закрывается сразу,
//   иначе вопрос «Сохранить изменения перед выходом?» [Сохранить] [Выйти]; закрытие вопроса возвращает к вводу.
//   «Сохранить» нажимает основную кнопку окна: при ошибке окно остаётся открытым и введённое сохраняется.
// Исходное состояние снимается перед первым действием пользователя (после загрузки данных), поэтому подгрузка значений не считается правкой.
const modalStack = [];
const SAVE_RE = /^\s*(Сохранить|Опубликовать|Записать|Применить|Добавить|Создать|Задать|Отправить)/i;
const saveBtn = (root) => { const list = [...(root?.querySelectorAll('button:not([disabled])') || [])].filter((b) => !b.closest('.modal-ask') && SAVE_RE.test(b.textContent || '')); return list[list.length - 1] || null; };
const formState = (root) => {
  if (!root) return '';
  return [...root.querySelectorAll('input, select, textarea')].filter((el) => !el.closest('[data-nodirty]') && el.type !== 'file' && el.type !== 'button' && el.type !== 'submit')
    .map((el) => (el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? '1' : '0') : el.multiple ? [...el.selectedOptions].map((o) => o.value).join(',') : el.value)).join('\u0001');
};
export function Modal({ title, onClose, children, wide, guard = true }) {
  const body = useRef(null), snap = useRef(null), me = useRef({});
  const [ask, setAsk] = useState(false);
  const take = () => { if (snap.current === null) snap.current = formState(body.current); };
  // окно считается формой редактирования, только если в нём есть кнопка записи («Сохранить», «Опубликовать», …)
  const dirty = () => guard && snap.current !== null && !!saveBtn(body.current) && formState(body.current) !== snap.current;
  const tryClose = () => { if (dirty()) setAsk(true); else onClose(); };
  me.current.tryClose = tryClose; me.current.ask = ask;
  useEffect(() => {
    const id = me.current; modalStack.push(id);
    const h = (e) => { if (e.key !== 'Escape' || modalStack[modalStack.length - 1] !== id) return; e.stopPropagation(); if (id.ask) setAsk(false); else id.tryClose(); };
    // переход по ссылке сайта при несохранённых правках — сначала вопрос
    const link = (e) => { const a = e.target.closest && e.target.closest('a[href^="#/"]'); if (!a || modalStack[modalStack.length - 1] !== id || !dirty()) return; e.preventDefault(); e.stopPropagation(); id.pendingHref = a.getAttribute('href'); setAsk(true); };
    addEventListener('keydown', h); document.addEventListener('click', link, true);
    return () => { removeEventListener('keydown', h); document.removeEventListener('click', link, true); const i = modalStack.indexOf(id); if (i >= 0) modalStack.splice(i, 1); };
  }, []);
  const leave = () => { setAsk(false); const href = me.current.pendingHref; me.current.pendingHref = null; onClose(); if (href) location.hash = href.slice(1); };
  const saveAndLeave = () => {
    setAsk(false);
    const primary = saveBtn(body.current);
    if (primary) primary.click(); // запись проверяет данные; при успехе окно закрывает сама форма, при ошибке — остаётся открытым
  };
  return (
    <div class="modal-back" onMouseDown={(e) => { me.current.downOnBack = e.target === e.currentTarget; }} onClick={(e) => { if (e.target === e.currentTarget && me.current.downOnBack) tryClose(); }}>
      <div class={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div class="modal-head"><h2>{title}</h2><button class="icon-btn" onClick={tryClose} aria-label="Закрыть">✕</button></div>
        <div class="modal-body" ref={body} onPointerDownCapture={take} onKeyDownCapture={take} onFocusCapture={take}>{children}</div>
      </div>
      {ask && <div class="modal-back modal-ask" onClick={(e) => e.target === e.currentTarget && setAsk(false)}>
        <div class="modal ask-box" role="alertdialog" aria-modal="true" aria-label="Сохранить изменения перед выходом?">
          <div class="modal-head"><h2>Сохранить изменения перед выходом?</h2><button class="icon-btn" onClick={() => setAsk(false)} aria-label="Вернуться к вводу">✕</button></div>
          <div class="modal-body"><div class="row wrap modal-actions"><Btn onClick={saveAndLeave}>Сохранить</Btn><Btn kind="secondary" onClick={leave}>Выйти</Btn></div></div>
        </div>
      </div>}
    </div>
  );
}

let toastSet = null;
export function Toasts() {
  const [items, set] = useState([]);
  toastSet = set;
  return <div class="toasts">{items.map((t) => <div class={`toast toast-${t.tone}`} key={t.id}>{t.text}</div>)}</div>;
}
export function toast(text, tone = 'ok') {
  const id = Math.random();
  toastSet?.((x) => [...x, { id, text, tone }]);
  setTimeout(() => toastSet?.((x) => x.filter((t) => t.id !== id)), 3500);
}

// Мини-Markdown: заголовки, списки, жирный, курсив, ссылки, таблицы (| a | b |), картинки ![](media:ID). Весь текст экранируется.
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>').replace(/\[(.+?)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
/** Якорь заголовка — общий модуль поиска (одинаковые якоря в лекции и в результатах поиска) */
import { slug } from './lib/docsearch.js';
export { slug };
/** Оглавление из заголовков Markdown (## и ###) — ссылки на якоря в тексте */
export function headingsOf(md = '') {
  const used = new Map(), out = [];
  for (const line of String(md).split(/\r?\n/)) { const m = /^(#{1,4})\s+(.*)/.exec(line); if (m) { const id = slug(m[2], used); if (m[1].length >= 2 && m[1].length <= 3) out.push({ level: m[1].length, id: `h-${id}`, title: m[2].replace(/[*_`]/g, '') }); } }
  return out;
}
export function Toc({ md, title = 'Содержание' }) {
  const hs = headingsOf(md);
  if (hs.length < 3) return null;
  const go = (e, id) => { e.preventDefault(); const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <details class="toc card" open={hs.length < 25}>
      <summary>{title} <span class="muted small">({hs.length})</span></summary>
      <ol>{hs.map((h) => <li key={h.id} class={`toc-l${h.level}`}><a href={`#${h.id}`} onClick={(e) => go(e, h.id)}>{h.title}</a></li>)}</ol>
    </details>
  );
}
export function mdToHtml(md = '', used = new Map()) {
  const out = []; let list = null; let table = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const closeTable = () => { if (table) { out.push('</tbody></table></div>'); table = null; } };
  for (const line of String(md).split(/\r?\n/)) {
    let m;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      close();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      if (!table) { table = true; out.push('<div class="md-table"><table><tbody>'); }
      out.push('<tr>' + cells(line).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>');
      continue;
    }
    closeTable();
    if ((m = /^>\s?(.*)/.exec(line))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); }
    else if ((m = /^(#{1,4})\s+(.*)/.exec(line))) { close(); const l = Math.min(m[1].length + 1, 5); out.push(`<h${l} id="h-${slug(m[2], used)}">${inline(m[2])}</h${l}>`); }
    else if ((m = /^\s*[-*•]\s+(.*)/.exec(line))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(line))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) close();
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close(); closeTable();
  return out.join('');
}
const IMG_LINE = /^\s*!\[([^\]]*)\]\(media:(\d+)\)\s*$/;
/** Markdown; строки вида ![подпись](media:123) показываются как картинки из медиатеки (по подписанной ссылке). */
export function Markdown({ text }) {
  const parts = []; let buf = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = IMG_LINE.exec(line);
    if (m) { if (buf.length) parts.push(buf.join('\n')); buf = []; parts.push({ id: Number(m[2]), alt: m[1] }); }
    else buf.push(line);
  }
  if (buf.length) parts.push(buf.join('\n'));
  const used = new Map(); // общий счётчик якорей на весь текст — совпадает с оглавлением
  return <div class="md">{parts.map((p, i) => (typeof p === 'string' ? <div key={i} dangerouslySetInnerHTML={{ __html: mdToHtml(p, used) }} /> : <figure key={i} class="md-img"><MediaImg id={p.id} alt={p.alt} />{p.alt && <figcaption>{p.alt}</figcaption>}</figure>))}</div>;
}

export function useMediaUrl(id) {
  const [url, set] = useState(null);
  useEffect(() => { let on = true; if (id) mediaUrl(id).then((u) => on && set(u)).catch(() => {}); else set(null); return () => (on = false); }, [id]);
  return url;
}
export function MediaImg({ id, alt = '', ...p }) {
  const url = useMediaUrl(id);
  return url ? <img src={url} alt={alt} loading="lazy" decoding="async" {...p} /> : <div class="img-ph" />;
}

/** Видео: файл с Яндекс Диска через воркер (редирект на прямую ссылку, перемотка) или внешняя ссылка (YouTube / VK / Rutube — встраиваются, прочие — кнопкой) */
export function VideoPlayer({ video }) {
  const url = useMediaUrl(video.media_id);
  const [failed, setFailed] = useState(false);
  const ext = video.external_url || '';
  const diskLink = /disk\.yandex\./.test(ext) ? <a class="small" href={ext} target="_blank" rel="noopener">Открыть на Яндекс Диске ↗</a> : null;
  if (video.media_id && !failed) return url ? <div><video class="video" src={url} controls preload="none" playsInline onError={() => setFailed(true)} />{diskLink}</div> : <div class="img-ph video" />;
  let embed = null, m;
  if ((m = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/.exec(ext))) embed = `https://www.youtube.com/embed/${m[1]}`;
  else if ((m = /rutube\.ru\/video\/(\w+)/.exec(ext))) embed = `https://rutube.ru/play/embed/${m[1]}`;
  else if ((m = /vk\.com\/video(-?\d+)_(\d+)/.exec(ext))) embed = `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}`;
  if (embed) return <iframe class="video" src={embed} allow="autoplay; encrypted-media; fullscreen" allowFullScreen />;
  if (!ext) return <div class="muted small">{failed ? 'Видео не загрузилось.' : 'Видео недоступно.'}</div>;
  return <div>{failed && <div class="muted small">Плеер не смог открыть видео.</div>}<a class="btn btn-secondary" href={ext} target="_blank" rel="noopener">{diskLink ? 'Открыть видео на Яндекс Диске ↗' : 'Открыть видео на исходной площадке ↗'}</a></div>;
}

/** Кнопка «Видео с Яндекс Диска»: публичная ссылка → запись медиатеки (воркер сам получает прямую ссылку для плеера) */
export function YadiskButton({ section, onDone }) {
  const add = async () => {
    const link = prompt('Публичная ссылка на видео на Яндекс Диске (https://disk.yandex.ru/i/… или …/d/…/файл.mp4):');
    if (!link) return;
    try { const m = await registerYadisk(link, { section }); onDone(m); toast('Видео подключено'); } catch (err) { toast(err.message, 'err'); }
  };
  return <Btn kind="secondary" type="button" onClick={add}>Ссылка с Диска</Btn>;
}

/** Выбор изображения: загрузить новое или взять из медиатеки */
// Для плиток (section='tiles'): сжатие до 1024 px и 600 КБ в браузере, сервер принимает не больше 1 МБ; файл хранится в медиатеке (KV), как остальные картинки сайта.
const TILE_LIMITS = { max: 1024, quality: 0.8, maxBytes: 600 * 1024 };
export function ImagePicker({ value, onChange, section = 'design', label = 'Изображение' }) {
  const [busy, setBusy] = useState(false);
  const [lib, setLib] = useState(null);
  const ref = useRef();
  const url = useMediaUrl(value);
  const pick = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    setBusy(true);
    try { const m = await uploadFile(f, { section, visibility: section === 'design' || section === 'tiles' ? 'public' : 'private', compress: section === 'tiles' ? TILE_LIMITS : undefined }); onChange(m.id); toast('Изображение загружено'); }
    catch (err) { toast(err.message, 'err'); } finally { setBusy(false); e.target.value = ''; }
  };
  return (
    <div class="imgpick">
      <div class="imgpick-prev">{url ? <img src={url} alt="" /> : <span>нет</span>}</div>
      <div class="imgpick-actions">
        <span class="field-label">{label}</span>
        <div class="row">
          <Btn kind="secondary" type="button" disabled={busy} onClick={() => ref.current.click()}>{busy ? 'Загрузка…' : 'Загрузить'}</Btn>
          <Btn kind="secondary" type="button" onClick={async () => setLib((await api('/api/media?kind=image&limit=100')).items)}>Из медиатеки</Btn>
          {value && <Btn kind="ghost" type="button" onClick={() => onChange(null)}>Убрать</Btn>}
        </div>
        <input ref={ref} type="file" accept="image/*" hidden onChange={pick} />
      </div>
      {lib && (
        <Modal title="Медиатека" onClose={() => setLib(null)} wide>
          <div class="media-grid">{lib.map((m) => <button class="media-cell" key={m.id} onClick={() => { onChange(m.id); setLib(null); }}><MediaImg id={m.id} /><span>{m.title || m.filename}</span></button>)}</div>
          {!lib.length && <Empty>Пока нет изображений</Empty>}
        </Modal>
      )}
    </div>
  );
}

/** Загрузка любого файла (PDF, видео) с прогрессом */
export function FileUpload({ section, accept, onDone, label = 'Загрузить файл' }) {
  const [p, setP] = useState(null);
  const ref = useRef();
  return (
    <span>
      <Btn kind="secondary" type="button" disabled={p !== null} onClick={() => ref.current.click()}>{p !== null ? `Загрузка ${Math.round(p * 100)}%` : label}</Btn>
      <input ref={ref} type="file" accept={accept} hidden onChange={async (e) => {
        const f = e.target.files[0]; if (!f) return;
        setP(0);
        try { const m = await uploadFile(f, { section, onProgress: setP }); onDone(m); toast('Файл загружен'); } catch (err) { toast(err.message, 'err'); } finally { setP(null); e.target.value = ''; }
      }} />
    </span>
  );
}

export const DIFF = { easy: 'Лёгкий', medium: 'Средний', hard: 'Сложный' };
export const ROLE_FB = { volunteer: 'Волонтёр', teamlead: 'Тимлидер', supervisor: 'Супервайзер', manager: 'Руководитель', admin: 'Администратор' };

/** Источник эталона (владелец / ИИ) */
export function RefSource({ body }) {
  if (!body?.reference_source) return null;
  const cls = body.reference_source === 'ai' ? 'badge badge-orange' : 'badge badge-blue';
  return <><span class={cls}>{body.reference_source_label || body.reference_source}</span>{body.reference_note && <div class="muted small">{body.reference_note}</div>}</>;
}
