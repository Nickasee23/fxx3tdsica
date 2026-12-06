import { Hono } from 'hono';
import { requireAuth, can } from './auth.js';
import { hmac, nowIso, randomToken, J } from './util.js';
import { kvPutSoft, kvDeleteSoft, kvGetSoft } from './kvsafe.js';
import { activeAssignments, isFootballStaff } from './football.js';
import { docAccessibleCached } from './content.js';

const SIGN_TTL = 60 * 60 * 6; // подписанная ссылка живёт 6 часов (хватит на просмотр видео)
const secret = (env) => env.MEDIA_SIGNING_KEY || env.SESSION_SECRET || 'dev-only-secret';

const kindOf = (mime) => (mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime === 'application/pdf' ? 'pdf' : 'file');
const canUpload = (u) => can(u, 'admin.media') || can(u, 'metro.edit') || can(u, 'football.edit') || can(u, 'admin.design');

export async function canAccessMedia(env, user, m, pre = {}) {
  if (!m) return false;
  if (m.visibility === 'public') return true;
  if (!user) return false;
  // аватар видят сам человек и администраторы пользователей
  if (m.section === 'avatar') return m.created_by === user.id || can(user, 'admin.users');
  if (can(user, 'admin.media') || can(user, 'metro.edit') && m.section === 'metro' || can(user, 'football.edit') && m.section === 'football') return true;
  if (m.section === 'metro' || !m.section) {
    if (!user.sections.has('metro')) return false;
    const docId = pre.docOf ? pre.docOf.get(m.id) : (await env.DB.prepare('SELECT id FROM documents WHERE original_media_id=?').bind(m.id).first())?.id;
    if (docId) return docAccessible(env, user, docId);
    return true;
  }
  if (m.section === 'football') {
    if (isFootballStaff(user)) return true;
    const asg = pre.asg || (await activeAssignments(env, user.id));
    if (!asg.length) return false;
    // где используется файл — одним пакетом (раньше — до 4 запросов и ещё по запросу на каждое объявление)
    const like = `%${m.id}%`;
    const [an, le, vi, mt] = await env.DB.batch([
      env.DB.prepare("SELECT id, media_ids FROM announcements WHERE status='published' AND media_ids LIKE ?").bind(like),
      env.DB.prepare("SELECT id, media_ids FROM lessons WHERE status='published' AND media_ids LIKE ?").bind(like),
      env.DB.prepare("SELECT id FROM videos WHERE section='football' AND (media_id=?1 OR cover_media_id=?1)").bind(m.id),
      env.DB.prepare('SELECT id FROM matches WHERE hero_media_id=?').bind(m.id),
    ]);
    const items = [
      ...an.results.filter((r) => J(r.media_ids, []).includes(m.id)).map((r) => ['announcement', r.id]),
      ...le.results.filter((r) => J(r.media_ids, []).includes(m.id)).map((r) => ['lesson', r.id]),
      ...vi.results.map((r) => ['video', r.id]),
    ];
    const matchIds = asg.map((a) => a.match_id);
    if (mt.results.some((r) => matchIds.includes(r.id))) return true;
    if (!items.length) return !mt.results.length; // изображения вопросов и т.п. — любому с активным назначением
    const hit = await env.DB.prepare(`SELECT 1 FROM fb_audience f WHERE EXISTS (SELECT 1 FROM json_each(?1) i WHERE json_extract(i.value,'$[0]')=f.kind AND json_extract(i.value,'$[1]')=f.item_id)
      AND EXISTS (SELECT 1 FROM json_each(?2) a WHERE json_extract(a.value,'$[0]')=f.match_id AND (f.position_id=0 OR f.position_id=json_extract(a.value,'$[1]'))) LIMIT 1`)
      .bind(JSON.stringify(items), JSON.stringify(asg.map((a) => [a.match_id, a.position_id]))).first();
    return !!hit;
  }
  if (/^n\d+$/.test(m.section || '')) { const { nodeAccessible } = await import('./nodes.js'); return nodeAccessible({ env, req: { url: 'https://x/' }, set() {}, executionCtx: null }, user, m.section.slice(1)); }
  return user.sections.has(m.section);
}

// Доступ к документу по ролям: карта доступа берётся из кэша (0 запросов к D1 в обычном случае)
export async function docAccessible(env, user, docId) {
  return docAccessibleCached({ env }, user, docId);
}

export async function signedUrl(c, mediaId) {
  const exp = Math.floor(Date.now() / 1000) + SIGN_TTL;
  const sig = await hmac(secret(c.env), `${mediaId}.${exp}`);
  const base = new URL(c.req.url).origin;
  return `${base}/api/media/${mediaId}/raw?exp=${exp}&sig=${sig}`;
}

export const mediaRoutes = new Hono();

// ===== Где лежит файл (без R2) =====
//   static:<путь> — в сборке сайта (GitHub Pages), kv:<ключ> — в Workers KV, yadisk:<public_key>#<путь> — на Яндекс Диске
export const TILE_IMG_MAX = 1024 * 1024; // картинки плиток: браузер сжимает до ~600 КБ, сервер не принимает больше 1 МБ
export const KV_MAX = 24 * 1024 * 1024; // лимит значения KV — 25 МиБ, оставляем запас
const staticBase = (env) => String(env.STATIC_BASE || env.FRONTEND_URL || '').replace(/\/$/, '');
export function storageOf(m) {
  const k = String(m?.storage_key || '');
  const i = k.indexOf(':');
  return { type: k.slice(0, i), ref: k.slice(i + 1) };
}
// Адрес для страницы. Для static — относительный путь (сайт сам на Pages), для остальных — адрес воркера.
export async function mediaHref(c, m) {
  const st = storageOf(m);
  if (st.type === 'static') return st.ref;
  return m.visibility === 'public' ? `${new URL(c.req.url).origin}/api/media/${m.id}/raw` : signedUrl(c, m.id);
}

// Прямая ссылка на файл публичного Диска (живёт несколько часов; кэшируем в KV на 20 минут)
const ydMem = new Map(); // ссылка Диска в памяти изолята: меньше обращений к KV (чтения и записи лимитированы)
async function yadiskHref(env, ref, fresh = false) {
  const i = ref.indexOf('#');
  const publicKey = ref.slice(0, i), path = ref.slice(i + 1);
  const ck = `yd:${await hmac('yd', ref)}`;
  if (!fresh) { const m = ydMem.get(ck); if (m && m.t > Date.now()) return m.href; const hit = await kvGetSoft(env, ck); if (hit) { ydMem.set(ck, { href: hit, t: Date.now() + 120000 }); return hit; } }
  let j = {}, status = 0;
  for (let attempt = 0; attempt < 3 && !j.href; attempt++) { // API Диска иногда отвечает ошибкой на всплеск запросов — повторяем
    if (attempt) await new Promise((r) => setTimeout(r, 400 * attempt));
    const r = await fetch(`https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=${encodeURIComponent(publicKey)}${path ? `&path=${encodeURIComponent(path)}` : ''}`);
    status = r.status;
    j = await r.json().catch(() => ({}));
    if (r.status === 404) break;
  }
  if (!j.href) throw new Error(j.message || `Яндекс Диск: HTTP ${status}`);
  await kvPutSoft(env, ck, j.href, { expirationTtl: 1200 }); // это только кэш: не получилось записать — не страшно
  ydMem.set(ck, { href: j.href, t: Date.now() + 120000 });
  return j.href;
}

// Отдача файла. Публичные — без подписи, закрытые — по подписанной ссылке.
mediaRoutes.on(['GET', 'HEAD'], '/:id/raw', async (c) => {
  const id = Number(c.req.param('id'));
  const m = await c.env.DB.prepare('SELECT id, storage_key, filename, mime, visibility FROM media WHERE id=?').bind(id).first();
  if (!m) return c.text('Не найдено', 404);
  if (m.visibility !== 'public') {
    const exp = Number(c.req.query('exp')), sig = c.req.query('sig');
    if (!exp || !sig || exp < Date.now() / 1000 || (await hmac(secret(c.env), `${id}.${exp}`)) !== sig) return c.text('Доступ запрещён', 403);
  }
  const st = storageOf(m);
  if (st.type === 'static') return c.redirect(`${staticBase(c.env)}/${st.ref}`, 302);
  if (st.type === 'yadisk') {
    // VIDEO_MODE=proxy (по умолчанию в wrangler.toml) — поток через воркер с Range: воспроизведение и перемотка работают.
    // VIDEO_MODE=redirect — 302 на Диск (без трафика через воркер), но Chrome при перемотке получает 403 от хранилища Диска
    // (защита от хотлинка по Referer / короткоживущая ссылка). ?proxy=1 принудительно включает поток.
    let href;
    try { href = await yadiskHref(c.env, st.ref, !!c.req.query('fresh')); } catch (e) { return c.text(`Видео недоступно: ${e.message}`, 502); }
    if (!c.req.query('proxy') && (c.env.VIDEO_MODE || 'proxy') === 'redirect') return new Response(null, { status: 302, headers: { Location: href, 'Cache-Control': 'private, max-age=600', 'Referrer-Policy': 'no-referrer' } }); // Диск отвечает 403 на чужой Referer
    const fwd = new Headers();
    const rg = c.req.header('Range'); if (rg) fwd.set('Range', rg);
    let up = await fetch(href, { method: c.req.method, headers: fwd });
    if (up.status === 403 || up.status === 410) up = await fetch(await yadiskHref(c.env, st.ref, true), { method: c.req.method, headers: fwd });
    const h = new Headers();
    for (const k of ['Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified']) if (up.headers.get(k)) h.set(k, up.headers.get(k));
    h.set('Content-Type', m.mime || 'video/mp4');
    h.set('Accept-Ranges', 'bytes');
    h.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(m.filename)}`);
    h.set('Cache-Control', 'private, max-age=600');
    return new Response(c.req.method === 'HEAD' ? null : up.body, { status: up.status, headers: h });
  }
  if (st.type !== 'kv') return c.text('Неизвестное хранилище', 500);
  // KV + кэш Cloudflare (меньше чтений KV)
  const cache = caches.default;
  const cacheKey = new Request(`${new URL(c.req.url).origin}/__media/${id}/${encodeURIComponent(m.storage_key)}`);
  let buf, hit = await cache.match(cacheKey);
  if (hit) buf = await hit.arrayBuffer();
  else {
    buf = await c.env.KV.get(st.ref, 'arrayBuffer');
    if (!buf) return c.text('Файл отсутствует в хранилище', 404);
    const copy = buf.slice(0); // отдельная копия для кэша: тело Response забирает свой буфер
    c.executionCtx.waitUntil(cache.put(cacheKey, new Response(copy, { headers: { 'Cache-Control': 'public, max-age=86400' } })).catch(() => {}));
  }
  const h = new Headers();
  h.set('Content-Type', m.mime);
  h.set('Accept-Ranges', 'bytes');
  h.set('Cache-Control', m.visibility === 'public' ? 'public, max-age=86400' : 'private, max-age=3600');
  h.set('Content-Disposition', `${c.req.query('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(m.filename)}`);
  const size = buf.byteLength;
  const range = parseRange(c.req.header('Range'), size);
  if (range) {
    h.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`);
    h.set('Content-Length', String(range.length));
    return new Response(c.req.method === 'HEAD' ? null : buf.slice(range.offset, range.offset + range.length), { status: 206, headers: h });
  }
  h.set('Content-Length', String(size));
  return new Response(c.req.method === 'HEAD' ? null : buf, { status: 200, headers: h });
});

mediaRoutes.use('*', requireAuth());

mediaRoutes.get('/:id/url', async (c) => {
  const id = Number(c.req.param('id'));
  const m = await c.env.DB.prepare('SELECT * FROM media WHERE id=?').bind(id).first();
  if (!(await canAccessMedia(c.env, c.get('user'), m))) return c.json({ error: 'Нет доступа к файлу' }, 403);
  return c.json({ url: await mediaHref(c, m), mime: m.mime, filename: m.filename, storage: storageOf(m).type });
});

// Пакет ссылок: GET /urls?ids=1,2,3 — одна выборка из D1 на любое число картинок страницы (вместо запроса на каждую).
// Недоступные пользователю файлы в ответ не попадают. Подписанные ссылки не кэшируются, поэтому ETag здесь не нужен.
mediaRoutes.get('/urls', async (c) => {
  const ids = [...new Set(String(c.req.query('ids') || '').split(',').map(Number).filter((n) => n > 0))].slice(0, 200);
  if (!ids.length) return c.json({ urls: {} });
  const u = c.get('user');
  const [mr, dr] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, storage_key, filename, mime, visibility, section, created_by FROM media WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)),
    c.env.DB.prepare('SELECT id, original_media_id FROM documents WHERE original_media_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)),
  ]);
  const docOf = new Map(dr.results.map((d) => [d.original_media_id, d.id]));
  const pre = { docOf };
  if (mr.results.some((m) => m.section === 'football' && m.visibility !== 'public') && !isFootballStaff(u)) pre.asg = await activeAssignments(c.env, u.id);
  const urls = {};
  await Promise.all(mr.results.map(async (m) => { if (await canAccessMedia(c.env, u, m, pre)) urls[m.id] = { url: await mediaHref(c, m), mime: m.mime, filename: m.filename, storage: storageOf(m).type }; }));
  return c.json({ urls });
});

// Медиатека: ?kind & ?q & ?limit (50, максимум 200) & ?offset
mediaRoutes.get('/', async (c) => {
  const u = c.get('user');
  if (!canUpload(u)) return c.json({ error: 'Недостаточно прав' }, 403);
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 50, 1), 200), offset = Math.max(Number(c.req.query('offset')) || 0, 0);
  const w = [], b = [];
  if (c.req.query('kind')) { w.push('kind=?'); b.push(c.req.query('kind')); }
  if (c.req.query('q')) { w.push("(IFNULL(title,'') LIKE ? OR filename LIKE ?)"); b.push(`%${c.req.query('q')}%`, `%${c.req.query('q')}%`); }
  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const [l, n] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT * FROM media ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...b, limit, offset),
    c.env.DB.prepare(`SELECT COUNT(*) n FROM media ${where}`).bind(...b),
  ]);
  return c.json({ items: l.results, total: n.results[0].n, limit, offset });
});

// Загрузка из админки: тело запроса — файл (картинки браузер заранее сжимает). Хранится в KV, до 24 МБ.
mediaRoutes.post('/', async (c) => {
  const u = c.get('user');
  if (!canUpload(u)) return c.json({ error: 'Недостаточно прав' }, 403);
  const filename = c.req.query('filename') || 'file';
  const mime = c.req.header('Content-Type') || 'application/octet-stream';
  const section = c.req.query('section') || null;
  const visibility = c.req.query('visibility') === 'public' || section === 'design' || section === 'tiles' ? 'public' : 'private';
  const buf = await c.req.arrayBuffer();
  if (section === 'tiles' && !/^image\/(jpeg|png|webp|gif)$/.test(mime)) return c.json({ error: 'Для плитки нужна картинка (JPEG, PNG, WebP)' }, 415);
  if (section === 'tiles' && buf.byteLength > TILE_IMG_MAX) return c.json({ error: `Картинка плитки больше ${TILE_IMG_MAX / 1024} КБ даже после сжатия. Выберите менее детальное изображение.` }, 413);
  if (buf.byteLength > KV_MAX) return c.json({ error: `Файл больше ${KV_MAX / 2 ** 20} МБ. Видео и большие файлы выкладывайте на Яндекс Диск и добавляйте ссылкой.` }, 413);
  const key = `m:${section || 'misc'}/${Date.now()}-${randomToken(6)}`;
  await c.env.KV.put(key, buf, { metadata: { mime, filename: safeName(filename) } });
  const r = await c.env.DB.prepare('INSERT INTO media (storage_key, filename, mime, size, kind, visibility, section, title, created_by) VALUES (?,?,?,?,?,?,?,?,?) RETURNING *')
    .bind(`kv:${key}`, filename, mime, buf.byteLength, kindOf(mime), visibility, section, c.req.query('title') || filename, u.id).first();
  return c.json({ media: r });
});

// Регистрация файла, который уже лежит в сборке сайта (static:) или на Яндекс Диске (yadisk:). Повтор — обновляет запись.
mediaRoutes.post('/register', async (c) => {
  const u = c.get('user');
  if (!canUpload(u)) return c.json({ error: 'Недостаточно прав' }, 403);
  const b = await c.req.json();
  const key = String(b.storage_key || '');
  if (!/^(static:static\/[\w./-]+|yadisk:https:\/\/disk\.yandex\.\w+\/[di]\/[\w-]+#(\/.+)?)$/.test(key)) return c.json({ error: 'storage_key: static:static/... или yadisk:<публичная ссылка>#/путь' }, 400);
  const section = b.section || null;
  const vis = b.visibility === 'public' || section === 'design' ? 'public' : 'private';
  const mime = b.mime || 'application/octet-stream';
  const r = await c.env.DB.prepare(`INSERT INTO media (storage_key, filename, mime, size, kind, visibility, section, title, created_by) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(storage_key) DO UPDATE SET filename=excluded.filename, mime=excluded.mime, size=excluded.size, kind=excluded.kind, visibility=excluded.visibility, section=excluded.section, title=excluded.title RETURNING *`)
    .bind(key, b.filename || key.split('/').pop(), mime, Number(b.size) || 0, kindOf(mime), vis, section, b.title || b.filename || null, u.id).first();
  return c.json({ media: r });
});

mediaRoutes.delete('/:id', async (c) => {
  const u = c.get('user');
  if (!can(u, 'admin.media')) return c.json({ error: 'Недостаточно прав' }, 403);
  const m = await c.env.DB.prepare('SELECT * FROM media WHERE id=?').bind(Number(c.req.param('id'))).first();
  if (!m) return c.json({ ok: true });
  const st = storageOf(m);
  if (st.type === 'kv') await kvDeleteSoft(c.env, st.ref); // static и yadisk лежат вне воркера — удаляется только запись
  await c.env.DB.prepare('DELETE FROM media WHERE id=?').bind(m.id).run();
  await c.env.DB.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (?,?,?)').bind(u.id, 'media.delete', JSON.stringify({ id: m.id, filename: m.filename, at: nowIso() })).run();
  return c.json({ ok: true });
});

function safeName(n) { return String(n).replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(-120); }

export function parseRange(h, size) {
  if (!h || !size) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!m) return null;
  let start, end;
  if (m[1] === '') { const n = Number(m[2]); if (!n) return null; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start > end || start >= size) return null;
  return { offset: start, length: end - start + 1 };
}
