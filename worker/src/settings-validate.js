// Проверка значений настроек перед сохранением из админки (рискованные ключи — строго; прочие — тип и размер).
import { payParamsError } from '../../web/src/lib/payroll.js';

const MAX_JSON = 200_000;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const okUrl = (u) => !u || /^https:\/\/[^\s<>"']{4,500}$/.test(u) || /^\/[\w\-./:?=&%#]{0,200}$/.test(u);
const str = (v, max) => v == null || (typeof v === 'string' && v.length <= max);

/** Секреты (ключи, токены, пароли) через настройки не хранятся: значения с такими именами полей отклоняются */
const SECRET_KEY = /(^|_)(secret|token|password|passwd|api_?key|apikey|private_?key)(_|$)/i;
function hasSecretField(v, depth = 0) {
  if (depth > 8 || !v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some((x) => hasSecretField(x, depth + 1));
  return Object.entries(v).some(([k, x]) => SECRET_KEY.test(k) || hasSecretField(x, depth + 1));
}

const CHECKS = {
  footer: (v) => {
    if (!isObj(v)) return 'Футер: ожидается объект';
    if (!str(v.text, 400)) return 'Текст футера: не больше 400 знаков';
    if (v.links != null && (!Array.isArray(v.links) || v.links.length > 6)) return 'Ссылок в футере не больше 6';
    for (const l of v.links || []) { if (!str(l.label, 40) || !l.label) return 'У каждой ссылки футера нужна подпись (до 40 знаков)'; if (!okUrl(l.url) || !l.url) return 'Ссылка футера: адрес https://… или /путь'; }
    return null;
  },
  pay_params: (v) => payParamsError(v),
  metro_about: (v) => {
    if (!isObj(v)) return 'Ожидается объект';
    if (!str(v.title, 200) || !str(v.lead, 1000)) return 'Заголовок до 200, вводный текст до 1000 знаков';
    if (v.length_km != null && v.length_km !== '' && !(Number(v.length_km) > 0 && Number(v.length_km) < 1000)) return 'Длина линии — число километров';
    if (v.stock != null && (!Array.isArray(v.stock) || v.stock.length > 12)) return 'Серий подвижного состава не больше 12';
    for (const s of v.stock || []) if (![s.series, s.head, s.middle, s.caption].every((x) => str(x, 200))) return 'Поля серии: до 200 знаков';
    return null;
  },
  metro_safety: (v) => {
    if (!isObj(v) || !Array.isArray(v.items) || v.items.length > 300) return 'Нужен список материалов (до 300)';
    for (const x of v.items) {
      if (!['labor', 'electric', 'firstaid'].includes(x.cat)) return 'Категория: labor, electric или firstaid';
      if (!x.title || !str(x.title, 200) || !str(x.edition, 80) || !str(x.date, 40)) return 'У материала нужно название (до 200 знаков)';
      if (!okUrl(x.url)) return 'Ссылка материала: https://…';
      if (x.roles != null && (!Array.isArray(x.roles) || x.roles.some((r) => typeof r !== 'string'))) return 'Роли материала: список кодов';
    }
    return null;
  },
  review: (v) => {
    if (!isObj(v)) return 'Ожидается объект';
    if (v.period != null && !['day', 'week', 'month'].includes(v.period)) return 'Период: day, week или month';
    if (v.questions != null && !(Number.isInteger(v.questions) && v.questions >= 1 && v.questions <= 50)) return 'Число вопросов: от 1 до 50';
    if (v.role_codes != null && (!Array.isArray(v.role_codes) || v.role_codes.some((r) => typeof r !== 'string'))) return 'Роли: список кодов';
    return null;
  },
  ai_limits: (v) => {
    if (!isObj(v)) return 'Ожидается объект';
    for (const k of ['hint_daily', 'ocr_daily']) if (k in v && !(Number.isInteger(v[k]) && v[k] >= 0 && v[k] <= 1000)) return 'Лимит в сутки: целое число от 0 до 1000';
    return null;
  },
  forecast: (v) => (isObj(v) ? null : 'Ожидается объект'),
  fb_tabs: (v) => (isObj(v) ? null : 'Ожидается объект'),
  search: (v) => (isObj(v) ? null : 'Ожидается объект'),
  nav: (v) => (isObj(v) ? null : 'Ожидается объект'),
  shift_types: (v) => (isObj(v) || Array.isArray(v) ? null : 'Ожидается объект или список'),
};
export function validateSetting(key, value) {
  let size; try { size = JSON.stringify(value).length; } catch { return 'Значение не сохранить'; }
  if (size > MAX_JSON) return 'Слишком большое значение (больше 200 КБ)';
  if (value === null || typeof value !== 'object') return 'Ожидается объект или список';
  if (hasSecretField(value)) return 'Секреты (ключи, токены, пароли) здесь хранить нельзя';
  return CHECKS[key] ? CHECKS[key](value) : null;
}
export const OWNER_ONLY_SETTINGS = ['pay_params', 'work_calendar'];
