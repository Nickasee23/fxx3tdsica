// ТЗ 06.12 (п. 3): правка отправлений главным администратором — черновик, проверка соседей, публикация, история, откат.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import app from '../src/index.js';
import { hashPassword } from '../src/util.js';
import { execFileSync } from 'node:child_process';
import { encodeSchedule } from '../../web/src/lib/schedule-core.js';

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

let env, owner, adm;
const call = (path, { method = 'GET', token, body } = {}) => app.fetch(new Request('https://api.test' + path, {
  method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.1.1.1', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const login = async (l, p) => (await (await call('/api/auth/login', { method: 'POST', body: { login: l, password: p } })).json()).token;
const v3 = JSON.parse(execFileSync('node', [new URL('../seed/schedule/build3.mjs', import.meta.url).pathname], { maxBuffer: 1 << 26 }).toString());
let vid, draft;
beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  env = { ALLOWED_ORIGINS: '*', DB: makeD1(), KV: makeKV() };
  env.DB.raw.prepare('INSERT INTO users (login, full_name, password_hash, is_owner) VALUES (?,?,?,1)').run('owner', 'Владелец', await hashPassword('Owner-pass-2026'));
  const a = env.DB.raw.prepare('INSERT INTO users (login, full_name, password_hash, is_owner) VALUES (?,?,?,0) RETURNING id').get('adm', 'Админ', await hashPassword('Admin-pass-2026'));
  env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code='admin'").run(a.id);
  owner = await login('owner', 'Owner-pass-2026'); adm = await login('adm', 'Admin-pass-2026');
  const r = await (await call('/api/metro/admin/schedule/import', { method: 'POST', token: owner, body: { title: 'v3', period_from: '2026-12-01', data: encodeSchedule(v3.data) } })).json();
  vid = r.id;
  expect((await call(`/api/metro/admin/schedule/${vid}/publish`, { method: 'POST', token: owner })).status).toBe(200);
});
const S = '/api/metro/admin/schedule';
describe('правка отправлений', () => {
  it('опубликованная v3 отдаётся в компактном виде и раскрывается клиентом', async () => {
    const r = await (await call('/api/metro/schedule?enc=d1', { token: owner })).json();
    expect(r.data.enc).toBe('d1');
    const old = await (await call('/api/metro/schedule', { token: owner })).json(); // прежний клиент получает раскрытые данные
    expect(old.data.enc).toBeUndefined(); expect(old.data.days.weekday.I.kos[0]).toBe(5 * 3600 + 49 * 60);
  });
  it('дополнительный администратор не может создать черновик правок', async () => {
    expect((await call(`${S}/${vid}/draft`, { method: 'POST', token: adm })).status).toBe(403);
  });
  it('главный администратор: черновик → правка минуты → проверка → публикация', { timeout: 30000 }, async () => {
    draft = (await (await call(`${S}/${vid}/draft`, { method: 'POST', token: owner })).json()).id;
    expect(draft).toBeGreaterThan(vid);
    expect((await (await call(`${S}/${vid}/draft`, { method: 'POST', token: owner })).json()).id).toBe(draft); // повтор — тот же черновик
    const ed = await (await call(`${S}/${draft}/edit`, { token: owner })).json();
    const old = ed.data.days.weekday.II.dinamo.find((x) => x === 12 * 3600 + 15 * 60);
    expect(old).toBeTruthy();
    // ошибка: время раньше предыдущего на станции → проверка не пройдена, публикация блокируется
    let r = await (await call(`${S}/${draft}/cell`, { method: 'PUT', token: owner, body: { day: 'weekday', track: 'II', station: 'dinamo', old, value: 12 * 3600 + 3 * 60 } })).json();
    expect(r.check.ok).toBe(false);
    const pub = await call(`${S}/${draft}/publish`, { method: 'POST', token: owner });
    expect(pub.status).toBe(400);
    // исправление: 12:15:30 → проверка проходит
    r = await (await call(`${S}/${draft}/cell`, { method: 'PUT', token: owner, body: { day: 'weekday', track: 'II', station: 'dinamo', old: 12 * 3600 + 3 * 60, value: 12 * 3600 + 15 * 60 + 30, note: 'по ГПД' } })).json();
    expect(r.check.ok).toBe(true);
    const hist = await (await call(`${S}/${draft}/edit`, { token: owner })).json();
    expect(hist.edits.length).toBe(2); expect(hist.edits[0].note).toBe('по ГПД');
    expect((await call(`${S}/${draft}/publish`, { method: 'POST', token: owner })).status).toBe(200);
    const pubd = await (await call('/api/metro/schedule', { token: owner })).json();
    expect(pubd.version.id).toBe(draft);
  });
  it('правка отправления с конечной сохраняет номер поезда и маршрут', async () => {
    const d2 = (await (await call(`${S}/${draft}/draft`, { method: 'POST', token: owner })).json()).id;
    const ed = await (await call(`${S}/${d2}/edit`, { token: owner })).json();
    const t = ed.data.days.weekday.ops.trips.find((x) => x[3] === 0 && x[4] === 12 * 3600 + 5 * 60);
    await call(`${S}/${d2}/cell`, { method: 'PUT', token: owner, body: { day: 'weekday', track: 'I', station: 'kos', old: 12 * 3600 + 5 * 60, value: 12 * 3600 + 5 * 60 + 10 } });
    const ed2 = await (await call(`${S}/${d2}/edit`, { token: owner })).json();
    const t2 = ed2.data.days.weekday.ops.trips.find((x) => x[3] === 0 && x[4] === 12 * 3600 + 5 * 60 + 10);
    expect([t2[0], t2[1]]).toEqual([t[0], t[1]]);
  });
  it('откат к предыдущей версии: только главный администратор', async () => {
    expect((await call(`${S}/${vid}/publish`, { method: 'POST', token: adm })).status).toBe(403);
    expect((await call(`${S}/${vid}/publish`, { method: 'POST', token: owner })).status).toBe(200);
    expect((await (await call('/api/metro/schedule', { token: owner })).json()).version.id).toBe(vid);
  });
});
