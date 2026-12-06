import { mediaHref } from './media.js';
import { validateSetting, OWNER_ONLY_SETTINGS } from './settings-validate.js';
import { cached, jsonEtag, bumpVersion } from './cache.js';
import { Hono } from 'hono';
import { validateHolidays as holidayConflicts } from '../../web/src/lib/holiday-core.js';
import { requireAuth, requirePerm, can, forgetUser } from './auth.js';
import { hashPassword, generatePassword, generateStrongPassword, passwordProblem, normPhone, nowIso, J } from './util.js';

export const PERMISSIONS = {
  'metro.view': 'Метро: просмотр материалов и тестов',
  'metro.edit': 'Метро: создание и изменение материалов',
  'metro.publish': 'Метро: публикация',
  'metro.results': 'Метро: просмотр чужих результатов',
  'metro.review': 'Метро: ручная проверка',
  'football.view': 'Футбол: просмотр по назначению',
  'football.edit': 'Футбол: создание и изменение',
  'football.publish': 'Футбол: публикация',
  'football.assign': 'Футбол: назначения на матчи',
  'football.results': 'Футбол: все результаты',
  'football.review': 'Футбол: ручная проверка (все)',
  'football.scoped_results': 'Футбол: результаты своей позиции и матча',
  'football.scoped_review': 'Футбол: проверка своей позиции и матча',
  'reports.export': 'Выгрузка отчётов PDF',
  'admin.users': 'Пользователи и доступ',
  'admin.design': 'Оформление сайта',
  'admin.media': 'Медиатека',
  'ai.use': 'ИИ-помощник (черновики)',
  'metro.questions': 'Метро: банк вопросов и тесты',
  'pay.view': 'Метро: табель и зарплата',
  'site.structure': 'Структура разделов сайта',
  'football.handbook': 'Футбол: справочник позиции',
  'loyalty.manage': 'Футбол: система лояльности (все)',
};

// ===== публичные настройки (нужны до входа: название, фон экрана входа) =====
export const settingsPublic = new Hono();
// Источники фото (photo_credits) обычным пользователям не показываются: они есть только в админке (GET /api/admin/settings) и в данных.
settingsPublic.get('/', async (c) => jsonEtag(c, await cached(c, 'settings', async () => { const s = await readSettings(c); if (s.site) delete s.site.photo_credits; for (const k of PRIVATE_KEYS) delete s[k]; return s; }), { maxAge: 30 }));

export const SETTING_KEYS = ['barank_notes', 'site', 'images', 'tiles', 'metro_blocks', 'photo_library', 'holidays', 'review',
  'home', 'texts', 'favicon', 'search', 'pay', 'work_calendar', 'shift_types', 'forecast', 'loyalty', 'fb_tabs', 'wallpapers', 'nav', 'music', 'layouts', 'metro_about', 'metro_safety', 'footer', 'pay_params', 'ai_limits'];
// закрытые ключи: не отдаются в публичных настройках (у них свои эндпоинты с проверкой прав)
export const PRIVATE_KEYS = ['pay', 'loyalty', 'photo_library', 'metro_about', 'metro_safety', 'barank_notes']; // справочники метро — только после входа (GET /api/metro/info/:key)
// поля с медиа в новых настройках: *_media_id → *_url (публичные ссылки)
const MEDIA_KEYS = ['home', 'favicon', 'wallpapers', 'nav', 'music', 'metro_about'];
const mediaFieldIds = (v, out = []) => { if (Array.isArray(v)) v.forEach((x) => mediaFieldIds(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (/(^|_)media_id$/.test(k) && Number(x) > 0) out.push(Number(x)); else if (x && typeof x === 'object') mediaFieldIds(x, out); } return out; };
const mediaFieldUrls = (v, url) => { if (Array.isArray(v)) v.forEach((x) => mediaFieldUrls(x, url)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (/(^|_)media_id$/.test(k)) v[k.replace(/media_id$/, 'url')] = url(x); else if (x && typeof x === 'object') mediaFieldUrls(x, url); } };
export async function readSettings(c) {
  const { results } = await c.env.DB.prepare('SELECT key, value FROM settings').all();
  const s = Object.fromEntries(results.map((r) => [r.key, J(r.value, {})]));
  delete s.email;
  if (!Array.isArray(s.metro_blocks)) s.metro_blocks = [];
  const blocks = s.metro_blocks.filter((b) => b && b.enabled !== false);
  const hol = Array.isArray(s.holidays?.themes) ? s.holidays.themes : [];
  const ids = [...Object.values(s.images || {}), ...Object.values(s.tiles || {}).flat().map((t) => t.image), ...s.metro_blocks.map((b) => b.media_id),
    ...hol.flatMap((t) => Object.values(t.images || {})), ...hol.flatMap((t) => mediaFieldIds(t)), ...MEDIA_KEYS.flatMap((k) => mediaFieldIds(s[k] || {}))].filter((x) => Number(x) > 0).map(Number);
  const rows = new Map();
  if (ids.length) {
    const { results: ms } = await c.env.DB.prepare('SELECT id, storage_key, visibility FROM media WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...new Set(ids)])).all();
    for (const m of ms) rows.set(m.id, await mediaHref(c, m));
  }
  const url = (id) => rows.get(Number(id)) || null;
  s.image_urls = Object.fromEntries(Object.entries(s.images || {}).map(([k, v]) => [k, url(v)]));
  for (const group of Object.values(s.tiles || {})) if (Array.isArray(group)) for (const t of group) t.image_url = t.use_image ? url(t.image) : null; // T25: по умолчанию — цветной значок, картинка только если включена явно
  s.metro_blocks = s.metro_blocks.map((b) => ({ ...b, media_url: url(b.media_id) }));
  s.metro_blocks_active = blocks.length;
  for (const th of hol) { th.image_urls = Object.fromEntries(Object.entries(th.images || {}).map(([k, v]) => [k, url(v)])); mediaFieldUrls(th, url); }
  for (const k of MEDIA_KEYS) if (s[k]) mediaFieldUrls(s[k], url);
  delete s.photo_library;
  return s;
}

// Полные настройки для админки (включая источники фото и библиотеку фото)


export const adminRoutes = new Hono();
adminRoutes.use('*', requireAuth());

adminRoutes.get('/settings', requirePerm('admin.design'), async (c) => {
  const [s, raw] = await Promise.all([readSettings(c), c.env.DB.prepare("SELECT value FROM settings WHERE key='photo_library'").first()]);
  return c.json({ ...s, photo_library: J(raw?.value, []) });
});
adminRoutes.put('/settings/:key', requirePerm('admin.design'), async (c) => {
  const key = c.req.param('key');
  if (!SETTING_KEYS.includes(key)) return c.json({ error: 'Неизвестная настройка' }, 400);
  const value = await c.req.json();
  if (OWNER_ONLY_SETTINGS.includes(key) && !c.get('user')?.is_owner) return c.json({ error: key === 'pay_params' ? 'Параметры расчёта зарплаты меняет только главный администратор' : 'Праздничные даты меняет только главный администратор' }, 403);
  { const bad = validateSetting(key, value); if (bad) return c.json({ error: bad }, 400); }
  if (key === 'holidays') { const err = holidayConflicts(value); if (err) return c.json({ error: err }, 400); }
  if (key === 'images' || key === 'tiles' || key === 'metro_blocks' || key === 'holidays') await makeReferencedPublic(c.env, key === 'holidays' ? (value.themes || []).map((t) => t.images || {}) : value);
  if (MEDIA_KEYS.includes(key) || key === 'holidays') { const ids = mediaFieldIds(value); if (ids.length) await makeReferencedPublic(c.env, ids); }
  await saveSetting(c, key, value);
  return c.json(await readSettings(c)); // свежие данные в ответ владельцу; версия контента поднимется после ответа (cache.js)
});

/** Запись настройки с историей: прежнее значение уходит в settings_history (хранится 10 последних версий). Пишется только при изменении. */
export async function saveSetting(c, key, value) {
  const v = JSON.stringify(value), uid = c.get('user')?.id || null;
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO settings_history (key, value, saved_by) SELECT key, value, ? FROM settings WHERE key=? AND value IS NOT ?').bind(uid, key, v),
    c.env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE settings.value IS NOT excluded.value').bind(key, v),
    c.env.DB.prepare('DELETE FROM settings_history WHERE key=? AND id <= (SELECT id FROM settings_history WHERE key=? ORDER BY id DESC LIMIT 1 OFFSET 10)').bind(key, key),
  ]);
}
adminRoutes.get('/settings/:key/history', requirePerm('admin.design'), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT h.id, h.saved_at, u.full_name saved_by_name, length(h.value) size FROM settings_history h LEFT JOIN users u ON u.id=h.saved_by WHERE h.key=? ORDER BY h.id DESC LIMIT 10').bind(c.req.param('key')).all();
  return c.json({ items: results });
});
adminRoutes.post('/settings/:key/restore/:id', requirePerm('admin.design'), async (c) => {
  const key = c.req.param('key');
  if (OWNER_ONLY_SETTINGS.includes(key) && !c.get('user')?.is_owner) return c.json({ error: 'Эту настройку меняет только главный администратор' }, 403);
  if (!SETTING_KEYS.includes(key)) return c.json({ error: 'Неизвестная настройка' }, 400);
  const h = await c.env.DB.prepare('SELECT value FROM settings_history WHERE id=? AND key=?').bind(Number(c.req.param('id')), key).first();
  if (!h) return c.json({ error: 'Версия не найдена' }, 404);
  await saveSetting(c, key, J(h.value, {}));
  return c.json(await readSettings(c));
});

adminRoutes.post('/cache/bump', requirePerm('admin.design', 'admin.users', 'metro.edit', 'football.edit'), async (c) => c.json({ version: await bumpVersion(c.env) }));

async function makeReferencedPublic(env, value) {
  // изображения оформления видны до входа, поэтому делаем их публичными
  const ids = [];
  const walk = (v) => { if (Number.isInteger(v)) ids.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { for (const k of ['image', 'media_id']) if (Number.isInteger(v[k])) ids.push(v[k]); if (!('image' in v) && !('media_id' in v)) Object.values(v).forEach(walk); } };
  walk(value);
  // одним оператором (раньше — по оператору на картинку). Видео/аудио оформления тоже публичные: они видны до входа и на главной.
  if (ids.length) await env.DB.prepare("UPDATE media SET visibility='public' WHERE id IN (SELECT value FROM json_each(?)) AND kind IN ('image','video','file') AND IFNULL(section,'') NOT IN ('avatar') AND visibility IS NOT 'public'").bind(JSON.stringify(ids)).run();
}

// ===== роли и права =====
adminRoutes.get('/roles', async (c) => {
  // общий справочник — в кэше, пересчитывается при изменении (одним пакетом)
  const roles = await cached(c, 'roles', async () => {
    const [rr, pr] = await c.env.DB.batch([c.env.DB.prepare('SELECT id, section, code, title, system FROM roles ORDER BY section, id'), c.env.DB.prepare('SELECT role_id, perm FROM role_permissions')]);
    return rr.results.map((r) => ({ ...r, perms: pr.results.filter((p) => p.role_id === r.id).map((p) => p.perm) }));
  });
  return jsonEtag(c, { roles, permissions: PERMISSIONS }, { maxAge: 30 });
});
adminRoutes.post('/roles', requirePerm('admin.users'), async (c) => {
  const { section, title, perms = [] } = await c.req.json();
  const code = 'custom_' + Date.now();
  const r = await c.env.DB.prepare('INSERT INTO roles (section, code, title) VALUES (?,?,?) RETURNING *').bind(section, code, title).first();
  await setPerms(c.env, r.id, perms);
  return c.json({ role: r });
});
adminRoutes.put('/roles/:id', requirePerm('admin.users'), async (c) => {
  const id = Number(c.req.param('id'));
  const { title, perms } = await c.req.json();
  const role = await c.env.DB.prepare('SELECT * FROM roles WHERE id=?').bind(id).first();
  if (role?.code === 'owner') return c.json({ error: 'Роль главного администратора не редактируется' }, 400);
  if (title) await c.env.DB.prepare('UPDATE roles SET title=? WHERE id=?').bind(title, id).run();
  if (perms) await setPerms(c.env, id, perms.filter((p) => p !== '*'));
  return c.json({ ok: true });
});
adminRoutes.delete('/roles/:id', requirePerm('admin.users'), async (c) => {
  await c.env.DB.prepare('DELETE FROM roles WHERE id=? AND system=0').bind(Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});
async function setPerms(env, roleId, perms) {
  // разница: удаляются только снятые права, добавляются только новые
  const list = JSON.stringify([...new Set(perms)].filter((p) => PERMISSIONS[p]));
  await env.DB.batch([env.DB.prepare('DELETE FROM role_permissions WHERE role_id=? AND perm NOT IN (SELECT value FROM json_each(?))').bind(roleId, list),
    env.DB.prepare('INSERT OR IGNORE INTO role_permissions (role_id, perm) SELECT ?, value FROM json_each(?)').bind(roleId, list)]);
}

// ===== пользователи =====
adminRoutes.get('/users', requirePerm('admin.users', 'football.assign'), async (c) => {
  const q = `%${c.req.query('q') || ''}%`;
  if (c.req.query('lite')) { // для выпадающих списков (назначения): без ролей, до 1000 строк
    const { results } = await c.env.DB.prepare("SELECT id, login, phone, full_name FROM users WHERE active=1 AND (full_name LIKE ? OR login LIKE ? OR IFNULL(phone,'') LIKE ?) ORDER BY full_name LIMIT 1000").bind(q, q, q).all();
    return c.json({ users: results });
  }
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 50, 1), 200), offset = Math.max(Number(c.req.query('offset')) || 0, 0);
  const where = "WHERE full_name LIKE ? OR login LIKE ? OR IFNULL(phone,'') LIKE ?";
  const [ul, cn] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT id, login, phone, email, full_name, birth_date, is_owner, active, account_expires_at, created_at FROM users ${where} ORDER BY full_name LIMIT ? OFFSET ?`).bind(q, q, q, limit, offset),
    c.env.DB.prepare(`SELECT COUNT(*) n FROM users ${where}`).bind(q, q, q),
  ]);
  const users = ul.results;
  // роли — только для показанной страницы
  const { results: ur } = await c.env.DB.prepare('SELECT ur.user_id, ur.role_id, ur.expires_at, r.title, r.section FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(users.map((u) => u.id))).all();
  for (const u of users) u.roles = ur.filter((x) => x.user_id === u.id);
  return c.json({ users, total: cn.results[0].n, limit, offset });
});

adminRoutes.get('/users/:id', requirePerm('admin.users'), async (c) => {
  const id = Number(c.req.param('id'));
  // карточка, роли, назначения и попытки — одним пакетом (раньше — 4 обращения к D1)
  const [ur, rr, ar, tr] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, login, phone, email, full_name, birth_date, is_owner, active, account_expires_at, first_name, position, org, city, about, avatar_media_id, created_at FROM users WHERE id=?').bind(id),
    c.env.DB.prepare('SELECT ur.role_id, ur.expires_at, r.title, r.section FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?').bind(id),
    c.env.DB.prepare('SELECT a.id, a.match_id, a.position_id, a.role, a.starts_at, a.ends_at, m.title match_title, p.title position_title FROM assignments a JOIN matches m ON m.id=a.match_id JOIN positions p ON p.id=a.position_id WHERE a.user_id=? ORDER BY a.starts_at DESC').bind(id),
    c.env.DB.prepare('SELECT id, title, section, status, score, max_score, started_at, submitted_at FROM attempts WHERE user_id=? ORDER BY id DESC LIMIT 200').bind(id),
  ]);
  const u = ur.results[0];
  if (!u) return c.json({ error: 'Не найден' }, 404);
  return c.json({ user: { ...u, roles: rr.results, assignments: ar.results, attempts: tr.results } });
});

async function validateUser(env, body, id = null) {
  const phone = body.phone ? normPhone(body.phone) : null;
  if (body.phone && !phone) return 'Телефон должен быть российским номером, например +7 900 000-00-00';
  if (!String(body.full_name || '').trim()) return 'Укажите ФИО';
  const login = String(body.login || phone || '').trim();
  if (!login) return 'Укажите логин или телефон';
  const dup = await env.DB.prepare('SELECT id FROM users WHERE (login=? COLLATE NOCASE OR (phone IS NOT NULL AND phone=?) OR (email IS NOT NULL AND email=? COLLATE NOCASE)) AND id IS NOT ?')
    .bind(login, phone, (body.email || '').toLowerCase() || null, id).first();
  if (dup) return 'Логин, телефон или почта уже заняты другим пользователем';
  return null;
}

adminRoutes.post('/users', requirePerm('admin.users', 'football.assign'), async (c) => {
  const me = c.get('user');
  const b = await c.req.json();
  const err = await validateUser(c.env, b); if (err) return c.json({ error: err }, 400);
  const phone = b.phone ? normPhone(b.phone) : null;
  if (b.password) { const pe = passwordProblem(b.password); if (pe) return c.json({ error: pe }, 400); }
  const password = b.password || generatePassword();
  const r = await c.env.DB.prepare(
    `INSERT INTO users (login, phone, email, full_name, birth_date, password_hash, is_owner, account_expires_at, must_change_password)
     VALUES (?,?,?,?,?,?,?,?,1) RETURNING id`)
    .bind(String(b.login || phone).trim(), phone, b.email ? b.email.toLowerCase() : null, b.full_name.trim(), b.birth_date || null,
      await hashPassword(password), me.is_owner && b.is_owner ? 1 : 0, b.account_expires_at || null).first();
  if (can(me, 'admin.users')) await setUserRoles(c.env, r.id, b.roles || []);
  await audit(c, 'user.create', { id: r.id });
  return c.json({ id: r.id, initial_password: password, note: 'Передайте пароль сотруднику лично. Он не хранится в открытом виде и больше не будет показан.' });
});

adminRoutes.put('/users/:id', requirePerm('admin.users'), async (c) => {
  const me = c.get('user');
  const id = Number(c.req.param('id'));
  const b = await c.req.json();
  const err = await validateUser(c.env, b, id); if (err) return c.json({ error: err }, 400);
  const target = await c.env.DB.prepare('SELECT is_owner FROM users WHERE id=?').bind(id).first();
  if (target?.is_owner && !me.is_owner) return c.json({ error: 'Главного администратора может менять только он сам' }, 403);
  const phone = b.phone ? normPhone(b.phone) : null;
  const r = await c.env.DB.prepare(`UPDATE users SET login=?1, phone=?2, email=?3, full_name=?4, birth_date=?5, active=?6, account_expires_at=?7, updated_at=?8 WHERE id=?9
    AND (login IS NOT ?1 OR phone IS NOT ?2 OR email IS NOT ?3 OR full_name IS NOT ?4 OR birth_date IS NOT ?5 OR active IS NOT ?6 OR account_expires_at IS NOT ?7)`)
    .bind(String(b.login || phone).trim(), phone, b.email ? b.email.toLowerCase() : null, b.full_name.trim(), b.birth_date || null, b.active === false ? 0 : 1, b.account_expires_at || null, nowIso(), id).run();
  const rc = b.roles ? await setUserRoles(c.env, id, b.roles) : 0;
  if (r.meta?.changes || rc) await audit(c, 'user.update', { id }); // журнал — только при реальном изменении // журнал — только при реальном изменении
  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/reset-password', requirePerm('admin.users'), async (c) => {
  const id = Number(c.req.param('id'));
  const target = await c.env.DB.prepare('SELECT is_owner FROM users WHERE id=?').bind(id).first();
  if (target?.is_owner && !c.get('user').is_owner) return c.json({ error: 'Недостаточно прав' }, 403);
  const password = generateStrongPassword();
  const now = nowIso();
  await c.env.DB.prepare('UPDATE users SET password_hash=?, must_change_password=1, sessions_valid_after=?, updated_at=? WHERE id=?').bind(await hashPassword(password), now, now, id).run();
  forgetUser(id);
  await audit(c, 'user.reset_password', { id });
  return c.json({ initial_password: password });
});

// ===== Запросы на сброс пароля (вместо почты): видит и обрабатывает ТОЛЬКО главный администратор (is_owner) =====
const ownerOnly = async (c, next) => {
  if (!c.get('user')?.is_owner) return c.json({ error: 'Только главный администратор' }, 403);
  await next();
};
adminRoutes.get('/password-requests/count', ownerOnly, async (c) => {
  const r = await c.env.DB.prepare("SELECT (SELECT COUNT(*) FROM access_requests WHERE status='open') + (SELECT COUNT(*) FROM password_reset_requests WHERE status='open') n").first();
  return c.json({ open: r?.n || 0 });
});
// Заявки: новые (access_requests: логин или телефон, совпадение может отсутствовать) + прежние (password_reset_requests, id с префиксом «p»)
adminRoutes.get('/password-requests', ownerOnly, async (c) => {
  const a = "'a' || r.id id, r.identifier, r.kind, r.user_id, r.status, r.created_at, r.resolved_at, u.login, u.full_name, u.phone, u.active, u.is_owner";
  const p = "'p' || r.id id, r.login identifier, 'login' kind, r.user_id, r.status, r.created_at, r.resolved_at, u.login, u.full_name, u.phone, u.active, u.is_owner";
  const [o1, o2, h1, h2] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${a} FROM access_requests r LEFT JOIN users u ON u.id=r.user_id WHERE r.status='open' ORDER BY r.created_at LIMIT 200`),
    c.env.DB.prepare(`SELECT ${p} FROM password_reset_requests r JOIN users u ON u.id=r.user_id WHERE r.status='open' ORDER BY r.created_at LIMIT 200`),
    c.env.DB.prepare(`SELECT ${a} FROM access_requests r LEFT JOIN users u ON u.id=r.user_id WHERE r.status<>'open' ORDER BY r.resolved_at DESC LIMIT 20`),
    c.env.DB.prepare(`SELECT ${p} FROM password_reset_requests r JOIN users u ON u.id=r.user_id WHERE r.status<>'open' ORDER BY r.resolved_at DESC LIMIT 20`),
  ]);
  const byCreated = (x, y) => String(x.created_at).localeCompare(String(y.created_at));
  const byResolved = (x, y) => String(y.resolved_at).localeCompare(String(x.resolved_at));
  return c.json({ open: [...o1.results, ...o2.results].sort(byCreated), recent: [...h1.results, ...h2.results].sort(byResolved).slice(0, 20) });
});
const reqRef = (raw) => { const m = /^([ap]?)(\d+)$/.exec(String(raw)); if (!m) return null; return { table: m[1] === 'p' ? 'password_reset_requests' : 'access_requests', id: Number(m[2]) }; };
// Предложить надёжный временный пароль (ничего не сохраняет)
adminRoutes.post('/password-requests/generate', ownerOnly, (c) => c.json({ password: generateStrongPassword() }));
// Запуск восстановления после проверки личности: временный пароль совпавшей (или выбранной вручную) учётной записи, заявка закрывается
adminRoutes.post('/password-requests/:id/resolve', ownerOnly, async (c) => {
  const me = c.get('user');
  const ref = reqRef(c.req.param('id'));
  if (!ref) return c.json({ error: 'Неверный номер заявки' }, 400);
  const b = await c.req.json().catch(() => ({}));
  const req = await c.env.DB.prepare(`SELECT id, user_id FROM ${ref.table} WHERE id=? AND status='open'`).bind(ref.id).first();
  if (!req) return c.json({ error: 'Запрос не найден или уже обработан' }, 404);
  const uid = req.user_id || (ref.table === 'access_requests' && Number(b.user_id)) || null;
  if (!uid) return c.json({ error: 'Учётная запись не найдена. Выберите пользователя или закройте заявку.' }, 400);
  const target = await c.env.DB.prepare('SELECT id, login, full_name, is_owner FROM users WHERE id=?').bind(uid).first();
  if (!target || target.is_owner) return c.json({ error: 'Для этой учётной записи пароль так не задаётся' }, 400);
  if (b.password) { const pe = passwordProblem(b.password); if (pe) return c.json({ error: pe }, 400); }
  const password = b.password || generateStrongPassword();
  const now = nowIso();
  // Пароль временный: пользователь обязан сменить его при входе (must_change_password). Старые сессии аннулируются (sessions_valid_after).
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash=?, must_change_password=1, sessions_valid_after=?, updated_at=? WHERE id=?').bind(await hashPassword(password), now, now, target.id),
    c.env.DB.prepare(`UPDATE ${ref.table} SET status='done', resolved_at=?, resolved_by=?${ref.table === 'access_requests' ? ', user_id=?' : ''} WHERE id=? AND status='open'`).bind(...(ref.table === 'access_requests' ? [now, me.id, target.id, ref.id] : [now, me.id, ref.id])),
    c.env.DB.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (?,?,?)').bind(me.id, 'user.reset_password_request', JSON.stringify({ id: target.id, request: String(c.req.param('id')), at: now })),
  ]);
  forgetUser(target.id);
  return c.json({ initial_password: password, login: target.login, full_name: target.full_name, note: 'Передайте пароль человеку лично. Он больше не будет показан; при входе потребуется сменить пароль.' });
});
adminRoutes.post('/password-requests/:id/dismiss', ownerOnly, async (c) => {
  const ref = reqRef(c.req.param('id'));
  if (!ref) return c.json({ error: 'Неверный номер заявки' }, 400);
  const r = await c.env.DB.prepare(`UPDATE ${ref.table} SET status='dismissed', resolved_at=?, resolved_by=? WHERE id=? AND status='open'`).bind(nowIso(), c.get('user').id, ref.id).run();
  if (!r.meta?.changes) return c.json({ error: 'Запрос не найден или уже обработан' }, 404);
  return c.json({ ok: true });
});

// Удаление учётной записи (только главный администратор; себя и других главных администраторов удалить нельзя).
adminRoutes.delete('/users/:id', requirePerm('admin.users'), async (c) => {
  const me = c.get('user');
  const id = Number(c.req.param('id'));
  if (!me.is_owner) return c.json({ error: 'Удалять учётные записи может только главный администратор' }, 403);
  const t = await c.env.DB.prepare('SELECT id, is_owner, full_name, login FROM users WHERE id=?').bind(id).first();
  if (!t) return c.json({ ok: true });
  if (t.is_owner || t.id === me.id) return c.json({ error: 'Эту учётную запись удалить нельзя' }, 400);
  const { results: av } = await c.env.DB.prepare("SELECT storage_key FROM media WHERE section='avatar' AND created_by=?").bind(id).all();
  // T25: большие каскады (попытки → ответы) после нагрузочного теста D1 иногда завершает, но отвечает ошибкой/таймаутом.
  // Проверяем факт: если запись уже удалена — это успех, иначе отдаём понятную ошибку.
  try { await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM attempt_items WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id=?)').bind(id),
    c.env.DB.prepare("DELETE FROM media WHERE section='avatar' AND created_by=?").bind(id),
    c.env.DB.prepare('UPDATE media SET created_by=NULL WHERE created_by=?').bind(id),
    c.env.DB.prepare('UPDATE attempt_items SET reviewed_by=NULL WHERE reviewed_by=?').bind(id),
    c.env.DB.prepare('DELETE FROM users WHERE id=?').bind(id),
    c.env.DB.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (?,?,?)').bind(me.id, 'user.delete', JSON.stringify({ id, login: t.login, at: nowIso() })),
  ]); } catch (e) {
    console.error('user.delete', id, String(e?.message || e));
    const still = await c.env.DB.prepare('SELECT 1 FROM users WHERE id=?').bind(id).first().catch(() => 1);
    if (still) return c.json({ error: 'Не удалось удалить учётную запись (база ответила ошибкой). Повторите через минуту.' }, 503);
  }
  for (const a of av) { try { await c.env.KV.delete(String(a.storage_key).replace(/^kv:/, '')); } catch (e) { console.error('user.delete kv', String(e?.message || e)); } }
  return c.json({ ok: true });
});

async function setUserRoles(env, userId, roles) {
  // разница: снятые роли удаляются, новые добавляются, у оставшихся пишется только изменившийся срок
  const stmts = [env.DB.prepare('DELETE FROM user_roles WHERE user_id=? AND role_id NOT IN (SELECT value FROM json_each(?))').bind(userId, JSON.stringify(roles.map((r) => Number(r.role_id))))];
  for (const r of roles) stmts.push(env.DB.prepare(`INSERT INTO user_roles (user_id, role_id, expires_at) SELECT ?, id, ? FROM roles WHERE id=? AND code!='owner'
    ON CONFLICT(user_id, role_id) DO UPDATE SET expires_at=excluded.expires_at WHERE user_roles.expires_at IS NOT excluded.expires_at`).bind(userId, r.expires_at || null, r.role_id));
  const res = await env.DB.batch(stmts);
  return res.reduce((s, x) => s + (x.meta?.changes || 0), 0);
}

adminRoutes.get('/audit', requirePerm('admin.users'), async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 50, 1), 200), offset = Math.max(Number(c.req.query('offset')) || 0, 0);
  const [l, n] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT a.*, u.full_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ? OFFSET ?').bind(limit, offset),
    c.env.DB.prepare('SELECT COUNT(*) n FROM audit_log'),
  ]);
  return c.json({ items: l.results, total: n.results[0].n, limit, offset });
});

export async function audit(c, action, details) {
  await c.env.DB.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (?,?,?)').bind(c.get('user')?.id ?? null, action, JSON.stringify(details)).run();
}
