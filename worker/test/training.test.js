import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import app from '../src/index.js';
import { hashPassword } from '../src/util.js';
import { periodKey, trainingReminders, reminderText } from '../../web/src/lib/training.js';
import { registryCodeOf, REGISTRY_CODE } from '../src/registry-defaults.js';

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

const call = (path, { method = 'GET', token, body } = {}) => app.fetch(new Request('https://api.test' + path, {
  method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.1.1.1', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const login = async (l, p) => (await (await call('/api/auth/login', { method: 'POST', body: { login: l, password: p } })).json()).token;
const j = async (res) => ({ status: res.status, ...(await res.json()) });

describe('периоды и напоминания обучения', () => {
  it('ключ периода: месяц, квартал, год', () => {
    expect(periodKey('month', '2026-12-06')).toBe('2026-12');
    expect(periodKey('quarter', '2026-12-06')).toBe('2026-Q4');
    expect(periodKey('quarter', '2026-01-15')).toBe('2026-Q1');
    expect(periodKey('year', '2026-03-01')).toBe('2026');
    expect(periodKey('month', 'bad')).toBe(null);
  });
  it('техучёба — каждый месяц; квартальные всегда, если нет отметки; годовые — только в 4-м квартале', () => {
    const items = [
      { id: 1, key: 'theory', title: 'Техучёба', period: 'month' },
      { id: 2, key: 'meeting', title: 'Совещание', period: 'quarter' },
      { id: 3, key: 'emergency', title: 'Аварийные игры', period: 'quarter' },
      { id: 4, key: 'slope', title: 'Уклон', period: 'year' },
    ];
    const none = trainingReminders(items, [], '2026-06-10');
    expect(none.map((x) => x.text)).toEqual([
      'Вы не прошли техучёбу в этом месяце',
      'Вы не были на совещании в этом квартале',
      'Вы не сдали аварийные игры в этом квартале',
    ]);
    const q4 = trainingReminders(items, [], '2026-10-01');
    expect(q4.some((x) => x.key === 'slope')).toBe(true);
    expect(reminderText({ key: 'slope', title: 'Уклон', period: 'year' })).toBe('Вы ещё не отметили в этом году: «Уклон»');
    const done = trainingReminders(items, [
      { item_id: 1, period_key: '2026-06', date: '2026-06-02' },
      { item_id: 2, period_key: '2026-Q2', date: '2026-04-10' },
    ], '2026-06-10');
    expect(done.map((x) => x.key)).toEqual(['emergency']);
    expect(trainingReminders(items, [{ item_id: 1, period_key: '2026-05', date: '2026-05-20' }], '2026-06-10').some((x) => x.key === 'theory')).toBe(true);
  });
  it('хэш реестра меняется при добавлении плитки в код', () => {
    expect(REGISTRY_CODE).toMatch(/^[0-9a-z]+$/);
    expect(registryCodeOf([{ id: 'a', title: 'A' }])).not.toBe(registryCodeOf([{ id: 'a', title: 'B' }]));
  });
});

let env, owner, adm, d1, d2, fb;
describe('API отметок обучения', () => {
  beforeAll(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    env = { ALLOWED_ORIGINS: '*', DB: makeD1(), KV: makeKV() };
    const mk = async (l, o) => env.DB.raw.prepare('INSERT INTO users (login, full_name, password_hash, is_owner) VALUES (?,?,?,?) RETURNING id').get(l, l, await hashPassword(l + '-Pass-2026'), o ? 1 : 0).id;
    await mk('owner', 1); const a = await mk('adm'); const id1 = await mk('drv1'); await mk('drv2'); const f = await mk('fb');
    env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code='admin'").run(a);
    env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE section='metro' AND code='driver'").run(id1);
    env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE section='metro' AND code='driver'").run(env.DB.raw.prepare("SELECT id FROM users WHERE login='drv2'").get().id);
    env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE section='football' ORDER BY id LIMIT 1").run(f);
    owner = await login('owner', 'owner-Pass-2026'); adm = await login('adm', 'adm-Pass-2026');
    d1 = await login('drv1', 'drv1-Pass-2026'); d2 = await login('drv2', 'drv2-Pass-2026'); fb = await login('fb', 'fb-Pass-2026');
  });
  it('в перечне 8 стартовых пунктов; чужие отметки не видны; без метро — отказ', async () => {
    const a = await (await call('/api/metro/work/training', { token: d1 })).json();
    expect(a.items).toHaveLength(8);
    expect(a.items.map((x) => x.key)).toEqual(['meeting', 'emergency', 'theory', 'coupling', 'shoes', 'autoblock', 'slope', 'climb']);
    expect(a.items.find((x) => x.key === 'shoes').title).toBe('Отжатие башмаков токоприёмника');
    expect((await call('/api/metro/work/training', { token: fb })).status).toBe(403);
    expect((await (await call('/api/metro/work/training/reminders', { token: fb })).json()).reminders).toEqual([]);
  });
  it('галочка и дата сохраняются на период; прошлый месяц не закрывает текущий; у второго машиниста пусто', async () => {
    const theory = (await (await call('/api/metro/work/training', { token: d1 })).json()).items.find((x) => x.key === 'theory');
    const meet = (await (await call('/api/metro/work/training', { token: d1 })).json()).items.find((x) => x.key === 'meeting');
    expect((await call('/api/metro/work/training', { method: 'PUT', token: d1, body: { item_id: theory.id, done: true, date: '2026-05-20' } })).status).toBe(200);
    const mid = await (await call('/api/metro/work/training', { token: d1 })).json();
    // если сейчас не май, отметка мая не снимает текущее напоминание по техучёбе
    const today = mid.today;
    if (!today.startsWith('2026-05')) expect(mid.reminders.some((x) => x.key === 'theory')).toBe(true);
    expect((await call('/api/metro/work/training', { method: 'PUT', token: d1, body: { item_id: theory.id, done: true, date: today } })).status).toBe(200);
    const after = await (await call('/api/metro/work/training', { token: d1 })).json();
    expect(after.reminders.some((x) => x.key === 'theory')).toBe(false);
    expect(after.marks.some((m) => m.item_id === theory.id && m.date === today)).toBe(true);
    expect((await call('/api/metro/work/training', { method: 'PUT', token: d1, body: { item_id: meet.id, done: true, date: today } })).status).toBe(200);
    expect((await (await call('/api/metro/work/training', { token: d1 })).json()).reminders.some((x) => x.key === 'meeting')).toBe(false);
    const other = await (await call('/api/metro/work/training', { token: d2 })).json();
    expect(other.marks).toEqual([]);
    expect(other.reminders.some((x) => x.key === 'theory')).toBe(true);
    expect((await call('/api/metro/work/training', { method: 'PUT', token: d1, body: { item_id: theory.id, done: false, date: today } })).status).toBe(200);
    expect((await (await call('/api/metro/work/training', { token: d1 })).json()).reminders.some((x) => x.key === 'theory')).toBe(true);
  });
  it('владелец добавляет и скрывает пункт; скрытый не приходит машинисту', async () => {
    const add = await j(await call('/api/metro/admin/work/training', { method: 'POST', token: owner, body: { title: 'Торможение', period: 'year' } }));
    expect(add.status).toBe(200); expect(add.id).toBeTruthy();
    const list = await (await call('/api/metro/work/training', { token: d1 })).json();
    expect(list.items.some((x) => x.title === 'Торможение')).toBe(true);
    expect((await call('/api/metro/admin/work/training/' + add.id, { method: 'PUT', token: owner, body: { hidden: 1 } })).status).toBe(200);
    expect((await (await call('/api/metro/work/training', { token: d1 })).json()).items.some((x) => x.title === 'Торможение')).toBe(false);
    expect((await call('/api/metro/admin/work/training', { method: 'POST', token: d1, body: { title: 'Секрет', period: 'month' } })).status).toBe(403);
  });
});
