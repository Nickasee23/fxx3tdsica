// ТЗ 06.12, стр. 6–9: личный кабинет (доступ на сервере), квартал, дополнительная смена, снижение премии, сверка листка; доп. задачи по листку машиниста Б.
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

import { applyBonusCut, quarterBalance, extraScenario, extraShiftHours, serviceAt, slipStatus } from '../../web/src/lib/pay-extra.js';
import { computeMonth, slipDiff, ndflYear } from '../../web/src/lib/payroll.js';
import { barankaNotes } from '../../web/src/lib/sheets-core.js';

let env, owner, adm, d1, d2, d2id;
const call = (path, { method = 'GET', token, body } = {}) => app.fetch(new Request('https://api.test' + path, {
  method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.1.1.1', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
const login = async (l, p) => (await (await call('/api/auth/login', { method: 'POST', body: { login: l, password: p } })).json()).token;
beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  env = { ALLOWED_ORIGINS: '*', DB: makeD1(), KV: makeKV() };
  const mk = async (l, owner0) => env.DB.raw.prepare('INSERT INTO users (login, full_name, password_hash, is_owner) VALUES (?,?,?,?) RETURNING id').get(l, l, await hashPassword(l + '-Pass-2026'), owner0 ? 1 : 0).id;
  await mk('owner', 1);
  const a = await mk('adm'), x1 = await mk('drv1'); d2id = await mk('drv2');
  env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code='admin'").run(a);
  for (const u of [x1, d2id, a]) env.DB.raw.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE section='metro' ORDER BY id LIMIT 1").run(u);
  env.DB.raw.prepare("INSERT INTO shift_entries (user_id, date, kind, data) VALUES (?, '2026-11-03', 'shift', '{}')").run(d2id);
  owner = await login('owner', 'owner-Pass-2026'); adm = await login('adm', 'adm-Pass-2026'); d1 = await login('drv1', 'drv1-Pass-2026'); d2 = await login('drv2', 'drv2-Pass-2026');
});
describe('личный кабинет: доступ проверяется на сервере (стр. 6)', () => {
  it('сотрудник видит только свои данные', async () => {
    const r = await call('/api/metro/work/cabinet?year=2026', { token: d2 });
    expect(r.status).toBe(200); const j = await r.json(); expect(j.user_id).toBe(d2id); expect(j.entries.length).toBe(1);
    expect((await call(`/api/metro/work/cabinet?user_id=${d2id}`, { token: d1 })).status).toBe(403);
    expect((await call(`/api/metro/work/pay/month?m=2026-11&user_id=${d2id}`, { token: d1 })).status).toBe(403);
  });
  it('дополнительный администратор не видит данные другого сотрудника; главный — видит', async () => {
    expect((await call(`/api/metro/work/cabinet?user_id=${d2id}`, { token: adm })).status).toBe(403);
    expect((await call(`/api/metro/work/shifts/month?m=2026-11&user_id=${d2id}`, { token: adm })).status).toBe(403);
    expect((await (await call('/api/metro/admin/work/pay/users', { token: adm })).json()).items).toEqual([]);
    const r = await (await call(`/api/metro/work/cabinet?user_id=${d2id}&year=all`, { token: owner })).json();
    expect(r.user_id).toBe(d2id); expect(r.range.n).toBe(1);
  });
  it('снижение премии хранится на сотрудника и месяц, только 0–100', async () => {
    expect((await call('/api/metro/work/pay/slip', { method: 'PUT', token: d1, body: { month: '2026-11', lines: { bonus_cut_pct: 150 } } })).status).toBe(400);
    expect((await call('/api/metro/work/pay/slip', { method: 'PUT', token: d1, body: { month: '2026-11', lines: { bonus_cut_pct: 20 } } })).status).toBe(200);
    expect((await (await call('/api/metro/work/pay/month?m=2026-11', { token: d1 })).json()).slip.bonus_cut_pct).toBe(20);
    expect((await (await call('/api/metro/work/pay/month?m=2026-11', { token: d2 })).json()).slip.bonus_cut_pct).toBeUndefined();
  });
});
describe('контрольные примеры ТЗ 06.12 (стр. 7–9)', () => {
  it('квартал: 511 ч, первый месяц 150/180 → остаток 331, норма оставшихся 361, на 30 ч меньше', () => {
    const q = quarterBalance(511, [{ ym: '2026-10', norm: 150, fact: 180, complete: true }, { ym: '2026-11', norm: 180, fact: 0 }, { ym: '2026-12', norm: 181, fact: 0 }]);
    expect(q.remaining).toBe(331); expect(q.restNorm).toBe(361); expect(q.planDelta).toBe(-30); expect(q.over).toBe(0);
    expect(quarterBalance(null, [{ fact: 10 }]).status).toBe('Норма уточняется');
    expect(quarterBalance(100, [{ norm: 100, fact: 120, complete: true }]).over).toBe(20);
  });
  it('дополнительная смена: 8 ч × 300 ₽, было 45 000 → 47 400 (+2 400)', () => {
    const stub = (inp) => { const h = inp.days.reduce((s, d) => s + d.tabel, 0); const a = h * 300; return { accrued: a, hours: { tabel: h }, withholding: { total: 0 }, lines: [{ code: '7', title: 'Оклад', amount: a }] }; };
    const input = { days: [{ date: '2026-11-02', tabel: 150 }] };
    const r = extraScenario(stub, input, { date: '2026-11-07', tabel: 8 });
    expect(r.now.accrued).toBe(45000); expect(r.with.accrued).toBe(47400); expect(r.diff.accrued).toBe(2400); expect(r.diff.hours).toBe(8);
    expect(input.days.length).toBe(1); // табель не меняется
    expect(extraScenario(stub, input, { date: '2026-11-02', tabel: 8 }).conflict).toMatch(/уже есть работа/);
    expect(extraShiftHours({ start: '18:00', end: '02:00' }, { evening: { start: '16:00', end: '22:00' } })).toMatchObject({ tabel: 8, night: 4, evening: 4, crossesMidnight: true });
  });
  it('снижение премии: 50 000 × 40 % = 20 000; 20 % → 16 000; 100 % → 0; 0 % → 20 000; 120 % — ошибка', () => {
    expect(applyBonusCut(20000, 20)).toMatchObject({ amount: 16000, cut: 4000 });
    expect(applyBonusCut(20000, 100).amount).toBe(0); expect(applyBonusCut(20000, 0).amount).toBe(20000);
    expect(applyBonusCut(20000, 120).error).toBeTruthy();
  });
  const SEPT = { month: '2026-09', tariff: 60501, quarterNorm: 528, monthNorm: 176, override: { tabel: 171.7, night: 19.7, evening: 47.1, split: 93.4 }, profile: { seniority_start: '1999-01-01', cls: 3 } };
  it('снижение премии в расчёте месяца применяется один раз, после правила сверхурочных', () => {
    const a = computeMonth(SEPT), b = computeMonth({ ...SEPT, confirmed: { bonus_cut_pct: 20 } });
    expect(b.bonus.calc).toBe(a.bonus.calc); expect(b.bonus.amount).toBe(Math.round(a.bonus.calc * 0.8 * 100) / 100);
    expect(b.lines.find((l) => l.code === '7').amount).toBe(a.lines.find((l) => l.code === '7').amount);
  });
  it('листок машиниста Б (сентябрь): класс — вид 25, профсоюз не предполагается, подсказка о базе премии', () => {
    const r = computeMonth(SEPT);
    const cls = r.lines.find((l) => l.code === '25'); expect(cls.amount).toBe(3305.28);
    expect(r.withholding.union).toBe(0); expect(r.withholding.union_known).toBe(false);
    const L = Object.fromEntries(r.lines.map((l) => ['q_' + l.code.replace(/[^0-9a-z]/gi, '_'), l.amount]));
    const d = slipDiff(r, { ...L, q_11: 36916.06 });
    expect(d.hints[0]).toMatch(/база премии в листке на 5\s810,0\d\s₽ больше — проверьте неучтённое начисление или введите корректировку премии/);
  });
  it('НДФЛ: 15 % с дохода свыше 2,4 млн за год', () => {
    expect(ndflYear(2400000)).toBe(312000); expect(ndflYear(2500000)).toBe(312000 + 15000);
    const r = computeMonth({ ...SEPT, ytd: { income_prev: 2400000, ndfl_prev: 312000 } });
    expect(r.withholding.ndfl_calc).toBe(Math.round(r.accrued * 0.15)); expect(r.withholding.ndfl_high).toBe(true);
  });
  it('стаж в кабинете: непрерывный и общий с начальным значением; статусы сверки', () => {
    const s = serviceAt({ seniority_start: '2024-05-01', service_initial_years: 3, service_initial_months: 2, service_initial_date: '2024-05-01' }, '2026-12-06');
    expect(s.continuous).toEqual({ y: 2, m: 7 }); expect(s.general).toEqual({ y: 5, m: 9 });
    expect(slipStatus({ amount: 10 }, 10)).toBe('ok'); expect(slipStatus({ amount: 10 }, 11)).toBe('diff'); expect(slipStatus({ amount: 5, extra: true }, 5)).toBe('manual'); expect(slipStatus(null, 3)).toBe('unclear');
  });
});

describe('примечание под раскладкой (стр. 11)', () => {
  it('правит только главный администратор; правка одной записи не трогает другие', async () => {
    const items = [{ code: '1.04', n: 2, time: '12:40', taker: '2.02' }, { code: '1.05', n: 1, time: '09:10', taker: '2.03' }];
    expect((await call('/api/metro/info/barank_notes', { method: 'PUT', token: adm, body: { items } })).status).toBe(403);
    const r = await (await call('/api/metro/info/barank_notes', { method: 'PUT', token: owner, body: { items } })).json();
    expect(r.items.length).toBe(2);
    const fixed = r.items.map((x) => (x.code === '1.04' ? { ...x, n: 1 } : x));
    await call('/api/metro/info/barank_notes', { method: 'PUT', token: owner, body: { items: fixed } });
    const got = (await (await call('/api/metro/info/barank_notes', { token: d1 })).json()).value.items;
    expect(got.find((x) => x.code === '1.04').n).toBe(1); expect(got.find((x) => x.code === '1.05')).toEqual(r.items[1]);
    expect(barankaNotes('1.04', {}, got)[0].text).toBe('В 12:40 1-ю «баранку» явки 1.04 забирает явка 2.02');
    expect(barankaNotes('9.99', {}, got)).toEqual([]); // нет примечаний — блок скрыт
  });
});
describe('«Проект Тьма» — только владелец', () => {
  it('API: владельцу 200, остальным 404', async () => {
    expect((await call('/api/dark', { token: owner })).status).toBe(200);
    expect((await call('/api/dark', { token: d1 })).status).toBe(404);
    expect((await call('/api/dark', { token: adm })).status).toBe(404);
    expect((await call('/api/dark')).status).toBe(401);
  });
});
describe('снимки закрытых месяцев', () => {
  const snap = (month, accrued = 1000) => ({ month, snapshot: { input: { month, tariff: 60501 }, result: { lines: [{ code: '7', amount: accrued }], accrued, remainder: accrued - 100 }, slip: { advance: 5 }, profile: { cls: 3 }, formula_version: 'pay-test' } });
  const post = (path, token, body, q = '') => call(`/api/metro/work/pay/${path}${q}`, { method: 'POST', token, body });
  it('нельзя закрыть незаконченный месяц и месяц без расчёта', async () => {
    const now = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 7);
    expect((await post('close', d1, snap(now))).status).toBe(400);
    expect((await post('close', d1, { month: '2026-10', snapshot: {} })).status).toBe(400);
  });
  it('закрытие → снимок хранится, повторное закрытие блокируется, правки замороженных полей игнорируются', async () => {
    expect((await post('close', d1, snap('2026-10'))).status).toBe(200);
    expect((await post('close', d1, snap('2026-10'))).status).toBe(409);
    const r = await (await call('/api/metro/work/pay/snapshot?m=2026-10', { token: d1 })).json();
    expect(r.closed).toBe(true); expect(r.snapshot.result.accrued).toBe(1000); expect(r.snapshot.version).toBe(1); expect(r.current.formula_version).toBe('pay-test');
    await call('/api/metro/work/pay/slip', { method: 'PUT', token: d1, body: { month: '2026-10', lines: { advance: 777, q_7: 55 } } });
    const s = (await (await call('/api/metro/work/pay/month?m=2026-10', { token: d1 })).json()).slip;
    expect(s.q_7).toBe(55); expect(s.advance).toBeUndefined(); // advance не записан: месяц закрыт
  });
  it('чужой сотрудник и доп. администратор не видят и не открывают; сам сотрудник открывает — история сохраняется', async () => {
    expect((await (await call('/api/metro/work/pay/snapshot?m=2026-10', { token: d2 })).json()).closed).toBe(false);
    expect((await post('reopen', d2, { month: '2026-10' })).status).toBe(409); // у d2 нет закрытого месяца
    const uid1 = (await (await call('/api/auth/me', { token: d1 })).json()).user?.id;
    expect((await post('reopen', adm, { month: '2026-10' }, `?user_id=${uid1}`)).status).toBe(403);
    expect((await post('reopen', d1, { month: '2026-10', note: 'ошибка в часах' })).status).toBe(200);
    expect((await (await call('/api/metro/work/pay/snapshot?m=2026-10', { token: d1 })).json()).closed).toBe(false);
    expect((await post('close', d1, snap('2026-10', 2000))).status).toBe(200);
    const r = await (await call('/api/metro/work/pay/snapshot?m=2026-10', { token: d1 })).json();
    expect(r.snapshot.version).toBe(2); expect(r.snapshot.result.accrued).toBe(2000); expect(r.history.map((h) => h.version)).toEqual([2, 1]); expect(r.history[1].status).toBe('reopened');
    const o = await post('reopen', owner, { month: '2026-10' }, `?user_id=${uid1}`); expect(o.status).toBe(200); // владелец тоже может
  });
});
import { mapSlip, mergeMapped, extractJson, rowsFromText, num as ocrNum } from '../../web/src/lib/slip-ocr.js';
describe('распознавание листка: разбор и поля сверки', () => {
  const ocr = { month: '2026-10', rows: [{ code: '7', amount: '27 669,44' }, { code: '161', amount: 1000 }, { code: '162', amount: 52.33 }, { code: '113', amount: 13209.18 }, { code: '85.285', amount: 16609.44 }, { code: '999', title: 'Что-то', amount: 5 }, { code: '11', amount: 17030.75 }, { code: '11', amount: 1 }], accrued: 101836.57, ndfl: 13239, paid: '88 597,57' };
  it('коды раскладываются по полям; 161+162 суммируются; 113 и 85.285 — вручную без РК и профвзноса', () => {
    const m = mapSlip(ocr);
    expect(m.fields.q_7).toBe(27669.44); expect(m.fields.q_161_162).toBe(1052.33); expect(m.fields.q_11).toBe(17030.75);
    expect(m.fields.ndfl).toBe(13239); expect(m.fields.q_accrued).toBe(101836.57); expect(m.fields.q_paid).toBe(88597.57);
    expect(m.extra).toEqual([{ code: '113', title: expect.any(String), amount: 13209.18, district: false, union: false }, { code: '85.285', title: expect.any(String), amount: 16609.44, district: false, union: false }]);
    expect(m.unmatched.map((x) => x.code)).toEqual(['999', '11']); // неизвестный код и повтор — на проверку человеку
  });
  it('несколько фото: первое значение остаётся, расхождение попадает в «не распознано»; разбор ответов модели', () => {
    const a = mapSlip({ rows: [{ code: '7', amount: 1 }] }), b = mapSlip({ rows: [{ code: '7', amount: 2 }, { code: '25', amount: 3 }] });
    const mm = mergeMapped([a, b]); expect(mm.fields.q_7).toBe(1); expect(mm.fields.q_25).toBe(3); expect(mm.unmatched.length).toBe(1);
    expect(extractJson('```json\n{"rows":[{"code":"7","amount":5}]}\n```').rows[0].amount).toBe(5); expect(extractJson('нет json')).toBe(null);
    expect(rowsFromText('7 Оплата по окладу 59 022,85\n25 Класс 3 305,28')).toEqual([{ code: '7', title: 'Оплата по окладу', amount: 59022.85 }, { code: '25', title: 'Класс', amount: 3305.28 }]);
    expect(ocrNum('1 234,50 ₽')).toBe(1234.5); expect(ocrNum('abc')).toBe(null);
  });
  it('сервер: чужой формат и размер отклоняются, без ИИ — понятная ошибка; ничего не сохраняется', async () => {
    expect((await call('/api/metro/work/pay/ocr', { method: 'POST', token: d1, body: { image: 'data:text/html;base64,AAAA' } })).status).toBe(503); // в тестах нет привязки AI
    expect((await call('/api/metro/work/pay/ocr', { method: 'POST', body: { image: 'x' } })).status).toBe(401);
    expect((await call('/api/metro/work/pay/ocr?user_id=1', { method: 'POST', token: d1, body: { image: 'data:image/jpeg;base64,AAAA' } })).status).toBe(403);
  });
});
import { templateExtra, extraScenario } from '../../web/src/lib/pay-extra.js';
import { computeMonth } from '../../web/src/lib/payroll.js';
describe('дополнительная смена из каталога', () => {
  const opts = { night: { start: '22:00', end: '06:00' }, evening: { start: '18:00', end: '22:00' }, holidays: new Set(), fullSpan: true, splitAuto: true };
  const night = { code: '331', segments: [{ start: '20:00', end: '08:00' }], breaks: [], extra: [] };
  const split = { code: '215', segments: [{ start: '06:00', end: '10:00' }, { start: '15:00', end: '19:00' }], breaks: [], extra: [] };
  it('ночная смена 30.09 → 01.10 делится между месяцами и кварталами', () => {
    const t = templateExtra('2026-10', [], night, '2026-09-30', opts);
    expect(t.crossesMonth).toBe(true); expect(t.crossesQuarter).toBe(true); expect(t.inMonth).toBe(true);
    expect(t.months.map((m) => m.month)).toEqual(['2026-09', '2026-10']);
    expect(t.months[0].work).toBe(4); expect(t.months[1].work).toBe(8); expect(t.months[0].night + t.months[1].night).toBe(8);
    expect(t.months[0].tabel).toBe(12); expect(t.months[1].tabel).toBe(0); // табель — на месяц даты начала
    expect(t.day.night).toBe(t.months[1].night); // в октябрьский расчёт попадает только октябрьская часть
  });
  it('смена внутри месяца не делится; разрыв внутри смены виден', () => {
    const t = templateExtra('2026-10', [], split, '2026-10-10', opts);
    expect(t.crossesMonth).toBe(false); expect(t.splitHours).toBe(5); expect(t.paidHours).toBe(8);
    expect(t.day.tabel).toBe(8);
  });
  it('смена другого месяца не затрагивает выбранный; смена 31.12 → 01.01 — другой год и квартал', () => {
    expect(templateExtra('2026-11', [], split, '2026-10-10', opts).inMonth).toBe(false);
    const t = templateExtra('2027-01', [], night, '2026-12-31', opts); expect(t.quarters).toEqual(['2026-Q4', '2027-Q1']); expect(t.inMonth).toBe(true);
  });
  it('прогноз по каталогу меняет начисления (полный пересчёт месяца)', () => {
    const t = templateExtra('2026-10', [], night, '2026-10-10', opts);
    const input = { month: '2026-10', tariff: 60501, quarterNorm: 480, monthNorm: 168, days: [], parts: [], profile: { cls: 3 } };
    const r = extraScenario(computeMonth, input, t.day);
    expect(r.error).toBeUndefined(); expect(r.with.hours).toBeGreaterThan(r.now.hours); expect(r.diff.accrued).toBeGreaterThan(0);
    const c = extraScenario(computeMonth, input, templateExtra('2026-10', [], night, '2026-09-30', opts).day); // табель — в сентябре, ночные часы — в октябре
    expect(c.diff.hours).toBe(0); expect(c.diff.accrued).toBeGreaterThan(0);
  });
});
