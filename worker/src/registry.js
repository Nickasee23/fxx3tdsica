// Единый реестр плиток и разделов. Начальные значения — в registry-defaults.js (код); правки владельца и новые плитки — в D1 (ui_tiles),
// история правок — ui_tiles_history (откат любой плитки). Общий кэш по версии контента (cached): личного в нём нет, права применяются поверх.
import { Hono } from 'hono';
import { requireAuth, requirePerm, can } from './auth.js';
import { cached, jsonEtag } from './cache.js';
import { mediaHref } from './media.js';
import { REGISTRY_DEFAULTS, DEFAULT_BY_ID, GROUPS, REGISTRY_CODE } from './registry-defaults.js';
import { nowIso, randomToken, J } from './util.js';

const GROUP_IDS = GROUPS.map((g) => g.id);
const FIELDS = ['title', 'caption', 'icon', 'icon_color', 'icon_bg', 'image_media_id', 'to_path', 'items', 'body', 'sort', 'visible', 'owner_only', 'roles'];
const COLS = ['id', 'grp', 'custom', ...FIELDS, 'deleted_at', 'updated_by', 'updated_at'];
const rowFields = (r) => Object.fromEntries(COLS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));

/** Слияние: код (по умолчанию) ← прежние «Плитки» из Оформления (только то, что они реально меняли) ← правки владельца из D1 */
export function mergeTile(def, legacy, row) {
  const t = {
    id: def?.id || row.id, group: def?.group || row.grp, sub: def?.sub || null, key: def?.key || row?.id?.split('/').slice(1).join('/'),
    title: def?.title || '', caption: def?.caption || '', icon: def?.icon || 'tb:folder', icon_color: null, icon_bg: null, image_media_id: null,
    to: def?.to || null, items: def?.items || [], body: '', sort: def?.sort ?? 9999, visible: true,
    owner_only: !!def?.owner_only, roles: [], gate: def?.gate || 'any', page: !!def?.page, protect: !!def?.protect,
    builtin: !!def, custom: !def, deleted: false, edited: false,
  };
  if (legacy) { // прежние плитки Оформления: название, значок, видимость
    if (legacy.title) t.title = legacy.title;
    if (legacy.icon) t.icon = legacy.icon;
    if (legacy.visible === false) t.visible = false;
  }
  if (row) {
    t.edited = true;
    if (row.title != null) t.title = row.title;
    if (row.caption != null) t.caption = row.caption;
    if (row.icon != null) t.icon = row.icon;
    if (row.icon_color != null) t.icon_color = row.icon_color || null;
    if (row.icon_bg != null) t.icon_bg = row.icon_bg || null;
    if (row.image_media_id != null) t.image_media_id = row.image_media_id || null;
    if (row.to_path != null) t.to = row.to_path || t.to;
    if (row.items != null) t.items = J(row.items, []);
    if (row.body != null) t.body = row.body;
    if (row.sort != null) t.sort = row.sort;
    if (row.visible != null) t.visible = !!row.visible;
    if (row.owner_only != null) t.owner_only = !!row.owner_only;
    if (row.roles != null) t.roles = J(row.roles, []);
    t.deleted = !!row.deleted_at;
    t.deleted_at = row.deleted_at || null;
    t.updated_at = row.updated_at || null;
  }
  if (t.custom) { t.gate = 'any'; if (!t.to) t.to = '/p/' + String(t.id).replace(/^custom\//, ''); }
  return t;
}

/** Все плитки с правками (без личных фильтров). Картинки — публичными ссылками. */
export async function loadAll(c, { fresh = false } = {}) {
  const run = fresh ? (_c, _k, fn) => fn() : cached; // для админки — всегда свежие данные (после сохранения не ждать обновления кэша)
  return run(c, 'registry:all:' + REGISTRY_CODE, async () => {
    const [rows, legacyRow] = await Promise.all([
      c.env.DB.prepare('SELECT * FROM ui_tiles').all(),
      c.env.DB.prepare("SELECT value FROM settings WHERE key='tiles'").first(),
    ]);
    const legacy = J(legacyRow?.value, {});
    const legacyOf = (d) => {
      if (!d) return null;
      const list = d.group === 'metro' || d.group === 'football' ? legacy[d.group] : d.id === 'home/metro' ? legacy.home : null;
      return Array.isArray(list) ? list.find((x) => x.id === (d.id === 'home/metro' ? 'metro' : d.key)) : null;
    };
    const byId = new Map(rows.results.map((r) => [r.id, r]));
    const out = REGISTRY_DEFAULTS.map((d) => mergeTile(DEFAULT_BY_ID[d.id], legacyOf(d), byId.get(d.id)));
    for (const r of rows.results) if (!DEFAULT_BY_ID[r.id] && r.custom) out.push(mergeTile(null, null, r));
    const ids = [...new Set(out.map((t) => t.image_media_id).filter(Boolean))];
    const urls = new Map();
    if (ids.length) {
      const { results } = await c.env.DB.prepare('SELECT id, storage_key, visibility FROM media WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all();
      for (const m of results) if (m.visibility === 'public') urls.set(m.id, await mediaHref(c, m));
    }
    for (const t of out) t.image_url = urls.get(t.image_media_id) || null;
    return out.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
  });
}

/** Может ли пользователь видеть плитку по правилам СЕРВЕРА (владелец-только и роли); «по умолчанию» (gate) проверяет сайт */
export function allowed(u, t) {
  if (u.is_owner) return true;
  if (t.owner_only) return false;
  if (t.roles.length) return (u.roles || []).some((r) => t.roles.includes(r.id));
  return true;
}
const slim = (t) => ({ id: t.id, group: t.group, sub: t.sub, key: t.key, title: t.title, caption: t.caption, icon: t.icon, icon_color: t.icon_color, icon_bg: t.icon_bg, image_url: t.image_url, to: t.to, items: t.items, sort: t.sort, gate: t.gate, page: t.page, custom: t.custom, owner_only: t.owner_only });

export const registryRoutes = new Hono();
registryRoutes.use('*', requireAuth());
registryRoutes.get('/', async (c) => {
  const u = c.get('user');
  const all = await loadAll(c);
  return jsonEtag(c, { tiles: all.filter((t) => !t.deleted && t.visible && allowed(u, t)).map(slim) }, { maxAge: 15 });
});
// Текст страницы раздела (Markdown), который владелец написал в админке. Закрытые плитки — 404.
registryRoutes.get('/page', async (c) => {
  const u = c.get('user');
  const t = (await loadAll(c)).find((x) => x.id === c.req.query('id'));
  if (!t || t.deleted || !allowed(u, t)) return c.json({ error: 'Не найдено' }, 404);
  return c.json({ id: t.id, title: t.title, caption: t.caption, body: t.body || '' });
});

// ===== админка =====
export const registryAdmin = new Hono();
registryAdmin.use('*', requireAuth());
registryAdmin.use('*', requirePerm('admin.design'));

registryAdmin.get('/', async (c) => {
  const u = c.get('user');
  const [all, roles] = await Promise.all([loadAll(c, { fresh: true }), c.env.DB.prepare('SELECT id, section, code, title FROM roles ORDER BY section, title').all()]);
  return c.json({ groups: GROUPS, tiles: all.filter((t) => u.is_owner || !t.owner_only), roles: roles.results });
});

const err = (c, m, s = 400) => c.json({ error: m }, s);
/** Проверка и нормализация правки. Возвращает { patch } или { error } */
export function validatePatch(b, { custom }) {
  const p = {};
  const str = (k, max, req) => { if (!(k in b)) return; const v = b[k] == null ? null : String(b[k]).trim(); if (v == null) { p[k] = null; return; } if (req && !v) throw new Error('Название не может быть пустым'); if (v.length > max) throw new Error(`Слишком длинно (максимум ${max} знаков)`); p[k] = v; };
  try {
    str('title', 80, true); str('caption', 120); str('body', 20000);
    if ('icon' in b) { const v = b.icon == null ? null : String(b.icon).trim(); if (v != null && !/^[\w:.-]{1,60}$/.test(v)) throw new Error('Значок указан неверно'); p.icon = v; }
    for (const k of ['icon_color', 'icon_bg']) if (k in b) { const v = b[k] == null ? null : String(b[k]).trim(); if (v && !/^#[0-9a-fA-F]{6}$/.test(v)) throw new Error('Цвет в формате #rrggbb'); p[k] = v; }
    if ('image_media_id' in b) { const v = b.image_media_id == null || b.image_media_id === '' ? null : Number(b.image_media_id); if (v != null && !(Number.isInteger(v) && v > 0)) throw new Error('Картинка указана неверно'); p.image_media_id = v; }
    if ('to_path' in b || 'to' in b) {
      const v = String((b.to_path ?? b.to) ?? '').trim();
      if (v && !(/^\/[\w\-./:?=&%]{0,200}$/.test(v) || /^https:\/\/[^\s<>"']{4,300}$/.test(v))) throw new Error('Адрес: внутренний (/metro/...) или ссылка https://…');
      p.to_path = v || null;
    }
    if ('items' in b) { if (b.items != null && (!Array.isArray(b.items) || b.items.length > 8)) throw new Error('Пунктов карточки не больше 8'); p.items = b.items == null ? null : JSON.stringify(b.items.map((x) => String(x).trim().slice(0, 60)).filter(Boolean)); }
    if ('sort' in b) { const v = b.sort == null ? null : Number(b.sort); if (v != null && !Number.isFinite(v)) throw new Error('Порядок — число'); p.sort = v; }
    for (const k of ['visible', 'owner_only']) if (k in b) p[k] = b[k] == null ? null : b[k] ? 1 : 0;
    if ('roles' in b) { if (b.roles != null && (!Array.isArray(b.roles) || b.roles.length > 50 || b.roles.some((x) => !Number.isInteger(x)))) throw new Error('Роли указаны неверно'); p.roles = b.roles == null ? null : JSON.stringify(b.roles); }
  } catch (e) { return { error: e.message }; }
  if (custom && 'title' in p && !p.title) return { error: 'Название не может быть пустым' };
  return { patch: p };
}

async function snapshot(c, id, action) {
  const row = await c.env.DB.prepare('SELECT * FROM ui_tiles WHERE id=?').bind(id).first();
  const uid = c.get('user')?.id || null;
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO ui_tiles_history (tile_id, snapshot, action, saved_by) VALUES (?,?,?,?)').bind(id, JSON.stringify(row ? rowFields(row) : { __none: 1 }), action, uid),
    c.env.DB.prepare('DELETE FROM ui_tiles_history WHERE tile_id=? AND id <= (SELECT id FROM ui_tiles_history WHERE tile_id=? ORDER BY id DESC LIMIT 1 OFFSET 20)').bind(id, id),
  ]);
}
const publicMedia = (c, id) => id && c.env.DB.prepare("UPDATE media SET visibility='public' WHERE id=? AND kind='image' AND visibility IS NOT 'public'").bind(id).run();
async function checkTarget(c, id, patch) {
  const u = c.get('user');
  const base = DEFAULT_BY_ID[id];
  const cur = (await loadAll(c, { fresh: true })).find((t) => t.id === id);
  if (!cur && !base) return 'Такой плитки нет';
  if ((cur?.owner_only || base?.owner_only) && !u.is_owner) return 'Эту плитку меняет только главный администратор';
  if (('owner_only' in patch || 'roles' in patch) && !u.is_owner && !can(u, '*')) return 'Доступ по ролям меняет главный администратор';
  if ((base?.protect || cur?.protect) && (patch.visible === 0 || patch.owner_only === 1 || (patch.roles && patch.roles !== '[]'))) return 'Эту плитку нельзя скрыть или закрыть: через неё вы попадаете в администрирование';
  if (patch.image_media_id) {
    const m = await c.env.DB.prepare('SELECT kind FROM media WHERE id=?').bind(patch.image_media_id).first();
    if (!m || m.kind !== 'image') return 'Картинка не найдена в медиатеке';
  }
  if (patch.roles) { const ids = J(patch.roles, []); if (ids.length) { const n = (await c.env.DB.prepare('SELECT COUNT(*) n FROM roles WHERE id IN (SELECT value FROM json_each(?))').bind(patch.roles).first()).n; if (n !== new Set(ids).size) return 'Роль не найдена'; } }
  return null;
}
async function upsert(c, id, grp, custom, patch) {
  const keys = Object.keys(patch);
  const uid = c.get('user').id, at = nowIso();
  const cols = ['id', 'grp', 'custom', ...keys, 'updated_by', 'updated_at'];
  const vals = [id, grp, custom ? 1 : 0, ...keys.map((k) => patch[k]), uid, at];
  const sets = [...keys, 'updated_by', 'updated_at'].map((k) => `${k}=excluded.${k}`).join(',');
  await c.env.DB.prepare(`INSERT INTO ui_tiles (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${sets}`).bind(...vals).run();
  await publicMedia(c, patch.image_media_id);
}

// Изменить плитку (встроенную — создаётся «правка»; своя — обновляется)
registryAdmin.post('/save', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const id = String(b.id || '');
  const cur = (await loadAll(c, { fresh: true })).find((t) => t.id === id);
  const { patch, error } = validatePatch(b, { custom: !DEFAULT_BY_ID[id] });
  if (error) return err(c, error);
  const e = await checkTarget(c, id, patch); if (e) return err(c, e, e.includes('главный') ? 403 : 400);
  await snapshot(c, id, 'save');
  await upsert(c, id, cur?.group || DEFAULT_BY_ID[id].group, !DEFAULT_BY_ID[id], patch);
  return c.json({ ok: true });
});
// Новая плитка
registryAdmin.post('/create', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  if (!GROUP_IDS.includes(b.group)) return err(c, 'Неизвестный раздел для плитки');
  const { patch, error } = validatePatch({ icon: 'tb:folder', visible: true, ...b }, { custom: true });
  if (error) return err(c, error);
  if (!patch.title) return err(c, 'Укажите название');
  const id = 'custom/' + randomToken(4);
  const all = await loadAll(c, { fresh: true });
  patch.sort = patch.sort ?? (Math.max(0, ...all.filter((t) => t.group === b.group).map((t) => t.sort)) + 10);
  const e = await checkTarget(c, id, { ...patch }); if (e && e !== 'Такой плитки нет') return err(c, e);
  await snapshot(c, id, 'create');
  await upsert(c, id, b.group, true, patch);
  return c.json({ ok: true, id });
});
// Мягкое удаление / восстановление
registryAdmin.post('/delete', async (c) => {
  const { id } = await c.req.json().catch(() => ({}));
  const cur = (await loadAll(c, { fresh: true })).find((t) => t.id === id);
  if (!cur) return err(c, 'Такой плитки нет', 404);
  if (cur.protect) return err(c, 'Эту плитку нельзя удалить: через неё вы попадаете в администрирование');
  if (cur.owner_only && !c.get('user').is_owner) return err(c, 'Только главный администратор', 403);
  await snapshot(c, id, 'delete');
  await c.env.DB.prepare('INSERT INTO ui_tiles (id, grp, custom, deleted_at, updated_by, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET deleted_at=excluded.deleted_at, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
    .bind(id, cur.group, cur.custom ? 1 : 0, nowIso(), c.get('user').id, nowIso()).run();
  return c.json({ ok: true });
});
registryAdmin.post('/restore', async (c) => {
  const { id } = await c.req.json().catch(() => ({}));
  const cur = (await loadAll(c, { fresh: true })).find((t) => t.id === id);
  if (!cur) return err(c, 'Такой плитки нет', 404);
  if (cur.owner_only && !c.get('user').is_owner) return err(c, 'Только главный администратор', 403);
  await snapshot(c, id, 'restore');
  await c.env.DB.prepare('UPDATE ui_tiles SET deleted_at=NULL, updated_by=?, updated_at=? WHERE id=?').bind(c.get('user').id, nowIso(), id).run();
  return c.json({ ok: true });
});
// Вернуть значения из кода (удаляет правку; у своих плиток недоступно — их можно удалить)
registryAdmin.post('/reset', async (c) => {
  const { id } = await c.req.json().catch(() => ({}));
  if (!DEFAULT_BY_ID[id]) return err(c, 'У своей плитки нет значений по умолчанию');
  if (DEFAULT_BY_ID[id].owner_only && !c.get('user').is_owner) return err(c, 'Только главный администратор', 403);
  await snapshot(c, id, 'reset');
  await c.env.DB.prepare('DELETE FROM ui_tiles WHERE id=?').bind(id).run();
  return c.json({ ok: true });
});
// Порядок внутри группы: ids — полный порядок плиток группы
registryAdmin.post('/reorder', async (c) => {
  const { group, ids } = await c.req.json().catch(() => ({}));
  if (!GROUP_IDS.includes(group) || !Array.isArray(ids) || ids.length > 200) return err(c, 'Порядок указан неверно');
  const all = (await loadAll(c, { fresh: true })).filter((t) => t.group === group);
  const u = c.get('user');
  const byId = new Map(all.map((t) => [t.id, t]));
  if (ids.some((x) => !byId.has(x))) return err(c, 'Неизвестная плитка в списке');
  const rows = new Map((await c.env.DB.prepare('SELECT * FROM ui_tiles WHERE grp=?').bind(group).all()).results.map((r) => [r.id, r]));
  const stmts = [];
  ids.forEach((id, i) => {
    const t = byId.get(id), sort = (i + 1) * 10;
    if (t.sort === sort || (t.owner_only && !u.is_owner)) return;
    const row = rows.get(id);
    stmts.push(c.env.DB.prepare('INSERT INTO ui_tiles_history (tile_id, snapshot, action, saved_by) VALUES (?,?,?,?)').bind(id, JSON.stringify(row ? rowFields(row) : { __none: 1 }), 'reorder', u.id));
    stmts.push(c.env.DB.prepare('INSERT INTO ui_tiles (id, grp, custom, sort, updated_by, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET sort=excluded.sort, updated_by=excluded.updated_by, updated_at=excluded.updated_at').bind(id, group, t.custom ? 1 : 0, sort, u.id, nowIso()));
  });
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});
// История и откат
registryAdmin.get('/history', async (c) => {
  const id = c.req.query('id');
  const { results } = await c.env.DB.prepare('SELECT h.id, h.action, h.saved_at, u.full_name saved_by_name, h.snapshot FROM ui_tiles_history h LEFT JOIN users u ON u.id=h.saved_by WHERE h.tile_id=? ORDER BY h.id DESC LIMIT 20').bind(id).all();
  return c.json({ items: results.map((r) => { const s = J(r.snapshot, {}); return { id: r.id, action: r.action, saved_at: r.saved_at, saved_by_name: r.saved_by_name, title: s.title ?? null, caption: s.caption ?? null }; }) });
});
registryAdmin.post('/history/restore', async (c) => {
  const { id, hid } = await c.req.json().catch(() => ({}));
  const h = await c.env.DB.prepare('SELECT snapshot FROM ui_tiles_history WHERE id=? AND tile_id=?').bind(Number(hid), id).first();
  if (!h) return err(c, 'Версия не найдена', 404);
  const cur = (await loadAll(c, { fresh: true })).find((t) => t.id === id);
  if (cur?.owner_only && !c.get('user').is_owner) return err(c, 'Только главный администратор', 403);
  const s = J(h.snapshot, {});
  await snapshot(c, id, 'rollback');
  if (s.__none) { if (DEFAULT_BY_ID[id]) await c.env.DB.prepare('DELETE FROM ui_tiles WHERE id=?').bind(id).run(); else await c.env.DB.prepare('UPDATE ui_tiles SET deleted_at=? WHERE id=?').bind(nowIso(), id).run(); }
  else {
    const cols = COLS.filter((k) => k in s);
    await c.env.DB.prepare(`INSERT OR REPLACE INTO ui_tiles (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).bind(...cols.map((k) => s[k])).run();
  }
  return c.json({ ok: true });
});
