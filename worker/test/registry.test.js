// Единый реестр плиток и разделов: слияние кода и правок, права на сервере, мягкое удаление, откат, защита «Проекта Тьма».
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import app from '../src/index.js';
import { hashPassword } from '../src/util.js';

// --- мини-адаптер D1 поверх node:sqlite ---
function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const f of readdirSync(new URL('../migrations', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const exec = (sql, args) => {
    const st = db.prepare(sql);
    if (/^\s*(SELECT|WITH)\b|\bRETURNING\b/i.test(sql)) return { results: st.all(...args), meta: { changes: 0 } };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a),
    first: async () => exec(sql, args).results[0] ?? null,
    all: async () => exec(sql, args),
    run: async () => exec(sql, args),
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => { db.exec('BEGIN'); try { const out = list.map((s) => exec(s.sql, s.args)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const makeKV = () => { const m = new Map(); return { get: async (k, t) => { const v = m.get(k); if (v === undefined) return null; return t === 'json' ? JSON.parse(v) : v; }, put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); } }; };
import { REGISTRY_DEFAULTS, DEFAULT_BY_ID } from '../src/registry-defaults.js';
import { mergeTile, validatePatch } from '../src/registry.js';

let env, owner, adm, drv, roleId;
const call = (path, { method = 'GET', token, body } = {}) => app.fetch(new Request('https://api.test' + path, {
  method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.1.1.1', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const login = async (l, p) => (await (await call('/api/auth/login', { method: 'POST', body: { login: l, password: p } })).json()).token;
const list = async (t) => (await (await call('/api/registry', { token: t })).json()).tiles;
beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  env = { ALLOWED_ORIGINS: '*', DB: makeD1(), KV: makeKV() };
  const mk = async (l, o) => env.DB.raw.prepare('INSERT INTO users (login, full_name, password_hash, is_owner) VALUES (?,?,?,?) RETURNING id').get(l, l, await hashPassword(l + '-Pass-2026'), o ? 1 : 0).id;
  await mk('owner', 1); const a = await mk('adm'), d = await mk('drv');
  env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code='admin'").run(a);
  env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE section='metro' ORDER BY id LIMIT 1").run(d);
  roleId = env.DB.raw.prepare("SELECT id FROM roles WHERE section='metro' ORDER BY id LIMIT 1").get().id;
  owner = await login('owner', 'owner-Pass-2026'); adm = await login('adm', 'adm-Pass-2026'); drv = await login('drv', 'drv-Pass-2026');
});

describe('реестр: начальные значения из кода', () => {
  it('в коде нет повторов, у каждой плитки есть название и подпись', () => {
    expect(new Set(REGISTRY_DEFAULTS.map((d) => d.id)).size).toBe(REGISTRY_DEFAULTS.length);
    for (const d of REGISTRY_DEFAULTS) { expect(d.title).toBeTruthy(); if (d.group !== 'home') expect(d.caption, d.id).toBeTruthy(); }
    expect(REGISTRY_DEFAULTS.filter((d) => d.group === 'metro').length).toBeGreaterThanOrEqual(18); // 5 старых + 13 новых
  });
  it('слияние: код ← прежние «Плитки» ← правка владельца', () => {
    const d = DEFAULT_BY_ID['metro/library'];
    expect(mergeTile(d, null, null).title).toBe('Инструкции');
    expect(mergeTile(d, { title: 'Старое имя' }, null).title).toBe('Старое имя');
    expect(mergeTile(d, { title: 'Старое имя' }, { id: d.id, title: 'Новое' }).title).toBe('Новое');
    expect(mergeTile(d, null, { id: d.id, caption: '' }).caption).toBe(''); // пустая подпись — явный выбор
    expect(mergeTile(d, null, { id: d.id, deleted_at: '2026-12-06' }).deleted).toBe(true);
  });
  it('проверка правки: длина, цвет, адрес, роли', () => {
    expect(validatePatch({ title: ' ' }, {}).error).toBeTruthy();
    expect(validatePatch({ title: 'x'.repeat(81) }, {}).error).toBeTruthy();
    expect(validatePatch({ icon_color: 'red' }, {}).error).toBeTruthy();
    expect(validatePatch({ to_path: 'javascript:alert(1)' }, {}).error).toBeTruthy();
    expect(validatePatch({ to_path: '/metro/x' }, {}).patch.to_path).toBe('/metro/x');
    expect(validatePatch({ to_path: 'https://example.com/a' }, {}).patch.to_path).toBeTruthy();
    expect(validatePatch({ roles: ['a'] }, {}).error).toBeTruthy();
  });
});
describe('реестр: сервер', () => {
  it('сотрудник видит только разрешённое; «Проект Тьма» — только владелец', { timeout: 60000 }, async () => {
    const o = await list(owner), a = await list(adm), d = await list(drv);
    expect(o.some((t) => t.id === 'home/dark')).toBe(true);
    expect(a.some((t) => t.id === 'home/dark')).toBe(false);
    expect(d.some((t) => t.id === 'home/dark')).toBe(false);
    expect(d.filter((t) => t.group === 'metro').length).toBeGreaterThanOrEqual(18);
    expect((await call('/api/registry/page?id=home/dark', { token: adm })).status).toBe(404);
    expect((await call('/api/dark', { token: adm })).status).toBe(404);
    expect((await call('/api/registry', {})).status).toBe(401);
  });
  it('админка: обычный сотрудник не заходит; администратор не видит и не меняет закрытую плитку', { timeout: 60000 }, async () => {
    expect((await call('/api/admin/registry', { token: drv })).status).toBe(403);
    const r = await (await call('/api/admin/registry', { token: adm })).json();
    expect(r.tiles.some((t) => t.id === 'home/dark')).toBe(false);
    expect((await call('/api/admin/registry/save', { method: 'POST', token: adm, body: { id: 'home/dark', title: 'Х' } })).status).toBe(403);
    expect((await (await call('/api/admin/registry', { token: owner })).json()).tiles.some((t) => t.id === 'home/dark')).toBe(true);
  });
  it('правка названия и подписи встроенной плитки, возврат к значениям из кода', { timeout: 60000 }, async () => {
    let r = await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: 'metro/library', title: 'Инструкции 2', caption: 'Новая подпись' } });
    expect(r.status).toBe(200);
    const t = (await list(drv)).find((x) => x.id === 'metro/library');
    expect(t.title).toBe('Инструкции 2'); expect(t.caption).toBe('Новая подпись'); expect(t.to).toBe('/metro/library');
    await call('/api/admin/registry/reset', { method: 'POST', token: owner, body: { id: 'metro/library' } });
    expect((await list(drv)).find((x) => x.id === 'metro/library').title).toBe('Инструкции');
  });
  it('мягкое удаление, восстановление, откат по истории', { timeout: 60000 }, async () => {
    await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: 'metro/memos', title: 'Памятки!' } });
    await call('/api/admin/registry/delete', { method: 'POST', token: owner, body: { id: 'metro/memos' } });
    expect((await list(drv)).some((x) => x.id === 'metro/memos')).toBe(false);
    expect((await (await call('/api/admin/registry', { token: owner })).json()).tiles.find((x) => x.id === 'metro/memos').deleted).toBe(true); // в админке остаётся
    await call('/api/admin/registry/restore', { method: 'POST', token: owner, body: { id: 'metro/memos' } });
    expect((await list(drv)).find((x) => x.id === 'metro/memos').title).toBe('Памятки!');
    const h = (await (await call('/api/admin/registry/history?id=metro/memos', { token: owner })).json()).items;
    expect(h.length).toBeGreaterThanOrEqual(3);
    const first = h[h.length - 1]; // самая первая запись: до правок строки не было
    await call('/api/admin/registry/history/restore', { method: 'POST', token: owner, body: { id: 'metro/memos', hid: first.id } });
    expect((await list(drv)).find((x) => x.id === 'metro/memos').title).toBe('Памятки');
  });
  it('своя плитка: создание, роль, порядок, удаление; доступ по роли только на сервере', { timeout: 60000 }, async () => {
    const c1 = await (await call('/api/admin/registry/create', { method: 'POST', token: owner, body: { group: 'metro', title: 'Моя плитка', caption: 'Две слова', to_path: '/metro/library' } })).json();
    expect(c1.id).toMatch(/^custom\//);
    expect((await list(drv)).some((x) => x.id === c1.id)).toBe(true);
    await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: c1.id, roles: [999999] } }).then((r) => expect(r.status).toBe(400));
    expect((await call("/api/admin/registry/save", { method: "POST", token: adm, body: { id: c1.id, owner_only: true } })).status).toBe(403);
    await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: c1.id, owner_only: true } });
    expect((await list(drv)).some((x) => x.id === c1.id)).toBe(false);
    expect((await list(owner)).some((x) => x.id === c1.id)).toBe(true);
    await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: c1.id, owner_only: false, roles: [roleId] } });
    expect((await list(drv)).some((x) => x.id === c1.id)).toBe(true);
    const ids = (await list(owner)).filter((x) => x.group === 'metro').map((x) => x.id);
    const moved = [c1.id, ...ids.filter((x) => x !== c1.id)];
    expect((await call('/api/admin/registry/reorder', { method: 'POST', token: owner, body: { group: 'metro', ids: moved } })).status).toBe(200);
    expect((await list(owner)).filter((x) => x.group === 'metro')[0].id).toBe(c1.id);
    await call('/api/admin/registry/delete', { method: 'POST', token: owner, body: { id: c1.id } });
    expect((await list(drv)).some((x) => x.id === c1.id)).toBe(false);
  });
  it('защита: плитку входа в администрирование нельзя скрыть или удалить', { timeout: 60000 }, async () => {
    expect((await call('/api/admin/registry/delete', { method: 'POST', token: owner, body: { id: 'home/admin' } })).status).toBe(400);
    expect((await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: 'admin/registry', visible: false } })).status).toBe(400);
    expect((await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: 'home/admin', title: 'Админка' } })).status).toBe(200);
  });
  it('текст страницы раздела хранится и отдаётся', { timeout: 60000 }, async () => {
    await call('/api/admin/registry/save', { method: 'POST', token: owner, body: { id: 'volunteer/hockey', body: '**Привет**' } });
    expect((await (await call('/api/registry/page?id=volunteer/hockey', { token: drv })).json()).body).toBe('**Привет**');
  });
});
