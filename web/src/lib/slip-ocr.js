// Распознавание расчётного листка: чистые функции, общие для сайта и сервера (тесты).
// Фото на сервере не хранится; распознанные значения человек проверяет и правит до сверки.
export const MAX_UPLOAD = 15 * 1024 * 1024; // исходный файл
export const MAX_SENT = 1_400_000; // после сжатия, символов base64 (≈1 МБ)
export const QK = (code) => 'q_' + String(code).replace(/[^0-9a-z]/gi, '_');

// Коды листка → строки расчёта сайта. Для 161 и 162 сайт считает одну строку «161/162».
const ALIAS = { '161': '161/162', '162': '161/162', '161/162': '161/162', '161.162': '161/162', '85': '85.285', '285': '85.285', '85-285': '85.285' };
const SITE_CODES = ['7', '25', '26', '90', '161/162', '57', '49', '11', '44'];
const MANUAL = { '113': 'Больничный за счёт работодателя (первые 3 дня)', '85.285': 'Оплата донорских дней' };
export const FIELD_LABELS = { '7': 'Оплата по окладу', '25': 'Класс квалификации', '26': 'Ночные', '90': 'Вечерние', '161/162': 'Разрывные', '57': 'Вредность', '49': 'Выслуга', '11': 'Премия', '44': 'Районный коэффициент', '113': MANUAL['113'], '85.285': MANUAL['85.285'], ndfl: 'НДФЛ', accrued: 'Начислено', paid: 'Выплачено' };

export const num = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[\s\u00a0\u202f]/g, '').replace(/(₽|руб\.?|р\.?)$/i, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s); return Number.isFinite(n) ? n : null;
};
export function normCode(c) {
  const s = String(c ?? '').trim().replace(/\s/g, '').replace(',', '.').replace(/\.$/, '');
  return ALIAS[s] || s;
}
/** Достаём JSON из ответа модели (может быть в ```-блоке и с лишним текстом) */
export function extractJson(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}
/** Запасной разбор текста «код название сумма» */
export function rowsFromText(text) {
  const rows = [];
  for (const ln of String(text || '').split(/\n/)) {
    const m = /^\s*(\d{1,3}(?:[./]\d{1,3})?)\s+(.*?)\s+(-?\d[\d\s\u00a0]*[.,]\d{2})\s*$/.exec(ln);
    if (m) rows.push({ code: m[1], title: m[2], amount: num(m[3]) });
  }
  return rows;
}
/** Очистка ответа: только известные поля, числа, не более 60 строк */
export function cleanOcr(obj) {
  const o = obj && typeof obj === 'object' ? obj : {};
  const rows = (Array.isArray(o.rows) ? o.rows : []).slice(0, 60).map((r) => ({ code: normCode(r?.code), title: String(r?.title || '').slice(0, 80), hours: num(r?.hours), amount: num(r?.amount) })).filter((r) => r.code && r.amount != null);
  return { rows, accrued: num(o.accrued), ndfl: num(o.ndfl), paid: num(o.paid), month: /^\d{4}-\d{2}$/.test(o.month || '') ? o.month : null };
}
const r2 = (x) => Math.round(x * 100) / 100;
/** Раскладка распознанного по полям сверки; повтор кода суммируется только для 161/162, иначе — в «не распознано» */
export function mapSlip(ocr) {
  const c = cleanOcr(ocr);
  const fields = {}, extra = [], unmatched = [];
  for (const r of c.rows) {
    const code = r.code;
    if (SITE_CODES.includes(code)) {
      const k = QK(code);
      if (k in fields) { if (code === '161/162') fields[k] = r2(fields[k] + r.amount); else unmatched.push({ ...r, why: 'повтор кода' }); } else fields[k] = r.amount;
    } else if (MANUAL[code]) {
      const ex = extra.find((x) => x.code === code);
      if (ex) ex.amount = r2(ex.amount + r.amount); else extra.push({ code, title: MANUAL[code], amount: r.amount, district: false, union: false });
    } else unmatched.push({ ...r, why: 'код не используется в расчёте сайта' });
  }
  if (c.ndfl != null) fields.ndfl = c.ndfl;
  if (c.accrued != null) fields.q_accrued = c.accrued;
  if (c.paid != null) fields.q_paid = c.paid;
  return { fields, extra, unmatched, month: c.month, count: c.rows.length };
}
/** Слияние нескольких фото (страниц): первое найденное значение остаётся */
export function mergeMapped(list) {
  const out = { fields: {}, extra: [], unmatched: [], month: null, count: 0 };
  for (const m of list) {
    out.month ||= m.month; out.count += m.count;
    for (const [k, v] of Object.entries(m.fields)) { if (k in out.fields) { if (out.fields[k] !== v) out.unmatched.push({ code: k.replace(/^q_/, ''), title: 'то же поле на другом фото', amount: v, why: 'повтор на другом фото' }); } else out.fields[k] = v; }
    for (const e of m.extra) if (!out.extra.some((x) => x.code === e.code)) out.extra.push(e);
    out.unmatched.push(...m.unmatched);
  }
  return out;
}
export const OCR_PROMPT = 'Это фото расчётного листка по зарплате (русский язык). Перепиши таблицу начислений. Верни ТОЛЬКО JSON без пояснений вида {"month":"ГГГГ-ММ","rows":[{"code":"7","title":"название","hours":171.7,"amount":59022.85}],"accrued":163210.98,"ndfl":21216,"paid":141992.98}. code — код вида начисления из первой колонки (например 7, 25, 26, 90, 161, 162, 57, 49, 11, 44, 113, 85.285). amount — сумма начисления в рублях числом, без пробелов, с точкой. hours — часы, если есть. accrued — «Начислено» всего, ndfl — удержанный НДФЛ, paid — «Выплачено» всего. Если значения не видно — null. Ничего не придумывай.';
