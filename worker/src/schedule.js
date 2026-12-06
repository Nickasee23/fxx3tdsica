// Расписание движения (ТЗ-2): версии, назначение типа дня, опорное время сервера.
// Публичная часть — для вошедших пользователей раздела «Метрополитен»; изменения — администраторы метро (metro.edit).
import { Hono } from 'hono';
import { requireAuth, requirePerm } from './auth.js';
import { cached, jsonEtag } from './cache.js';
import { J, nowIso } from './util.js';
import { saveSetting } from './admin.js';
import { encodeSchedule, decodeSchedule } from '../../web/src/lib/schedule-core.js';
import { checkSchedule, applyEdit } from '../../web/src/lib/schedule-check.js';
const CFG_DEFAULT = { depot_start: 11, dwell: 30 }; // поездов в депо Калиновское на начало дня (меняется в админке)

export const schedule = new Hono();
export const scheduleAdmin = new Hono();
schedule.use('*', requireAuth());
const dateOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const ekbDate = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

// опубликованные версии (без отчётов) — в кэше до следующего изменения из админки (версия контента)
const published = (c) => cached(c, 'sched:pub:v2', async () => {
  const [v, d, cfg] = await Promise.all([
    c.env.DB.prepare("SELECT id, title, source, period_from, period_to, tz, checked_at, checksum, published_at, data FROM schedule_versions WHERE status='published' ORDER BY period_from DESC, id DESC").all(),
    c.env.DB.prepare('SELECT date, day_type, note FROM schedule_day_types WHERE date >= ? ORDER BY date LIMIT 400').bind(new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10)).all(),
    c.env.DB.prepare("SELECT value FROM settings WHERE key='schedule_cfg'").first(),
  ]);
  return { config: { ...CFG_DEFAULT, ...J(cfg?.value, {}) }, versions: v.results.map((x) => ({ ...x, data: J(x.data, null) })), day_types: Object.fromEntries(d.results.map((x) => [x.date, { day_type: x.day_type, note: x.note || '' }])) };
}, { ttl: 3600 });

/** Версия на дату: действующая (period_from ≤ дата ≤ period_to), самая поздняя по началу. Если на дату нет — последняя по сроку (с пометкой). */
export function pickVersion(versions, date) {
  const ok = versions.filter((v) => v.period_from <= date && (!v.period_to || date <= v.period_to));
  if (ok.length) return { v: ok[0], stale: false };
  const past = versions.filter((v) => v.period_from <= date).sort((a, b) => (a.period_to || '') < (b.period_to || '') ? 1 : -1);
  return past.length ? { v: past[0], stale: true } : { v: null, stale: false };
}

schedule.get('/', async (c) => {
  const date = dateOk(c.req.query('date')) ? c.req.query('date') : ekbDate();
  const p = await published(c);
  const { v, stale } = pickVersion(p.versions, date);
  if (!v) return jsonEtag(c, { version: null, config: p.config, day_types: p.day_types, message: 'Нет опубликованного расписания' }, { maxAge: 300 });
  const next = p.versions.filter((x) => x.period_from > date).sort((a, b) => (a.period_from < b.period_from ? -1 : 1))[0];
  const { data: stored, ...meta } = v;
  // компактный формат (enc d1) — только клиентам, которые его понимают (?enc=d1); прежним — раскрытый
  const data = c.req.query('enc') === 'd1' || !stored?.enc ? stored : decodeSchedule(JSON.parse(JSON.stringify(stored)));
  return jsonEtag(c, { version: { ...meta, stale }, data, config: p.config, day_types: p.day_types, next: next ? { id: next.id, title: next.title, period_from: next.period_from } : null }, { maxAge: 300 });
});
// опорное время сервера для монотонного таймера клиента (без кэша)
schedule.get('/time', (c) => c.json({ now: Date.now() }, 200, { 'Cache-Control': 'no-store' }));

// ----- админка -----
scheduleAdmin.use('*', requireAuth(), requirePerm('metro.edit'));
scheduleAdmin.get('/', async (c) => {
  const r = await c.env.DB.prepare('SELECT id, title, source, period_from, period_to, tz, status, checked_at, checksum, created_at, published_at, parent_id, length(data) size, report FROM schedule_versions ORDER BY id DESC LIMIT 50').all();
  const d = await c.env.DB.prepare('SELECT * FROM schedule_day_types ORDER BY date DESC LIMIT 400').all();
  const cfg = await c.env.DB.prepare("SELECT value FROM settings WHERE key='schedule_cfg'").first();
  return c.json({ items: r.results.map((x) => ({ ...x, report: J(x.report, null) })), day_types: d.results, config: { ...CFG_DEFAULT, ...J(cfg?.value, {}) } });
});
scheduleAdmin.get('/:id', async (c) => {
  const r = await c.env.DB.prepare('SELECT * FROM schedule_versions WHERE id=?').bind(Number(c.req.param('id'))).first();
  return r ? c.json({ ...r, data: J(r.data, null), report: J(r.report, null) }) : c.json({ error: 'Нет версии' }, 404);
});
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Импорт черновика: { title, source, period_from, period_to, data, report }. Те же данные повторно — возвращается существующая версия. */
scheduleAdmin.post('/import', async (c) => {
  const b = await c.req.json();
  if (!b.title || !dateOk(b.period_from) || (b.period_to && !dateOk(b.period_to))) return c.json({ error: 'Название и период обязательны' }, 400);
  if (!b.data || typeof b.data !== 'object' || !b.data.days || !Array.isArray(b.data.stations)) return c.json({ error: 'Нет данных расписания' }, 400);
  const text = JSON.stringify(b.data);
  if (text.length > 90000) return c.json({ error: 'Слишком большой набор (лимит 90 КБ)' }, 400);
  const checksum = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text + '|' + b.period_from + '|' + (b.period_to || '')))).slice(0, 24);
  const ex = await c.env.DB.prepare('SELECT id, status FROM schedule_versions WHERE checksum=?').bind(checksum).first();
  if (ex) return c.json({ id: ex.id, status: ex.status, duplicate: true });
  const r = await c.env.DB.prepare('INSERT INTO schedule_versions (title, source, period_from, period_to, status, data, report, checksum, author_id, created_at, checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id')
    .bind(String(b.title).slice(0, 200), String(b.source || '').slice(0, 500), b.period_from, b.period_to || null, 'draft', text, b.report ? JSON.stringify(b.report).slice(0, 90000) : null, checksum, c.get('user').id, nowIso(), b.checked_at || null).first();
  return c.json({ id: r.id, status: 'draft' });
});
// публикация — одной операцией; прежние опубликованные версии с тем же периодом начала уходят в архив
scheduleAdmin.post('/:id/publish', async (c) => {
  const id = Number(c.req.param('id'));
  const v = await c.env.DB.prepare('SELECT id, period_from, parent_id, status, data FROM schedule_versions WHERE id=?').bind(id).first();
  if (!v) return c.json({ error: 'Нет версии' }, 404);
  // правленый черновик и возврат к архивной версии (откат) — только главный администратор; правка публикуется только после проверки
  if ((v.parent_id || v.status === 'archived') && !c.get('user')?.is_owner) return c.json({ error: 'Публиковать правки и откатывать версии может только главный администратор' }, 403);
  if (v.parent_id && v.status === 'draft') { const chk = checkSchedule(decodeSchedule(J(v.data, null))); if (!chk.ok) return c.json({ error: `Проверка не пройдена: ${chk.counts.errors} ошибок`, check: chk }, 400); }
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE schedule_versions SET status='archived' WHERE status='published' AND period_from=? AND id<>?").bind(v.period_from, id),
    c.env.DB.prepare("UPDATE schedule_versions SET status='published', published_at=? WHERE id=?").bind(nowIso(), id),
  ]);
  return c.json({ ok: true });
});
// ----- ТЗ 06.12 (п. 3): правка отправлений — только главный администратор -----
const ownerOnly = (c) => (c.get('user')?.is_owner ? null : c.json({ error: 'Править отправления может только главный администратор' }, 403));
const loadData = async (c, id) => { const r = await c.env.DB.prepare('SELECT id, status, title, period_from, period_to, parent_id, data FROM schedule_versions WHERE id=?').bind(id).first(); return r ? { ...r, data: decodeSchedule(J(r.data, null)) } : null; };
const sumOf = async (text, salt) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text + '|' + salt))).slice(0, 24);
/** Черновик правок на основе любой версии (обычно опубликованной). Повторный вызов при открытом черновике от той же версии — возвращает его. */
scheduleAdmin.post('/:id/draft', async (c) => {
  const deny = ownerOnly(c); if (deny) return deny;
  const id = Number(c.req.param('id'));
  const open = await c.env.DB.prepare("SELECT id FROM schedule_versions WHERE parent_id=? AND status='draft' ORDER BY id DESC LIMIT 1").bind(id).first();
  if (open) return c.json({ id: open.id, existing: true });
  const v = await loadData(c, id); if (!v?.data) return c.json({ error: 'Нет версии' }, 404);
  const text = JSON.stringify(encodeSchedule(v.data));
  const r = await c.env.DB.prepare("INSERT INTO schedule_versions (title, source, period_from, period_to, status, data, report, checksum, author_id, created_at, parent_id) SELECT ?, source, period_from, period_to, 'draft', ?, report, ?, ?, ?, id FROM schedule_versions WHERE id=? RETURNING id")
    .bind(`Правка: ${v.title}`.slice(0, 200), text, await sumOf(text, 'draft:' + id + ':' + Date.now()), c.get('user').id, nowIso(), id).first();
  return c.json({ id: r.id });
});
/** Данные версии для редактора (раскрытые) + проверка */
scheduleAdmin.get('/:id/edit', async (c) => {
  const v = await loadData(c, Number(c.req.param('id'))); if (!v?.data) return c.json({ error: 'Нет версии' }, 404);
  const edits = await c.env.DB.prepare('SELECT e.*, u.full_name author FROM schedule_edits e LEFT JOIN users u ON u.id=e.author_id WHERE version_id=? ORDER BY e.id DESC LIMIT 300').bind(v.id).all();
  return c.json({ ...v, check: checkSchedule(v.data), edits: edits.results });
});
/** Одна правка: { day, track, station, old, value, note } — секунды суток (после полуночи > 86 400) */
scheduleAdmin.put('/:id/cell', async (c) => {
  const deny = ownerOnly(c); if (deny) return deny;
  const id = Number(c.req.param('id')); const b = await c.req.json();
  const v = await loadData(c, id); if (!v?.data) return c.json({ error: 'Нет версии' }, 404);
  if (v.status !== 'draft') return c.json({ error: 'Править можно только черновик' }, 400);
  const num = (x) => (x == null || x === '' ? null : Math.round(Number(x)));
  const old = num(b.old), value = num(b.value);
  if ((old != null && !Number.isFinite(old)) || (value != null && (!Number.isFinite(value) || value < 3 * 3600 || value > 30 * 3600))) return c.json({ error: 'Время вне суток движения' }, 400);
  if (!['weekday', 'weekend'].includes(b.day) || !['I', 'II'].includes(b.track)) return c.json({ error: 'Тип дня или путь' }, 400);
  try { applyEdit(v.data, { day: b.day, track: b.track, station: String(b.station), old, value }); } catch (e) { return c.json({ error: e.message }, 400); }
  const text = JSON.stringify(encodeSchedule(v.data));
  if (text.length > 90000) return c.json({ error: 'Слишком большой набор' }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE schedule_versions SET data=?, checksum=? WHERE id=? AND status=?').bind(text, await sumOf(text, 'draft:' + id + ':' + Date.now()), id, 'draft'),
    c.env.DB.prepare('INSERT INTO schedule_edits (version_id, day, track, station, old_sec, new_sec, note, author_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, b.day, b.track, String(b.station), old, value, String(b.note || '').slice(0, 300), c.get('user').id, nowIso()),
  ]);
  return c.json({ ok: true, check: checkSchedule(decodeSchedule(JSON.parse(text))) });
});
scheduleAdmin.get('/:id/check', async (c) => { const v = await loadData(c, Number(c.req.param('id'))); return v?.data ? c.json(checkSchedule(v.data)) : c.json({ error: 'Нет версии' }, 404); });
scheduleAdmin.post('/:id/archive', async (c) => { await c.env.DB.prepare("UPDATE schedule_versions SET status='archived' WHERE id=?").bind(Number(c.req.param('id'))).run(); return c.json({ ok: true }); });
// подтверждённое назначение типа дня движения на дату (не связано с зарплатным праздником)
scheduleAdmin.put('/day-type', async (c) => {
  const b = await c.req.json();
  if (!dateOk(b.date)) return c.json({ error: 'Дата' }, 400);
  if (!b.day_type) { await c.env.DB.prepare('DELETE FROM schedule_day_types WHERE date=?').bind(b.date).run(); return c.json({ ok: true }); }
  if (!['weekday', 'weekend'].includes(b.day_type)) return c.json({ error: 'Тип дня' }, 400);
  await c.env.DB.prepare('INSERT INTO schedule_day_types (date, day_type, note, author_id, created_at) VALUES (?,?,?,?,?) ON CONFLICT(date) DO UPDATE SET day_type=excluded.day_type, note=excluded.note, author_id=excluded.author_id, created_at=excluded.created_at')
    .bind(b.date, b.day_type, String(b.note || '').slice(0, 200), c.get('user').id, nowIso()).run();
  return c.json({ ok: true });
});

scheduleAdmin.put('/config', async (c) => {
  const b = await c.req.json(); const cur = await c.env.DB.prepare("SELECT value FROM settings WHERE key='schedule_cfg'").first();
  const cfg = { ...CFG_DEFAULT, ...J(cur?.value, {}) };
  if (b.depot_start != null) { const n = Math.round(Number(b.depot_start)); if (!Number.isFinite(n) || n < 0 || n > 200) return c.json({ error: 'Число поездов в депо: от 0 до 200' }, 400); cfg.depot_start = n; }
  if (b.dwell != null) { const d = Math.round(Number(b.dwell)); if (!Number.isFinite(d) || d < 10 || d > 120) return c.json({ error: 'Стоянка: от 10 до 120 секунд' }, 400); cfg.dwell = d; }
  await saveSetting(c, 'schedule_cfg', cfg);
  return c.json({ ok: true, config: cfg });
});
