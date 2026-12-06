// Метро: справочник смен, личный календарь машиниста, расчёт зарплаты и сверка с листком, разъяснения смен,
// пары разделённого дня (тестовые данные «Пример»), изменения инструкций.
// Записи — только при изменении (guarded UPDATE / UPSERT … WHERE IS NOT). Расчёт выполняется общим модулем (сайт и тесты).
import { Hono } from 'hono';
import { requireAuth, requirePerm, can } from './auth.js';
import { cached, bumpVersion } from './cache.js';
import { J, nowIso } from './util.js';
import { saveSetting } from './admin.js';
import { mediaHref } from './media.js';
import { documentsBase, docAccessibleFor } from './content.js';
import { DEFAULT_PAY, eveningRule } from '../../web/src/lib/pay-core.js';
import { WORKCAL_DEFAULT } from '../../web/src/lib/workcal.js';
import { parseTabel } from '../../web/src/lib/shifts-core.js';
import { workCalendar } from './normcal.js';
import { MAX_SENT, OCR_PROMPT, extractJson, cleanOcr, rowsFromText } from '../../web/src/lib/slip-ocr.js';
import { periodKey, trainingReminders, todayYekat } from '../../web/src/lib/training.js';

const tplOut = (t) => ({ ...t, split_work: t.split_work == null ? (t.category === 'split' ? 1 : 0) : t.split_work, split_work_set: t.split_work != null, days: J(t.days, ['any']), segments: J(t.segments, []), breaks: J(t.breaks, []), extra: J(t.extra, []) });
const setting = (c, key, def) => cached(c, 'set:' + key, async () => J((await c.env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first())?.value, def));
export const templatesAll = (c) => cached(c, 'shift:tpl', async () => (await c.env.DB.prepare('SELECT * FROM shift_templates ORDER BY code, valid_from, id').all()).results.map(tplOut));
const ymOk = (m) => /^\d{4}-\d{2}$/.test(m || '');
const dateOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
// Чьи данные: свои — машинисту (направление «Метрополитен»); чужие — только главному администратору (ТЗ 06.12, стр. 6:
// инструктор, старший, нарядчик и дополнительный администратор видят только свои данные). Футбольным ролям — нет.
function targetUser(c) {
  const u = c.get('user'), q = Number(c.req.query('user_id') || 0);
  if (q && q !== u.id) return u.is_owner ? q : null;
  return u.sections.has('metro') ? u.id : null;
}
const deny = (c) => c.json({ error: 'Личный график и расчёт доступны машинисту и явно уполномоченным ролям' }, 403);

export const metroWork = new Hono();
metroWork.use('*', requireAuth());
metroWork.get('/shifts/templates', async (c) => {
  if (!targetUser(c)) return deny(c);
  const all = await templatesAll(c);
  return c.json({ items: all.filter((t) => t.status !== 'draft' && (!t.is_sample || c.req.query('samples'))) });
});
// ручные отметки праздника (главный администратор) за год ± 1: {date: {on, name, reason, by, at}}
// в кэше по версии контента: отметки меняются редко, при изменении версия поднимается (bumpVersion)
const holidayOverrides = (c, y) => cached(c, `holov:v1:${y}`, () => holidayOverridesDb(c, y), { ttl: 3600 });
async function holidayOverridesDb(c, y) {
  const r = await c.env.DB.prepare('SELECT date, is_holiday, name, reason, author_name, created_at FROM holiday_overrides WHERE date BETWEEN ? AND ?').bind(`${y - 1}-01-01`, `${y + 1}-12-31`).all();
  return Object.fromEntries(r.results.map((x) => [x.date, { on: !!x.is_holiday, name: x.name || '', reason: x.reason || '', by: x.author_name || '', at: x.created_at }]));
}
const ownerOnlyMw = async (c, next) => { if (!c.get('user')?.is_owner) return c.json({ error: 'Праздничные даты меняет только главный администратор' }, 403); await next(); };
metroWork.get('/holidays/overrides', async (c) => {
  const r = await c.env.DB.prepare('SELECT * FROM holiday_override_log ORDER BY id DESC LIMIT 200').all();
  const cur = await c.env.DB.prepare('SELECT * FROM holiday_overrides ORDER BY date').all();
  return c.json({ items: cur.results, log: c.get('user')?.is_owner ? r.results : [] });
});
metroWork.put('/holidays/override', ownerOnlyMw, async (c) => {
  const b = await c.req.json(), u = c.get('user');
  if (!dateOk(b.date)) return c.json({ error: 'Дата' }, 400);
  const on = b.is_holiday === false || b.is_holiday === 0 ? 0 : 1;
  const name = String(b.name || '').trim().slice(0, 120), reason = String(b.reason || '').trim().slice(0, 300);
  if (on && !name) return c.json({ error: 'Укажите название праздника' }, 400);
  if (!reason) return c.json({ error: 'Укажите основание' }, 400);
  const at = nowIso(), who = u.full_name || u.login || String(u.id);
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO holiday_overrides (date, is_holiday, name, reason, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(date) DO UPDATE SET is_holiday=excluded.is_holiday, name=excluded.name, reason=excluded.reason, author_id=excluded.author_id, author_name=excluded.author_name, created_at=excluded.created_at').bind(b.date, on, name, reason, u.id, who, at),
    c.env.DB.prepare('INSERT INTO holiday_override_log (date, action, is_holiday, name, reason, author_id, author_name, at) VALUES (?,?,?,?,?,?,?,?)').bind(b.date, on ? 'set' : 'unset', on, name, reason, u.id, who, at),
  ]);
  await bumpVersion(c.env);
  return c.json({ ok: true });
});
metroWork.delete('/holidays/override/:date', ownerOnlyMw, async (c) => {
  const d = c.req.param('date'), u = c.get('user'); if (!dateOk(d)) return c.json({ error: 'Дата' }, 400);
  const reason = String(c.req.query('reason') || '').slice(0, 300);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM holiday_overrides WHERE date=?').bind(d),
    c.env.DB.prepare('INSERT INTO holiday_override_log (date, action, reason, author_id, author_name, at) VALUES (?,?,?,?,?,?)').bind(d, 'remove', reason, u.id, u.full_name || u.login || String(u.id), nowIso()),
  ]);
  await bumpVersion(c.env);
  return c.json({ ok: true });
});
// Отсутствия и выходные диапазоном (последняя дата включительно): совпадающие даты пропускаются, смены заменяются только на выбранных датах
const ABSENCE = { dayoff: 'Выходной', vacation: 'Ежегодный отпуск', study: 'Учебный отпуск / сессия', unpaid: 'Отпуск без сохранения зарплаты', sick: 'Больничный', other: 'Другое отсутствие' };
metroWork.put('/shifts/range', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const b = await c.req.json();
  if (!dateOk(b.from) || !dateOk(b.to || b.from)) return c.json({ error: 'Даты' }, 400);
  const to = b.to || b.from; if (to < b.from) return c.json({ error: 'Последняя дата раньше первой' }, 400);
  const n = Math.round((Date.parse(to) - Date.parse(b.from)) / 864e5) + 1; if (n > 93) return c.json({ error: 'Не больше 93 дней за раз' }, 400);
  const type = ABSENCE[b.type] ? b.type : null; if (!type) return c.json({ error: 'Вид отсутствия' }, 400);
  const title = type === 'other' ? String(b.title || '').trim().slice(0, 80) : ''; if (type === 'other' && !title) return c.json({ error: 'Укажите название отсутствия' }, 400);
  const replace = new Set(Array.isArray(b.replace) ? b.replace.filter(dateOk) : []);
  const ex = await c.env.DB.prepare('SELECT date, kind, data FROM shift_entries WHERE user_id=? AND date BETWEEN ? AND ?').bind(uid, b.from, to).all();
  const have = new Map(ex.results.map((r) => [r.date, { ...r, data: J(r.data, {}) }]));
  const data = type === 'dayoff' ? {} : { absence: type, title: title || ABSENCE[type] };
  const d = JSON.stringify(data), at = nowIso(), st = [], res = { saved: [], same: [], kept: [] };
  for (let i = 0; i < n; i++) {
    const date = new Date(Date.parse(b.from + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10);
    const cur = have.get(date);
    if (cur && cur.kind === 'dayoff' && (cur.data.absence || null) === (data.absence || null) && (cur.data.title || '') === (data.title || '')) { res.same.push(date); continue; }
    if (cur && cur.kind === 'shift' && !replace.has(date)) { res.kept.push(date); continue; }
    if (cur && cur.kind === 'dayoff' && !replace.has(date) && b.keep_other_absence) { res.kept.push(date); continue; }
    st.push(c.env.DB.prepare(`INSERT INTO shift_entries (user_id, date, kind, template_id, data, updated_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id, date) DO UPDATE SET kind=excluded.kind, template_id=NULL, data=excluded.data, updated_at=excluded.updated_at`).bind(uid, date, 'dayoff', null, d, at));
    res.saved.push(date);
  }
  if (st.length) await c.env.DB.batch(st);
  return c.json({ ok: true, ...res });
});
// Подсказка по расхождению расчётного листка: детерминированная разница считается на клиенте, ИИ — только пояснение.
// ИИ вызывается лишь при расхождении, результат кэшируется по содержимому (без имён и личных данных), в журнал ничего не пишется.
// Распознавание фото расчётного листка (Workers AI, vision). Фото не сохраняется ни в D1, ни в KV, ни в кэше: оно живёт только
// в памяти запроса. Лимит — число распознаваний в сутки на пользователя (счётчик ai_hint_usage с пометкой «ocr:»).
const OCR_DAILY_LIMIT = 12; // по умолчанию; владелец меняет в «Тексты и справочники → ИИ-подсказки» (настройка ai_limits)
/** Лимит из настройки ai_limits (0–1000) или значение по умолчанию */
const aiLimit = async (c, k, def) => { const v = Number((await setting(c, 'ai_limits', {}))?.[k]); return Number.isInteger(v) && v >= 0 && v <= 1000 ? v : def; };
const OCR_MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/google/gemma-3-12b-it', '@cf/mistralai/mistral-small-3.1-24b-instruct'];
metroWork.post('/pay/ocr', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  if (!c.env.AI) return c.json({ error: 'Распознавание сейчас недоступно', code: 'no_ai' }, 503);
  if (Number(c.req.header('content-length') || 0) > MAX_SENT + 2000) return c.json({ error: 'Фото слишком большое — сожмите его', code: 'too_big' }, 413);
  const b = await c.req.json().catch(() => ({}));
  const img = String(b.image || '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > MAX_SENT) return c.json({ error: 'Нужен файл JPEG, PNG или WebP до 1 МБ после сжатия', code: 'bad_image' }, 400);
  const day = 'ocr:' + new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const used = await c.env.DB.prepare('INSERT INTO ai_hint_usage (user_id, day, n) VALUES (?,?,1) ON CONFLICT(user_id, day) DO UPDATE SET n=n+1 RETURNING n').bind(c.get('user').id, day).first();
  const ocrMax = await aiLimit(c, 'ocr_daily', OCR_DAILY_LIMIT);
  if (used && used.n > ocrMax) return c.json({ error: `Лимит распознаваний на сегодня исчерпан (${ocrMax}). Введите значения вручную.`, code: 'limit' }, 429);
  const models = c.req.query('model') && c.get('user').is_owner ? [c.req.query('model')] : OCR_MODELS;
  const errs = [];
  for (const model of models) {
    try {
      const r = await c.env.AI.run(model, { messages: [{ role: 'user', content: [{ type: 'text', text: OCR_PROMPT }, { type: 'image_url', image_url: { url: img } }] }], max_tokens: 1800, temperature: 0 });
      const text = String(r?.response ?? r?.result?.response ?? r?.choices?.[0]?.message?.content ?? '').trim();
      let cl = cleanOcr(extractJson(text));
      if (!cl.rows.length) cl = { ...cl, rows: rowsFromText(text).slice(0, 60) };
      if (!cl.rows.length && cl.accrued == null) { errs.push(model.split('/').pop() + ':empty'); continue; }
      return c.json({ ...cl, engine: model.split('/').pop() });
    } catch (e) { errs.push(model.split('/').pop() + ':' + String(e?.message || e).slice(0, 80)); }
  }
  return c.json({ error: 'Не удалось распознать фото. Сделайте снимок ровнее и светлее или введите значения вручную.', code: 'fail', tried: errs }, 502);
});
const HINT_DAILY_LIMIT = 30; // по умолчанию (настройка ai_limits.hint_daily)
metroWork.post('/pay/hint', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const diffs = (Array.isArray(b.diffs) ? b.diffs : []).slice(0, 12).map((x) => ({ code: String(x.code || '').slice(0, 12).replace(/[^0-9a-zA-Z./_]/g, ''), site: Number(x.site), slip: Number(x.slip), hours: x.hours == null ? null : Number(x.hours) }))
    .filter((x) => x.code && Number.isFinite(x.site) && Number.isFinite(x.slip) && Math.abs(x.site - x.slip) >= 0.01);
  if (!diffs.length) return c.json({ text: null, ai: false });
  const flags = { overtime_auto: !!b.flags?.overtime_auto, ytd: !!b.flags?.ytd, senior: !!b.flags?.senior, hours_manual: !!b.flags?.hours_manual, bonus_ot: !!b.flags?.bonus_ot };
  const payload = JSON.stringify({ diffs, flags });
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)))].slice(0, 10).map((x) => x.toString(16).padStart(2, '0')).join('');
  const key = `payhint:v1:${hash}`;
  if (!c.env.AI) return c.json({ text: null, ai: false });
  const day = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  let fromCache = true;
  let text = null;
  try { text = await cached(c, key, async () => {
    fromCache = false;
    const u = c.get('user').id;
    const used = await c.env.DB.prepare('INSERT INTO ai_hint_usage (user_id, day, n) VALUES (?,?,1) ON CONFLICT(user_id, day) DO UPDATE SET n=n+1 RETURNING n').bind(u, day).first();
    if (used && used.n > await aiLimit(c, 'hint_daily', HINT_DAILY_LIMIT)) throw new Error('limit');
    {
      const r = await c.env.AI.run(c.env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [
        { role: 'system', content: 'Ты помощник по проверке расчётного листка машиниста метро. Правила: оклад по часовой ставке С = тариф×3/норма квартала; вид 7 = С×часы; ночные 35%×1,12; вечерние 20%×1,12; праздничные ×1,12; класс и выслуга × 1,12; вредность 12% без 1,12; премия 40% (база: вид 7, ночные, вечерние, разрывные, класс, вредность); районный коэффициент 15% от начислений; НДФЛ 13% нарастающим итогом с округлением до рубля; профвзнос 1%. Тебе дают расхождения «сайт» и «листок» по кодам. Назови 1–3 наиболее вероятные причины простыми словами, начни с самой вероятной. Не выдумывай чисел. До 90 слов, по-русски, без вступлений.' },
        { role: 'user', content: payload }], max_tokens: 280 });
      const t = String(r.response ?? r.result?.response ?? '').trim().slice(0, 900);
      if (!t) throw new Error('empty'); // пустой ответ и сбои в кэш не попадают
      return t;
    }
  }, { ttl: 7 * 86400 }); } catch { text = null; }
  return c.json({ text, ai: !!text, cached: fromCache });
});
metroWork.get('/shifts/month', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const m = c.req.query('m'); if (!ymOk(m)) return c.json({ error: 'Месяц в формате ГГГГ-ММ' }, 400);
  const [y, mo] = m.split('-').map(Number);
  const prev = new Date(Date.UTC(y, mo - 1, 0)).toISOString().slice(0, 10); // последний день прошлого месяца (переходящая смена)
  const last = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10); // + первый день следующего месяца (разрывная пара «ночь 31-го + утро 1-го»)
  const [rows, cal0, pay, ovr] = await Promise.all([
    c.env.DB.prepare('SELECT date, kind, template_id, data, updated_at FROM shift_entries WHERE user_id=? AND date BETWEEN ? AND ? ORDER BY date').bind(uid, prev, last).all(),
    setting(c, 'work_calendar', WORKCAL_DEFAULT), setting(c, 'pay', DEFAULT_PAY), holidayOverrides(c, y),
  ]);
  const cal = { ...cal0, overrides: ovr };
  return c.json({ month: m, user_id: uid, entries: rows.results.map((r) => ({ ...r, data: J(r.data, {}) })), calendar: cal, night: pay.night || DEFAULT_PAY.night, evening: eveningRule(pay), code_map: pay.code_map || [] });
});
metroWork.put('/shifts/entry', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const b = await c.req.json();
  if (!dateOk(b.date)) return c.json({ error: 'Дата' }, 400);
  if (b.kind === 'clear') {
    const next = new Date(Date.parse(b.date + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
    const st = [c.env.DB.prepare('DELETE FROM shift_entries WHERE user_id=? AND date=?').bind(uid, b.date)];
    if (b.morning_action === 'remove') st.push(c.env.DB.prepare("DELETE FROM shift_entries WHERE user_id=? AND date=? AND json_extract(data,'$.origin.type')='transition' AND json_extract(data,'$.origin.night_date')=?").bind(uid, next, b.date));
    await c.env.DB.batch(st); return c.json({ ok: true });
  }
  let data = {}, tid = null;
  if (b.kind === 'shift') {
    const t = (await templatesAll(c)).find((x) => x.id === Number(b.template_id));
    if (!t || t.is_sample) return c.json({ error: 'Смена не найдена в справочнике (демонстрационные примеры в календарь не вносятся)' }, 400);
    tid = t.id;
    // копия интервалов на момент ввода: последующие редакции справочника не меняют прошлые смены
    data = { code: t.code, name: t.name, category: t.category, version: t.version, basis: t.basis, segments: t.segments, breaks: t.breaks, extra: t.extra, norm_paid_min: t.norm_paid_min, tpl_segments: t.segments, tpl_breaks: t.breaks,
      tabel_hours: t.tabel_hours ?? null, split_work: t.split_work ? 1 : 0, tpl_id: t.id };
    // уточнение часов в табель на эту дату (исходное значение справочника сохраняется в tabel_hours)
    if (b.tabel_manual !== undefined && b.tabel_manual !== null && b.tabel_manual !== '') { const p = parseTabel(b.tabel_manual); if (!p.ok) return c.json({ error: p.error }, 400); data.tabel_manual = p.value; }
    if (b.origin && typeof b.origin === 'object') data.origin = { type: String(b.origin.type || '').slice(0, 20), night_date: dateOk(b.origin.night_date) ? b.origin.night_date : null };
    if (b.changed && typeof b.changed === 'object') { // фактически изменённое начало/окончание/перерыв — исходный шаблон сохраняется
      if (Array.isArray(b.changed.segments)) data.segments = b.changed.segments;
      if (Array.isArray(b.changed.breaks)) data.breaks = b.changed.breaks;
      data.changed = true; data.change_note = String(b.changed.note || '').slice(0, 300);
    }
  } else if (b.kind === 'dayoff') {
    if (b.absence && ABSENCE[b.absence] && b.absence !== 'dayoff') { data = { absence: b.absence, title: (b.absence === 'other' ? String(b.title || '').trim().slice(0, 80) : '') || ABSENCE[b.absence] }; }
  } else return c.json({ error: 'kind' }, 400);
  const kind = b.kind, d = JSON.stringify(data);
  const UPSERT = `INSERT INTO shift_entries (user_id, date, kind, template_id, data, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, date) DO UPDATE SET kind=excluded.kind, template_id=excluded.template_id, data=excluded.data, updated_at=excluded.updated_at
    WHERE shift_entries.kind IS NOT excluded.kind OR shift_entries.template_id IS NOT excluded.template_id OR shift_entries.data IS NOT excluded.data`;
  const stmts = [c.env.DB.prepare(UPSERT).bind(uid, b.date, kind, tid, d, nowIso())];
  // переход ночь → утро: утренняя смена следующего дня сохраняется в той же операции (повторная отправка не удваивает часы — одна запись на дату)
  const nextDate = new Date(Date.parse(b.date + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  if (b.kind === 'shift' && b.with_morning && b.with_morning.template_id) {
    const mt = (await templatesAll(c)).find((x) => x.id === Number(b.with_morning.template_id));
    if (!mt || mt.is_sample) return c.json({ error: 'Утренняя смена не найдена в справочнике' }, 400);
    const busy = await c.env.DB.prepare('SELECT kind, template_id, data FROM shift_entries WHERE user_id=? AND date=?').bind(uid, nextDate).first();
    if (busy && !b.with_morning.replace && !(busy.template_id === mt.id)) return c.json({ error: 'Следующий день уже занят. Оставьте назначенную смену или явно выберите замену.', busy_next: true }, 409);
    const md = { code: mt.code, name: mt.name, category: mt.category, version: mt.version, basis: mt.basis, segments: mt.segments, breaks: mt.breaks, extra: mt.extra, norm_paid_min: mt.norm_paid_min, tpl_segments: mt.segments, tpl_breaks: mt.breaks,
      tabel_hours: mt.tabel_hours ?? null, split_work: mt.split_work ? 1 : 0, tpl_id: mt.id, origin: { type: b.with_morning.manual ? 'transition_manual' : 'transition', night_date: b.date, night_code: data.code } };
    stmts.push(c.env.DB.prepare(UPSERT).bind(uid, nextDate, 'shift', mt.id, JSON.stringify(md), nowIso()));
  }
  // ночная изменена или снята: автодобавленное утро — оставить / обновить / снять (ручное утро не трогаем)
  if (b.morning_action === 'remove') stmts.push(c.env.DB.prepare("DELETE FROM shift_entries WHERE user_id=? AND date=? AND json_extract(data,'$.origin.type')='transition' AND json_extract(data,'$.origin.night_date')=?").bind(uid, nextDate, b.date));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});
// Опубликованные ведомости путей (для «баранок» в разъяснениях): только строки, без фото
metroWork.get('/sheets', async (c) => {
  if (!targetUser(c)) return deny(c);
  const items = await cached(c, 'shift:sheets', async () => (await c.env.DB.prepare("SELECT id, title, day_type, track, station, period_from, period_to, rows FROM shift_sheets WHERE status='published' AND doc_type='track_sheet'").all()).results.map((x) => ({ ...x, rows: J(x.rows, []) })));
  return c.json({ items });
});
// Таблица переходов «ночная → утренняя» (утверждённые записи)
export const transitionsAll = (c) => cached(c, 'shift:trans', async () => (await c.env.DB.prepare('SELECT * FROM shift_transitions ORDER BY night_code, id').all()).results.map((t) => ({ ...t, days: J(t.days, ['any']), next_days: J(t.next_days, ['any']) })));
metroWork.get('/shifts/transitions', async (c) => {
  if (!targetUser(c)) return deny(c);
  return c.json({ items: (await transitionsAll(c)).filter((t) => t.status === 'approved') });
});
// Нормы рабочего времени по производственному календарю года (сервер сам получает и кэширует проверенную версию)
metroWork.get('/calendar/:year', async (c) => {
  const y = Number(c.req.param('year'));
  if (!(y >= 2000 && y <= 2100)) return c.json({ error: 'Год' }, 400);
  return c.json(await workCalendar(c, y, { refresh: c.req.query('refresh') === '1' && can(c.get('user'), 'metro.edit') }));
});
// Зарплата: правила (без личных данных других людей), личные исходные данные и введённый листок
metroWork.get('/pay/month', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const m = c.req.query('m'); if (!ymOk(m)) return c.json({ error: 'Месяц' }, 400);
  const [rules, prof, slip] = await Promise.all([
    setting(c, 'pay', DEFAULT_PAY),
    c.env.DB.prepare('SELECT data FROM pay_profiles WHERE user_id=?').bind(uid).first(),
    c.env.DB.prepare('SELECT lines FROM payslips WHERE user_id=? AND month=?').bind(uid, m).first(),
  ]);
  return c.json({ rules: { ...DEFAULT_PAY, ...rules, evening: eveningRule(rules) }, profile: J(prof?.data, {}), slip: J(slip?.lines, {}) });
});
metroWork.put('/pay/profile', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const b = await c.req.json();
  const allowed = ['salary', 'rate_hour', 'norm_hours', 'rate_method', 'seniority_start', 'periods', 'class_pct', 'seniority_base', 'harm_pct', 'bonus_pct', 'evening_pct', 'split_pct', 'night_pct', 'note',
    'periods_years', 'tariff', 'tariff_history', 'young_specialist', 'seniority_history', 'cls', 'class_history', 'union_member', 'senior_history',
    'cls_date', 'service_initial_years', 'service_initial_months', 'service_initial_date'];
  const obj = Object.fromEntries(allowed.filter((k) => k in b).map((k) => [k, b[k]]));
  // старший машинист: назначения [{from, to?, basis?}] — проверка дат; журнал прежних значений хранится в профиле (история не теряется)
  if ('senior_history' in obj) {
    if (!Array.isArray(obj.senior_history)) return c.json({ error: 'senior_history' }, 400);
    obj.senior_history = obj.senior_history.filter((x) => x && (x.from || x.to)).slice(0, 50).map((x) => ({ from: dateOk(x.from) ? x.from : null, to: x.to && dateOk(x.to) ? x.to : null, basis: String(x.basis || '').slice(0, 200) }));
    if (obj.senior_history.some((x) => !x.from)) return c.json({ error: 'Старший машинист: укажите дату начала назначения' }, 400);
    if (obj.senior_history.some((x) => x.to && x.to < x.from)) return c.json({ error: 'Старший машинист: дата окончания раньше даты начала' }, 400);
  }
  const old = J((await c.env.DB.prepare('SELECT data FROM pay_profiles WHERE user_id=?').bind(uid).first())?.data, {});
  const log = Array.isArray(old.senior_log) ? old.senior_log : [];
  if (JSON.stringify(old.senior_history || []) !== JSON.stringify(obj.senior_history || old.senior_history || [])) log.push({ at: nowIso(), by: c.get('user').id, prev: old.senior_history || [] });
  if (!('senior_history' in obj) && old.senior_history) obj.senior_history = old.senior_history;
  if (log.length) obj.senior_log = log.slice(-50);
  const data = JSON.stringify(obj);
  await c.env.DB.prepare('INSERT INTO pay_profiles (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data WHERE pay_profiles.data IS NOT excluded.data').bind(uid, data).run();
  return c.json({ ok: true });
});
// ТЗ 06.12, стр. 6–7: личный кабинет — записи смен за год или за всё время, листки (выплаты), профиль. Только свои данные
// (или главный администратор в режиме просмотра ?user_id=).
metroWork.get('/cabinet', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const y = c.req.query('year') || 'all';
  if (y !== 'all' && !/^\d{4}$/.test(y)) return c.json({ error: 'Год' }, 400);
  const [from, to] = y === 'all' ? ['0000-00-00', '9999-12-31'] : [`${Number(y) - 1}-12-31`, `${Number(y) + 1}-01-01`];
  const [rows, slips, prof, range, cal0, pay, snaps] = await Promise.all([
    c.env.DB.prepare('SELECT date, kind, template_id, data FROM shift_entries WHERE user_id=? AND date BETWEEN ? AND ? ORDER BY date LIMIT 4000').bind(uid, from, to).all(),
    c.env.DB.prepare('SELECT month, lines FROM payslips WHERE user_id=? AND month BETWEEN ? AND ? ORDER BY month').bind(uid, from.slice(0, 7), to.slice(0, 7)).all(),
    c.env.DB.prepare('SELECT data FROM pay_profiles WHERE user_id=?').bind(uid).first(),
    c.env.DB.prepare('SELECT MIN(date) first, MAX(date) last, COUNT(*) n FROM shift_entries WHERE user_id=?').bind(uid).first(),
    setting(c, 'work_calendar', WORKCAL_DEFAULT), setting(c, 'pay', DEFAULT_PAY),
    c.env.DB.prepare("SELECT month, version, json_extract(data,'$.result.accrued') accrued FROM pay_snapshots s WHERE user_id=? AND status='closed' AND month BETWEEN ? AND ? AND version=(SELECT MAX(version) FROM pay_snapshots WHERE user_id=s.user_id AND month=s.month)").bind(uid, from.slice(0, 7), to.slice(0, 7)).all(),
  ]);
  c.header('Cache-Control', 'private, no-store');
  return c.json({ user_id: uid, year: y, range, entries: rows.results.map((r) => ({ ...r, data: J(r.data, {}) })), slips: slips.results.map((r) => ({ month: r.month, lines: J(r.lines, {}) })), closed: snaps.results, profile: J(prof?.data, {}), calendar: cal0, night: pay.night || DEFAULT_PAY.night, evening: eveningRule(pay) });
});
// ===== Снимки закрытых месяцев =====
// Текущее состояние месяца = последняя версия сотрудника за месяц. closed → показывается снимок и расчёт не пересчитывается;
// reopened (или снимков нет) → расчёт по актуальным данным и формулам. Закрывает и открывает сам сотрудник или главный администратор.
const SNAP_MAX = 60000;
const snapMeta = (r) => ({ version: r.version, status: r.status, formula_version: r.formula_version, closed_at: r.closed_at, reopened_at: r.reopened_at, reopen_note: r.reopen_note, accrued: r.accrued, remainder: r.remainder });
const SNAP_COLS = "id, version, status, formula_version, closed_at, reopened_at, reopen_note, json_extract(data,'$.result.accrued') accrued, json_extract(data,'$.result.remainder') remainder";

// Отметки обучения (личное, как смены). Перечень — training_items, правит владелец в админке.
metroWork.get('/training/reminders', async (c) => {
  const uid = targetUser(c);
  if (!uid) return c.json({ reminders: [] });
  const today = todayYekat();
  const [items, marks] = await Promise.all([
    c.env.DB.prepare('SELECT id, key, title, period, sort, hidden FROM training_items WHERE hidden=0 ORDER BY sort, id').all(),
    c.env.DB.prepare('SELECT item_id, period_key, date FROM training_marks WHERE user_id=?').bind(uid).all(),
  ]);
  return c.json({ reminders: trainingReminders(items.results, marks.results, today), today });
});
metroWork.get('/training', async (c) => {
  const uid = targetUser(c);
  if (!uid) return deny(c);
  const today = todayYekat();
  const [items, marks] = await Promise.all([
    c.env.DB.prepare('SELECT id, key, title, period, sort, hidden FROM training_items WHERE hidden=0 ORDER BY sort, id').all(),
    c.env.DB.prepare('SELECT item_id, period_key, date, updated_at FROM training_marks WHERE user_id=?').bind(uid).all(),
  ]);
  return c.json({ today, items: items.results, marks: marks.results, reminders: trainingReminders(items.results, marks.results, today) });
});
metroWork.put('/training', async (c) => {
  const uid = targetUser(c);
  if (!uid) return deny(c);
  const b = await c.req.json();
  const item = await c.env.DB.prepare('SELECT id, period, hidden FROM training_items WHERE id=?').bind(Number(b.item_id)).first();
  if (!item || item.hidden) return c.json({ error: 'Пункт не найден' }, 404);
  const day = dateOk(b.date) ? b.date : todayYekat();
  const pk = periodKey(item.period, day);
  if (!pk) return c.json({ error: 'Укажите дату' }, 400);
  if (b.done === false) {
    await c.env.DB.prepare('DELETE FROM training_marks WHERE user_id=? AND item_id=? AND period_key=?').bind(uid, item.id, pk).run();
    return c.json({ ok: true });
  }
  await c.env.DB.prepare(`INSERT INTO training_marks (user_id, item_id, period_key, date, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id, item_id, period_key) DO UPDATE SET date=excluded.date, updated_at=excluded.updated_at
    WHERE training_marks.date IS NOT excluded.date`).bind(uid, item.id, pk, day, nowIso()).run();
  return c.json({ ok: true, period_key: pk, date: day });
});

metroWork.get('/pay/snapshot', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const m = c.req.query('m'); if (!ymOk(m)) return c.json({ error: 'Месяц в формате ГГГГ-ММ' }, 400);
  const rows = (await c.env.DB.prepare(`SELECT ${SNAP_COLS} FROM pay_snapshots WHERE user_id=? AND month=? ORDER BY version DESC LIMIT 50`).bind(uid, m).all()).results;
  const last = rows[0];
  let snapshot = null;
  const ver = Number(c.req.query('version') || 0) || (last && last.status === 'closed' ? last.version : 0);
  if (ver) { const r = await c.env.DB.prepare('SELECT data FROM pay_snapshots WHERE user_id=? AND month=? AND version=?').bind(uid, m, ver).first(); if (r) snapshot = { version: ver, ...J(r.data, {}) }; }
  c.header('Cache-Control', 'private, no-store');
  return c.json({ closed: !!last && last.status === 'closed', current: last ? snapMeta(last) : null, history: rows.map(snapMeta), snapshot });
});
metroWork.post('/pay/close', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const b = await c.req.json().catch(() => ({}));
  if (!ymOk(b.month)) return c.json({ error: 'Месяц' }, 400);
  const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const [y, mo] = b.month.split('-').map(Number);
  const end = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  if (end >= today) return c.json({ error: 'Закрыть можно только месяц, который уже закончился' }, 400);
  const sn = b.snapshot;
  if (!sn || typeof sn !== 'object' || !sn.input || !sn.result || !Array.isArray(sn.result.lines) || !Number.isFinite(sn.result.accrued) || sn.input.month !== b.month) return c.json({ error: 'Нет данных расчёта для снимка' }, 400);
  const data = JSON.stringify({ input: sn.input, result: sn.result, slip: sn.slip || {}, profile: sn.profile || {}, norms: sn.norms || null });
  if (data.length > SNAP_MAX) return c.json({ error: 'Снимок слишком большой' }, 413);
  const last = await c.env.DB.prepare('SELECT version, status FROM pay_snapshots WHERE user_id=? AND month=? ORDER BY version DESC LIMIT 1').bind(uid, b.month).first();
  if (last && last.status === 'closed') return c.json({ error: 'Месяц уже закрыт. Откройте его заново, чтобы закрыть новой версией' }, 409);
  const version = (last?.version || 0) + 1;
  await c.env.DB.prepare('INSERT INTO pay_snapshots (user_id, month, version, status, formula_version, data, closed_by, closed_at) VALUES (?,?,?,?,?,?,?,?)').bind(uid, b.month, version, 'closed', String(sn.formula_version || '').slice(0, 40), data, c.get('user').id, nowIso()).run();
  return c.json({ ok: true, version });
});
metroWork.post('/pay/reopen', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const b = await c.req.json().catch(() => ({}));
  if (!ymOk(b.month)) return c.json({ error: 'Месяц' }, 400);
  const r = await c.env.DB.prepare("UPDATE pay_snapshots SET status='reopened', reopened_by=?, reopened_at=?, reopen_note=? WHERE user_id=? AND month=? AND status='closed' AND version=(SELECT MAX(version) FROM pay_snapshots WHERE user_id=? AND month=?)")
    .bind(c.get('user').id, nowIso(), String(b.note || '').slice(0, 200), uid, b.month, uid, b.month).run();
  if (!r.meta.changes) return c.json({ error: 'Месяц не закрыт' }, 409);
  return c.json({ ok: true });
});
metroWork.put('/pay/slip', async (c) => {
  const uid = targetUser(c); if (!uid) return deny(c);
  const b = await c.req.json();
  if (!ymOk(b.month)) return c.json({ error: 'Месяц' }, 400);
  // закрытый месяц: исходные данные расчёта заморожены, правятся только значения «по листку» для сверки (q_*)
  const lastSnap = await c.env.DB.prepare('SELECT status FROM pay_snapshots WHERE user_id=? AND month=? ORDER BY version DESC LIMIT 1').bind(uid, b.month).first();
  const frozen = lastSnap?.status === 'closed';
  const lines = {};
  for (const [k, v] of Object.entries(b.lines || {})) {
    if (frozen && !/^q_[a-z0-9_]{1,30}$/i.test(k)) continue;
    if (/^[a-z0-9_.]{1,40}$/i.test(k) && /_note$/.test(k)) { if (v) lines[k] = String(v).slice(0, 300); continue; } // основание корректировки и т. п.
    if (Array.isArray(v) && /^(ot|interim|extra)$/.test(k)) { lines[k] = v.slice(0, 20).map((x) => (typeof x === 'object' ? { title: String(x.title || '').slice(0, 80), code: String(x.code || '').slice(0, 12), amount: Number(String(x.amount ?? '').replace(',', '.')) || 0, district: !!x.district, union: x.union !== false } : Number(x) || 0)); continue; }
    if (typeof v === 'boolean') { if (/^[a-z0-9_]{1,40}$/i.test(k)) lines[k] = v; continue; } // галочки месяца («Начислять премию на сверхурочные»)
    const n = typeof v === 'string' ? Number(v.replace(',', '.').replace(/\s/g, '')) : Number(v);
    if (v !== '' && v != null && Number.isFinite(n)) lines[k] = n; // пусто — «Не введено»
  }
  // снижение премии за месяц, % — хранится на сотрудника + месяц (строка листка месяца), только 0–100
  if ('bonus_cut_pct' in lines && !(lines.bonus_cut_pct >= 0 && lines.bonus_cut_pct <= 100)) return c.json({ error: 'Снижение премии — число от 0 до 100' }, 400);
  if (frozen) { // замороженное не трогаем: остаются прежние значения, меняются только q_*
    const old = J((await c.env.DB.prepare('SELECT lines FROM payslips WHERE user_id=? AND month=?').bind(uid, b.month).first())?.lines, {});
    for (const k of Object.keys(old)) if (/^q_/.test(k)) delete old[k];
    Object.assign(lines, { ...old, ...Object.fromEntries(Object.entries(lines).filter(([k]) => /^q_/.test(k))) });
  }
  const s = JSON.stringify(lines);
  await c.env.DB.prepare('INSERT INTO payslips (user_id, month, lines) VALUES (?,?,?) ON CONFLICT(user_id, month) DO UPDATE SET lines=excluded.lines WHERE payslips.lines IS NOT excluded.lines').bind(uid, b.month, s).run();
  return c.json({ ok: true });
});
// Разъяснения смен (каталог машиниста): опубликованные + демонстрационные «Пример»
const explAll = (c) => cached(c, 'shift:expl', async () => (await c.env.DB.prepare('SELECT * FROM shift_explanations ORDER BY code, valid_from, id').all()).results.map((e) => ({ ...e, ops: J(e.ops, []), meta: J(e.meta, {}) })));
metroWork.get('/explanations', async (c) => {
  const u = c.get('user'); if (!u.sections.has('metro')) return deny(c);
  const edit = can(u, 'metro.edit');
  const items = (await explAll(c)).filter((e) => edit || e.status === 'published' || (e.is_sample && e.status !== 'unpublished')).map(({ text, ...e }) => ({ ...e, ops_count: e.ops.length, start: e.ops.find((o) => o.start)?.start, end: [...e.ops].reverse().find((o) => o.end)?.end }));
  for (const e of items) delete e.ops;
  return c.json({ items });
});
metroWork.get('/explanations/:id', async (c) => {
  const u = c.get('user'); if (!u.sections.has('metro')) return deny(c);
  const e = (await explAll(c)).find((x) => x.id === Number(c.req.param('id')));
  if (!e || !(can(u, 'metro.edit') || e.status === 'published' || e.is_sample)) return c.json({ error: 'Не найдено' }, 404);
  let photo = null;
  if (e.photo_media_id) { const m = await c.env.DB.prepare('SELECT id, storage_key, visibility FROM media WHERE id=?').bind(e.photo_media_id).first(); if (m) photo = await mediaHref(c, m); }
  const tpl = e.template_id ? (await templatesAll(c)).find((t) => t.id === e.template_id) : null;
  return c.json({ ...e, photo_url: photo, template: tpl });
});
metroWork.get('/pairs', async (c) => {
  const u = c.get('user'); if (!u.sections.has('metro')) return deny(c);
  const rows = await cached(c, 'shift:pairs', async () => (await c.env.DB.prepare('SELECT * FROM shift_pairs ORDER BY days, id').all()).results);
  return c.json({ items: rows });
});
// Что изменилось в инструкциях — права на исходные документы распространяются на сравнение
metroWork.get('/changes', async (c) => {
  const u = c.get('user'); if (!u.sections.has('metro')) return deny(c);
  const [rows, base] = await Promise.all([
    cached(c, 'doc:changes', async () => (await c.env.DB.prepare("SELECT ch.*, d.code doc_code, d.title doc_title FROM doc_changes ch JOIN documents d ON d.id=ch.doc_id ORDER BY ch.effective_date DESC, ch.id DESC").all()).results),
    documentsBase(c, 'pub'),
  ]);
  const edit = can(u, 'metro.edit');
  const lim = Math.min(Number(c.req.query('limit')) || 100, 200);
  const items = rows.filter((r) => (edit || r.status === 'published') && docAccessibleFor(u, base.roleMap, r.doc_id)).slice(0, lim);
  return c.json({ items });
});

// ===== Управление (под /api/metro/admin — версия кэша поднимается) =====
export const metroWorkAdmin = new Hono();
metroWorkAdmin.use('*', requireAuth());
const editor = requirePerm('metro.edit');
const TPL_FIELDS = ['code', 'name', 'category', 'days', 'segments', 'breaks', 'extra', 'norm_paid_min', 'valid_from', 'valid_to', 'basis', 'status', 'note', 'tabel_hours', 'split_work', 'layout_set'];
const tplNorm = (b) => Object.fromEntries(TPL_FIELDS.filter((k) => k in b).map((k) => [k, ['days', 'segments', 'breaks', 'extra'].includes(k) ? JSON.stringify(Array.isArray(b[k]) ? b[k] : []) : k === 'norm_paid_min' ? (b[k] === '' || b[k] == null ? null : Number(b[k])) : k === 'code' ? String(b[k] ?? '') : k === 'tabel_hours' ? parseTabel(b[k]).value : k === 'split_work' ? (b[k] === '' || b[k] == null ? null : (b[k] ? 1 : 0)) : b[k] ?? null]));
metroWorkAdmin.get('/shifts', editor, async (c) => {
  const [tpls, used] = await Promise.all([templatesAll(c), c.env.DB.prepare('SELECT template_id, COUNT(*) n FROM shift_entries WHERE template_id IS NOT NULL GROUP BY template_id').all()]);
  const u = Object.fromEntries(used.results.map((r) => [r.template_id, r.n]));
  return c.json({ items: tpls.map((t) => ({ ...t, used: u[t.id] || 0 })) });
});
const tabelBad = (raw) => ('tabel_hours' in raw && !parseTabel(raw.tabel_hours).ok ? parseTabel(raw.tabel_hours).error : null);
metroWorkAdmin.post('/shifts', editor, async (c) => {
  const raw = await c.req.json(); if (tabelBad(raw)) return c.json({ error: tabelBad(raw) }, 400);
  const b = tplNorm(raw);
  if (!b.code || !b.code.trim()) return c.json({ error: 'Код смены' }, 400);
  const k = Object.keys(b);
  const r = await c.env.DB.prepare(`INSERT INTO shift_templates (${k.join(',')}, updated_at) VALUES (${k.map(() => '?').join(',')}, ?) RETURNING id`).bind(...k.map((x) => b[x]), nowIso()).first();
  return c.json({ id: r.id });
});
metroWorkAdmin.put('/shifts/:id', editor, async (c) => {
  const raw = await c.req.json(); if (tabelBad(raw)) return c.json({ error: tabelBad(raw) }, 400);
  const id = Number(c.req.param('id')), b = tplNorm(raw);
  const used = (await c.env.DB.prepare('SELECT COUNT(*) n FROM shift_entries WHERE template_id=?').bind(id).first()).n;
  const old = used ? await c.env.DB.prepare('SELECT * FROM shift_templates WHERE id=?').bind(id).first() : null;
  // новая редакция — только если реально меняется время/дни/номер (правка «Часов в табель» и описаний — на месте; прежние записи хранят свою копию)
  const timing = ['segments', 'breaks', 'extra', 'norm_paid_min', 'days', 'code'].filter((k) => k in b && old && String(b[k] ?? '') !== String(old[k] ?? ''));
  if (used && timing.length) {
    // использованный шаблон: прежняя редакция завершается, создаётся новая (ранее введённые смены сохраняют свои интервалы)
    const from = b.valid_from || new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
    const prevEnd = new Date(Date.parse(from + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
    const merged = { ...old, ...b, valid_from: from, version: (old.version || 1) + 1, prev_id: id, status: b.status || 'published' }; delete merged.id; delete merged.updated_at;
    const k = Object.keys(merged);
    const [, ins] = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE shift_templates SET valid_to=?, status='ended', updated_at=? WHERE id=?").bind(prevEnd, nowIso(), id),
      c.env.DB.prepare(`INSERT INTO shift_templates (${k.join(',')}, updated_at) VALUES (${k.map(() => '?').join(',')}, ?) RETURNING id`).bind(...k.map((x) => merged[x]), nowIso()),
    ]);
    return c.json({ ok: true, new_version_id: ins.results[0].id, message: `Шаблон уже использован в ${used} сменах: прежняя редакция действует до ${prevEnd}, новая — с ${from}` });
  }
  const k = Object.keys(b); if (!k.length) return c.json({ ok: true });
  await c.env.DB.prepare(`UPDATE shift_templates SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=? AND (${k.map((x) => `${x} IS NOT ?`).join(' OR ')})`).bind(...k.map((x) => b[x]), nowIso(), id, ...k.map((x) => b[x])).run();
  return c.json({ ok: true });
});
metroWorkAdmin.post('/shifts/:id/copy', editor, async (c) => {
  const t = await c.env.DB.prepare('SELECT * FROM shift_templates WHERE id=?').bind(Number(c.req.param('id'))).first();
  if (!t) return c.json({ error: 'Не найден' }, 404);
  const r = await c.env.DB.prepare("INSERT INTO shift_templates (code, name, category, days, segments, breaks, extra, norm_paid_min, valid_from, valid_to, basis, status, note, tabel_hours, split_work, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'draft',?,?,?,?) RETURNING id")
    .bind(t.code + ' (копия)', t.name, t.category, t.days, t.segments, t.breaks, t.extra, t.norm_paid_min, t.valid_from, t.valid_to, t.basis, t.note, t.tabel_hours ?? null, t.split_work ?? null, nowIso()).first();
  return c.json({ id: r.id });
});
metroWorkAdmin.delete('/shifts/:id', editor, async (c) => {
  const id = Number(c.req.param('id'));
  const used = (await c.env.DB.prepare('SELECT COUNT(*) n FROM shift_entries WHERE template_id=?').bind(id).first()).n;
  if (used) return c.json({ error: `Шаблон использован в ${used} сменах: удалить нельзя, завершите срок действия` }, 400);
  await c.env.DB.prepare('DELETE FROM shift_templates WHERE id=?').bind(id).run();
  return c.json({ ok: true });
});
// Таблица переходов «ночная → утренняя»: ведёт редактор; утверждённые записи видят машинисты
const TR_FIELDS = ['night_code', 'morning_code', 'days', 'next_days', 'valid_from', 'valid_to', 'status', 'source', 'note', 'layout_set'];
const trNorm = (b) => {
  const o = {};
  for (const k of TR_FIELDS) if (k in b) o[k] = k === 'days' || k === 'next_days' ? JSON.stringify(Array.isArray(b[k]) && b[k].length ? b[k] : ['any']) : b[k] === '' || b[k] == null ? null : String(b[k]).slice(0, 300);
  if ('status' in o && !['approved', 'draft', 'ended'].includes(o.status)) o.status = 'draft';
  return o;
};
metroWorkAdmin.get('/transitions', editor, async (c) => c.json({ items: await transitionsAll(c) }));
metroWorkAdmin.post('/transitions', editor, async (c) => {
  const b = trNorm(await c.req.json());
  if (!b.night_code || !b.morning_code) return c.json({ error: 'Укажите номер ночной и утренней смены' }, 400);
  const k = Object.keys(b);
  const r = await c.env.DB.prepare(`INSERT INTO shift_transitions (${k.join(',')}, updated_at) VALUES (${k.map(() => '?').join(',')}, ?) RETURNING id`).bind(...k.map((x) => b[x]), nowIso()).first();
  return c.json({ id: r.id });
});
metroWorkAdmin.put('/transitions/:id', editor, async (c) => {
  const b = trNorm(await c.req.json()), k = Object.keys(b); if (!k.length) return c.json({ ok: true });
  await c.env.DB.prepare(`UPDATE shift_transitions SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=?`).bind(...k.map((x) => b[x]), nowIso(), Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});
metroWorkAdmin.delete('/transitions/:id', editor, async (c) => {
  await c.env.DB.prepare('DELETE FROM shift_transitions WHERE id=?').bind(Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});
// Наборы раскладок (settings.layouts): срок действия набора переносится на его шаблоны, разъяснения и переходы одной пакетной записью.
// Так новый набор с 01.01.2027 добавляется данными: прежний закрывается датой, новый получает свой период — без изменения кода.
metroWorkAdmin.post('/layouts/apply', editor, async (c) => {
  const b = await c.req.json();
  const set = String(b.set || '').trim().slice(0, 40), from = b.from || null;
  // after_end='keep' — дата «по» остаётся формальной (строки не закрываются); 'off' — строки выключаются после этой даты
  const to = b.after_end === 'keep' ? null : (b.to || null);
  if (!set) return c.json({ error: 'Укажите набор' }, 400);
  if ((from && !dateOk(from)) || (to && !dateOk(to))) return c.json({ error: 'Дата в формате ГГГГ-ММ-ДД' }, 400);
  const rs = await c.env.DB.batch(['shift_templates', 'shift_explanations', 'shift_transitions'].map((t) => c.env.DB.prepare(`UPDATE ${t} SET valid_from=?, valid_to=?, updated_at=? WHERE layout_set=? AND (valid_from IS NOT ? OR valid_to IS NOT ?)`).bind(from, to, nowIso(), set, from, to)));
  return c.json({ ok: true, changed: rs.map((r) => r.meta?.changes || 0) });
});
// Исходные фото и ведомости путей: загрузка комплекта, ручная сверка строк, публикация версии (прежняя — в архив)
const SH_FIELDS = ['title', 'doc_type', 'day_type', 'track', 'station', 'period_from', 'period_to', 'media_ids', 'rows', 'note'];
const shNorm = (b) => Object.fromEntries(SH_FIELDS.filter((k) => k in b).map((k) => [k, k === 'media_ids' || k === 'rows' ? JSON.stringify(Array.isArray(b[k]) ? b[k].slice(0, k === 'rows' ? 2000 : 60) : []) : b[k] === '' || b[k] == null ? null : String(b[k]).slice(0, 500)]));
const shOut = (x) => ({ ...x, media_ids: J(x.media_ids, []), rows: J(x.rows, []) });
metroWorkAdmin.get('/sheets', editor, async (c) => c.json({ items: (await c.env.DB.prepare("SELECT id, title, doc_type, day_type, track, station, period_from, period_to, media_ids, status, version, prev_id, note, updated_at, published_at, json_array_length(rows) n FROM shift_sheets ORDER BY status='archived', updated_at DESC").all()).results.map((x) => ({ ...x, media_ids: J(x.media_ids, []) })) }));
metroWorkAdmin.get('/sheets/:id', editor, async (c) => { const x = await c.env.DB.prepare('SELECT * FROM shift_sheets WHERE id=?').bind(Number(c.req.param('id'))).first(); return x ? c.json({ item: shOut(x) }) : c.json({ error: 'Не найдено' }, 404); });
metroWorkAdmin.post('/sheets', editor, async (c) => {
  const b = shNorm(await c.req.json()); if (!b.title) return c.json({ error: 'Название комплекта' }, 400);
  const k = Object.keys(b);
  const r = await c.env.DB.prepare(`INSERT INTO shift_sheets (${k.join(',')}) VALUES (${k.map(() => '?').join(',')}) RETURNING id`).bind(...k.map((x) => b[x])).first();
  return c.json({ id: r.id });
});
metroWorkAdmin.put('/sheets/:id', editor, async (c) => {
  const id = Number(c.req.param('id')), b = shNorm(await c.req.json()), k = Object.keys(b);
  const cur = await c.env.DB.prepare('SELECT status FROM shift_sheets WHERE id=?').bind(id).first();
  if (!cur) return c.json({ error: 'Не найдено' }, 404);
  if (cur.status !== 'draft') return c.json({ error: 'Опубликованная версия не редактируется: создайте новую версию' }, 400);
  if (k.length) await c.env.DB.prepare(`UPDATE shift_sheets SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=?`).bind(...k.map((x) => b[x]), nowIso(), id).run();
  return c.json({ ok: true });
});
// новая версия из опубликованной (черновик-копия)
metroWorkAdmin.post('/sheets/:id/version', editor, async (c) => {
  const x = await c.env.DB.prepare('SELECT * FROM shift_sheets WHERE id=?').bind(Number(c.req.param('id'))).first(); if (!x) return c.json({ error: 'Не найдено' }, 404);
  const r = await c.env.DB.prepare("INSERT INTO shift_sheets (title, doc_type, day_type, track, station, period_from, period_to, media_ids, rows, status, version, prev_id, note) VALUES (?,?,?,?,?,?,?,?,?,'draft',?,?,?) RETURNING id")
    .bind(x.title, x.doc_type, x.day_type, x.track, x.station, x.period_from, x.period_to, x.media_ids, x.rows, (x.version || 1) + 1, x.id, x.note).first();
  return c.json({ id: r.id });
});
// публикация: повтор того же комплекта без изменений копию не создаёт; прежняя опубликованная версия → архив (история сохраняется)
metroWorkAdmin.post('/sheets/:id/publish', editor, async (c) => {
  const id = Number(c.req.param('id'));
  const x = await c.env.DB.prepare('SELECT * FROM shift_sheets WHERE id=?').bind(id).first(); if (!x) return c.json({ error: 'Не найдено' }, 404);
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x.rows + '|' + x.day_type + '|' + x.track + '|' + x.doc_type)))].slice(0, 12).map((v) => v.toString(16).padStart(2, '0')).join('');
  const same = await c.env.DB.prepare("SELECT id FROM shift_sheets WHERE status='published' AND checksum=? AND id<>?").bind(sum, id).first();
  if (same) return c.json({ error: `Такой же комплект уже опубликован (№${same.id}) — копия не создаётся` }, 409);
  const st = [c.env.DB.prepare("UPDATE shift_sheets SET status='published', checksum=?, published_at=?, updated_at=? WHERE id=?").bind(sum, nowIso(), nowIso(), id)];
  if (x.prev_id) st.push(c.env.DB.prepare("UPDATE shift_sheets SET status='archived', updated_at=? WHERE id=? AND status='published'").bind(nowIso(), x.prev_id));
  await c.env.DB.batch(st);
  return c.json({ ok: true });
});
// откат: архивная версия снова действует, текущая опубликованная уходит в архив
metroWorkAdmin.post('/sheets/:id/restore', editor, async (c) => {
  const id = Number(c.req.param('id'));
  const x = await c.env.DB.prepare('SELECT * FROM shift_sheets WHERE id=?').bind(id).first(); if (!x || x.status !== 'archived') return c.json({ error: 'Восстановить можно только архивную версию' }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE shift_sheets SET status='archived', updated_at=? WHERE status='published' AND title=? AND COALESCE(day_type,'')=COALESCE(?,'') AND COALESCE(track,'')=COALESCE(?,'')").bind(nowIso(), x.title, x.day_type, x.track),
    c.env.DB.prepare("UPDATE shift_sheets SET status='published', updated_at=? WHERE id=?").bind(nowIso(), id),
  ]);
  return c.json({ ok: true });
});
metroWorkAdmin.delete('/sheets/:id', editor, async (c) => {
  const r = await c.env.DB.prepare("DELETE FROM shift_sheets WHERE id=? AND status='draft'").bind(Number(c.req.param('id'))).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: 'Удалить можно только черновик' }, 400);
});
// Сознательный пересчёт прошлого периода: сначала список изменяемых дат, затем применение
metroWorkAdmin.post('/shifts/:id/recalc', editor, async (c) => {
  const id = Number(c.req.param('id')), b = await c.req.json().catch(() => ({}));
  const t = (await templatesAll(c)).find((x) => x.id === id);
  if (!t) return c.json({ error: 'Не найден' }, 404);
  const rows = (await c.env.DB.prepare('SELECT user_id, date, data FROM shift_entries WHERE template_id=? AND date BETWEEN ? AND ? ORDER BY date').bind(id, b.from || '0000', b.to || '9999').all()).results;
  const changes = rows.map((r) => ({ ...r, data: J(r.data, {}) })).filter((r) => !r.data.changed && (JSON.stringify(r.data.segments) !== JSON.stringify(t.segments) || JSON.stringify(r.data.breaks) !== JSON.stringify(t.breaks) || JSON.stringify(r.data.extra || []) !== JSON.stringify(t.extra || [])))
    .map((r) => ({ user_id: r.user_id, date: r.date, old: { segments: r.data.segments, breaks: r.data.breaks, extra: r.data.extra }, new: { segments: t.segments, breaks: t.breaks, extra: t.extra } }));
  if (!b.apply) return c.json({ preview: true, count: changes.length, changes: changes.slice(0, 500) });
  await c.env.DB.batch(changes.map((x) => c.env.DB.prepare("UPDATE shift_entries SET data=json_set(data, '$.segments', json(?), '$.breaks', json(?), '$.extra', json(?), '$.version', ?), updated_at=? WHERE user_id=? AND date=? AND template_id=?").bind(JSON.stringify(t.segments), JSON.stringify(t.breaks), JSON.stringify(t.extra || []), t.version, nowIso(), x.user_id, x.date, id)));
  return c.json({ ok: true, count: changes.length });
});
// Разъяснения
const EX_FIELDS = ['code', 'template_id', 'variant', 'valid_from', 'valid_to', 'title', 'text', 'ops', 'meta', 'photo_media_id', 'status', 'layout_set'];
const exNorm = (b) => Object.fromEntries(EX_FIELDS.filter((k) => k in b).map((k) => [k, ['ops', 'meta'].includes(k) ? JSON.stringify(b[k] ?? (k === 'ops' ? [] : {})) : k === 'code' ? String(b[k] ?? '') : b[k] ?? null]));
metroWorkAdmin.get('/explanations', editor, async (c) => c.json({ items: await explAll(c) }));
metroWorkAdmin.post('/explanations', editor, async (c) => {
  const b = exNorm(await c.req.json()); if (!b.code) return c.json({ error: 'Код смены' }, 400);
  const k = Object.keys(b);
  const r = await c.env.DB.prepare(`INSERT INTO shift_explanations (${k.join(',')}, updated_at) VALUES (${k.map(() => '?').join(',')}, ?) RETURNING id`).bind(...k.map((x) => b[x]), nowIso()).first();
  return c.json({ id: r.id });
});
metroWorkAdmin.put('/explanations/:id', editor, async (c) => {
  const id = Number(c.req.param('id')), b = exNorm(await c.req.json()), k = Object.keys(b);
  if (!k.length) return c.json({ ok: true });
  await c.env.DB.prepare(`UPDATE shift_explanations SET ${k.map((x) => `${x}=?`).join(',')}, updated_at=? WHERE id=? AND (${k.map((x) => `${x} IS NOT ?`).join(' OR ')})`).bind(...k.map((x) => b[x]), nowIso(), id, ...k.map((x) => b[x])).run();
  return c.json({ ok: true });
});
metroWorkAdmin.delete('/explanations/:id', editor, async (c) => { await c.env.DB.prepare('DELETE FROM shift_explanations WHERE id=?').bind(Number(c.req.param('id'))).run(); return c.json({ ok: true }); });
// Правила зарплаты и календарь — редактор с правом pay.view или metro.edit (история версий — settings_history)
metroWorkAdmin.get('/pay', requirePerm('pay.view', 'metro.edit'), async (c) => c.json({ pay: { ...DEFAULT_PAY, ...(await setting(c, 'pay', DEFAULT_PAY)) }, calendar: await setting(c, 'work_calendar', WORKCAL_DEFAULT), shift_types: await setting(c, 'shift_types', {}) }));
metroWorkAdmin.put('/pay', requirePerm('pay.view', 'metro.edit'), async (c) => { const b = await c.req.json();
  // праздничный календарь меняет только главный администратор (ТЗ-2, стр. 4); неизменённый календарь в запросе не мешает сохранить остальное
  if (b.calendar && !c.get('user')?.is_owner && JSON.stringify(b.calendar) !== JSON.stringify(await setting(c, 'work_calendar', WORKCAL_DEFAULT))) return c.json({ error: 'Праздничные даты меняет только главный администратор' }, 403);
  if (b.pay) await saveSetting(c, 'pay', b.pay); if (b.calendar && c.get('user')?.is_owner) await saveSetting(c, 'work_calendar', b.calendar); if (b.shift_types) await saveSetting(c, 'shift_types', b.shift_types); return c.json({ ok: true }); });
// Машинисты для просмотра уполномоченными ролями
metroWorkAdmin.get('/pay/users', requirePerm('pay.view'), async (c) => !c.get('user').is_owner ? c.json({ items: [] }) : c.json({ items: (await c.env.DB.prepare("SELECT DISTINCT u.id, u.full_name FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.section='metro' AND u.active=1 ORDER BY u.full_name").all()).results }));
// Изменения инструкций
const CH_FIELDS = ['doc_id', 'edition', 'clause', 'old_text', 'new_text', 'effective_date', 'old_page', 'new_page', 'link', 'question_id', 'status'];
metroWorkAdmin.get('/changes', editor, async (c) => c.json({ items: (await c.env.DB.prepare('SELECT ch.*, d.code doc_code FROM doc_changes ch JOIN documents d ON d.id=ch.doc_id ORDER BY ch.id DESC').all()).results }));
metroWorkAdmin.post('/changes', editor, async (c) => {
  const b = await c.req.json(); if (!b.doc_id || !b.new_text) return c.json({ error: 'Документ и новая формулировка обязательны' }, 400);
  const k = CH_FIELDS.filter((x) => x in b);
  const r = await c.env.DB.prepare(`INSERT INTO doc_changes (${k.join(',')}, created_by) VALUES (${k.map(() => '?').join(',')}, ?) RETURNING id`).bind(...k.map((x) => b[x] ?? null), c.get('user').id).first();
  return c.json({ id: r.id });
});
metroWorkAdmin.put('/changes/:id', editor, async (c) => {
  const b = await c.req.json(), k = CH_FIELDS.filter((x) => x in b); if (!k.length) return c.json({ ok: true });
  await c.env.DB.prepare(`UPDATE doc_changes SET ${k.map((x) => `${x}=?`).join(',')} WHERE id=? AND (${k.map((x) => `${x} IS NOT ?`).join(' OR ')})`).bind(...k.map((x) => b[x] ?? null), Number(c.req.param('id')), ...k.map((x) => b[x] ?? null)).run();
  return c.json({ ok: true });
});
metroWorkAdmin.delete('/changes/:id', editor, async (c) => { await c.env.DB.prepare('DELETE FROM doc_changes WHERE id=?').bind(Number(c.req.param('id'))).run(); return c.json({ ok: true }); });

// Перечень отметок обучения (добавить, переименовать, сменить период, скрыть)
metroWorkAdmin.get('/training', editor, async (c) => c.json({ items: (await c.env.DB.prepare('SELECT * FROM training_items ORDER BY sort, id').all()).results }));
metroWorkAdmin.post('/training', editor, async (c) => {
  const b = await c.req.json();
  const title = String(b.title || '').trim();
  const period = b.period;
  if (!title) return c.json({ error: 'Название обязательно' }, 400);
  if (!['month', 'quarter', 'year'].includes(period)) return c.json({ error: 'Укажите период: месяц, квартал или год' }, 400);
  const sort = Number(b.sort) || (((await c.env.DB.prepare('SELECT MAX(sort) s FROM training_items').first())?.s || 0) + 10);
  const base = String(b.key || title.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '_').replace(/^_|_$/g, '')).slice(0, 40) || 'item';
  let key = base, n = 2;
  while (await c.env.DB.prepare('SELECT 1 FROM training_items WHERE key=?').bind(key).first()) key = `${base}_${n++}`;
  const r = await c.env.DB.prepare('INSERT INTO training_items (key, title, period, sort, hidden, updated_at) VALUES (?,?,?,?,0,?) RETURNING id, key').bind(key, title, period, sort, nowIso()).first();
  return c.json({ ok: true, id: r.id, key: r.key });
});
metroWorkAdmin.put('/training/:id', editor, async (c) => {
  const id = Number(c.req.param('id')), b = await c.req.json();
  const cur = await c.env.DB.prepare('SELECT * FROM training_items WHERE id=?').bind(id).first();
  if (!cur) return c.json({ error: 'Пункт не найден' }, 404);
  const title = b.title != null ? String(b.title).trim() : cur.title;
  const period = b.period != null ? b.period : cur.period;
  if (!title) return c.json({ error: 'Название обязательно' }, 400);
  if (!['month', 'quarter', 'year'].includes(period)) return c.json({ error: 'Укажите период: месяц, квартал или год' }, 400);
  const sort = b.sort != null ? Number(b.sort) : cur.sort;
  const hidden = b.hidden != null ? (b.hidden ? 1 : 0) : cur.hidden;
  await c.env.DB.prepare('UPDATE training_items SET title=?, period=?, sort=?, hidden=?, updated_at=? WHERE id=? AND (title IS NOT ? OR period IS NOT ? OR sort IS NOT ? OR hidden IS NOT ?)').bind(title, period, sort, hidden, nowIso(), id, title, period, sort, hidden).run();
  return c.json({ ok: true });
});
