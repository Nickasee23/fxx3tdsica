// Клиент API. Токен хранится в localStorage, передаётся заголовком Authorization.
export const API_BASE = String(window.APP_CONFIG?.apiBase || import.meta.env.VITE_API_BASE || 'http://localhost:8787').replace(/\/$/, '');
export const getToken = () => token;
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

// ---- Кэш GET-запросов на клиенте ----
// Свежие ответы (≤ FRESH_MS) отдаются без сети; старше — запрашиваются с If-None-Match (сервер отвечает 304 без тела).
// Одинаковые одновременные запросы объединяются. Любая запись (POST/PUT/PATCH/DELETE), вход и выход сбрасывают кэш.
// Копия хранится в sessionStorage (переживает перезагрузку вкладки, не общая между пользователями и закрывается вместе с вкладкой).
const FRESH_MS = 15000;
const NO_CACHE = /^\/api\/(tests\/(attempts|review)|ai|auth\/login)(\/|\?|$)|\/(url|pdf|file)(\?|$)/;
const mem = new Map(); // path -> { etag, data, t }
const inflight = new Map(); // path -> Promise
const SS = 'uc_gc:';
const ssGet = (k) => { try { const v = sessionStorage.getItem(SS + k); return v ? JSON.parse(v) : null; } catch { return null; } };
const ssSet = (k, v) => { try { const t = JSON.stringify(v); if (t.length < 400000) sessionStorage.setItem(SS + k, t); } catch { /* квота — не страшно */ } };
export function clearApiCache() {
  mem.clear(); inflight.clear();
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(SS)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* ignore */ }
}
let token = localStorage.getItem('uc_token');
export const setToken = (t) => { if (t !== token) clearApiCache(); token = t; t ? localStorage.setItem('uc_token', t) : localStorage.removeItem('uc_token'); };

async function request(path, { method, body, raw, headers }, extra = {}) {
  const h = { ...headers, ...extra };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(API_BASE + path, { method, headers: h, body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.');
  }
  if (res.status === 401 && token) { onUnauthorized(); }
  return res;
}
async function parse(res) {
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.blob();
  if (!res.ok) throw Object.assign(new Error(data?.error || `Ошибка ${res.status}`), { status: res.status, data });
  return data;
}

export async function api(path, opts = {}) {
  const { method = 'GET' } = opts;
  if (method !== 'GET' || opts.raw || NO_CACHE.test(path)) {
    const res = await request(path, { ...opts, method });
    if (method !== 'GET') clearApiCache();
    return parse(res);
  }
  const key = (token || '') .slice(-12) + '|' + path;
  let e = mem.get(key) || ssGet(key);
  if (e && !mem.has(key)) mem.set(key, e);
  if (e && Date.now() - e.t < FRESH_MS) return e.data;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const res = await request(path, { ...opts, method }, e?.etag ? { 'If-None-Match': e.etag } : {});
    if (res.status === 304 && e) { e = { ...e, t: Date.now() }; }
    else {
      const data = await parse(res);
      const etag = res.headers.get('etag');
      if (!etag || !(res.headers.get('content-type') || '').includes('json')) return data;
      e = { etag, data, t: Date.now() };
    }
    mem.set(key, e); ssSet(key, e);
    return e.data;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

const KV_MAX = 24 * 1024 * 1024; // файлы из админки хранятся в Workers KV (лимит значения 25 МиБ)

/** Сжатие фото в браузере перед загрузкой: до 2560 px по длинной стороне, WebP (или JPEG), ~0.85.
 *  maxBytes — жёсткий предел результата (для плиток 600 КБ): качество и размер снижаются, пока не уложится. */
export async function compressImage(file, { max = 2560, quality = 0.85, maxBytes = 0 } = {}) {
  if (!/^image\/(jpeg|png|webp|heic|heif|bmp)$/i.test(file.type)) return file; // SVG/GIF — как есть
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return file; }
  const draw = (m) => {
    const k = Math.min(1, m / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return { cv, k };
  };
  let { cv, k } = draw(max), q = quality;
  const toBlob = (type) => new Promise((res) => cv.toBlob(res, type, q));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  for (let i = 0; maxBytes && blob && blob.size > maxBytes && i < 6; i++) { // укладываемся в предел: сначала качество, потом размер
    if (q > 0.55) q -= 0.1; else { ({ cv, k } = draw(Math.round(Math.max(bmp.width, bmp.height) * k * 0.8))); }
    blob = await toBlob(blob.type);
  }
  bmp.close?.();
  if (!blob || (!maxBytes && blob.size >= file.size && k === 1)) return file;
  if (maxBytes && blob.size > maxBytes) throw new Error(`Картинка слишком тяжёлая даже после сжатия (${Math.round(blob.size / 1024)} КБ, нужно до ${Math.round(maxBytes / 1024)} КБ). Выберите менее детальное изображение.`);
  const ext = blob.type === 'image/webp' ? '.webp' : '.jpg';
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + ext, { type: blob.type });
}

/** Загрузка файла в медиатеку (KV). Фото сжимаются в браузере; видео и файлы больше 24 МБ — ссылкой на Яндекс Диск */
export async function uploadFile(file, { section = null, visibility = 'private', onProgress, compress } = {}) {
  onProgress?.(0.05);
  if (file.type.startsWith('image/')) file = await compressImage(file, compress);
  if (file.size > KV_MAX) throw new Error(`Файл ${(file.size / 2 ** 20).toFixed(0)} МБ — больше 24 МБ. Выложите его на Яндекс Диск и добавьте публичной ссылкой.`);
  const mime = file.type || 'application/octet-stream';
  onProgress?.(0.2);
  const qs = new URLSearchParams({ filename: file.name, visibility, ...(section ? { section } : {}) });
  const r = await api(`/api/media?${qs}`, { method: 'POST', raw: true, body: file, headers: { 'Content-Type': mime } });
  onProgress?.(1);
  return r.media;
}

/** Видео с публичного Яндекс Диска: ссылка на файл (/i/…) или на файл внутри папки (/d/<id>/папка/файл.mp4) */
export async function registerYadisk(link, { section = null, title } = {}) {
  const u = new URL(String(link).trim());
  const m = /^\/([di])\/([\w-]+)(\/.*)?$/.exec(u.pathname);
  if (!/^disk\.yandex\./.test(u.hostname) || !m) throw new Error('Нужна публичная ссылка вида https://disk.yandex.ru/i/… или https://disk.yandex.ru/d/…/файл.mp4');
  const key = `https://${u.hostname}/${m[1]}/${m[2]}`;
  const path = m[3] && m[3] !== '/' ? decodeURIComponent(m[3]) : '';
  const filename = (path.split('/').pop() || title || 'video.mp4');
  const r = await api('/api/media/register', { method: 'POST', body: { storage_key: `yadisk:${key}#${path}`, filename, mime: 'video/mp4', section, title: title || filename } });
  return r.media;
}

const urlCache = new Map();
let urlQueue = null;
/** Ссылка на файл: публичный — напрямую, закрытый — подписанная (кэшируется на 5 часов).
 *  Запросы за ссылками, поданные в одном «тике», уходят одним пакетным запросом /api/media/urls. */
export function mediaUrl(id) {
  if (!id) return Promise.resolve(null);
  const c = urlCache.get(id);
  if (c && c.t > Date.now()) return Promise.resolve(c.url);
  if (!urlQueue) {
    const q = (urlQueue = { ids: new Map() });
    setTimeout(async () => {
      urlQueue = null;
      const ids = [...q.ids.keys()];
      let urls = {};
      for (let i = 0; i < ids.length; i += 50) {
        try { Object.assign(urls, (await api(`/api/media/urls?ids=${ids.slice(i, i + 50).join(',')}`, { headers: {} })).urls || {}); } catch { /* ниже — поштучно */ }
      }
      for (const [mid, waiters] of q.ids) {
        let url = urls[mid]?.url;
        if (!url) { try { url = (await api(`/api/media/${mid}/url`)).url; } catch (err) { waiters.forEach((w) => w.rej(err)); continue; } }
        urlCache.set(mid, { url, t: Date.now() + 5 * 3600 * 1000 });
        waiters.forEach((w) => w.res(url));
      }
    }, 10);
  }
  return new Promise((res, rej) => { const w = q_get(urlQueue, id); w.push({ res, rej }); });
}
const q_get = (q, id) => { if (!q.ids.has(id)) q.ids.set(id, []); return q.ids.get(id); };

export async function downloadBlob(path, filename) {
  const blob = await api(path);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
