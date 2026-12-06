// Контрольные примеры ТЗ «Личный кабинет» (стр. 4, 10–15) и производственного календаря (стр. 11).
import { describe, it, expect } from 'vitest';
import { hourlyRate, computeMonth, computeAdvance, seniorityOn, serviceYears, rub } from '../../web/src/lib/payroll.js';
import { normsFromXmlcalendar, checkPublished } from '../../web/src/lib/normcal.js';
import { typeOf, parseTabel, sumTabel } from '../../web/src/lib/shifts-core.js';

const OCT = { month: '2026-10', tariff: 60501, quarterNorm: 511, monthNorm: 176, profile: { seniority_start: '2024-05-01', union_member: true } };
describe('ставка и оклад (стр. 10)', () => {
  it('IV квартал 2026: оклад по норме 62 513,75 / 56 475,49 / 62 513,75; итого 181 503,00 до округления', () => {
    const C = hourlyRate(60501, 511);
    expect([176, 159, 176].map((n) => rub(C * n))).toEqual([62513.75, 56475.49, 62513.75]);
    expect(rub(C * 511)).toBe(181503);
  });
  it('вид 7: октябрь 93,30 ч → 33 139,39; сентябрь 115,60 ч при норме квартала 528 → 39 738,16', () => {
    expect(rub(hourlyRate(60501, 511) * 93.3)).toBe(33139.39);
    expect(rub(hourlyRate(60501, 528) * 115.6)).toBe(39738.16);
  });
});
describe('октябрь 2026 по квитку (стр. 12–15)', () => {
  const r = computeMonth({ ...OCT, override: { tabel: 93.3, night: 15.6, evening: 35.7, split: 59.3 } });
  const L = Object.fromEntries(r.lines.map((l) => [l.code, l.amount]));
  it('все виды совпадают с квитком', () => {
    expect(L['7']).toBe(33139.39); expect(L['26']).toBe(2172.07); expect(L['90']).toBe(2840.40); expect(L['161/162']).toBe(7077.13);
    expect(L['57']).toBe(3976.73); expect(L['49']).toBe(4453.93); expect(L['11']).toBe(19682.29); expect(L['44']).toBe(11001.29);
  });
  it('база премии 49 205,72; база РК 73 341,94', () => { expect(r.bonus.base).toBe(49205.72); expect(r.district.base).toBe(73341.94); });
  it('галочка на сверхурочные в октябре ничего не меняет (сверхурочных нет)', () => {
    expect(computeMonth({ ...OCT, override: { tabel: 93.3, night: 15.6, evening: 35.7, split: 59.3 }, bonus_overtime: true }).bonus.amount).toBe(19682.29);
  });
  it('остаток: 216 069,10 − 30 210,04 − 38 554,77 − 3 449,37 − 111 152,50 = 32 702,42', () => {
    const x = computeMonth({ ...OCT, override: { tabel: 93.3, night: 15.6, evening: 35.7, split: 59.3 },
      confirmed: { extra: [{ code: '113', title: 'Больничный за счёт работодателя', amount: 3965.37, union: false }, { code: '108.109', amount: 61325.04 }, { code: '108.109', amount: 66435.46 }, { code: '114.115', title: 'Больничный', amount: 0 }] },
      paid: { advance: 38554.77, interim: [{ amount: 3449.37 }, { amount: 111152.50 }] } });
    expect(x.accrued).toBe(216069.10);
    expect(x.withholding.ndfl).toBe(28089); expect(x.withholding.union).toBe(2121.04); expect(x.withholding.total).toBe(30210.04);
    expect(x.remainder).toBe(32702.42);
  });
});
describe('сентябрь 2026: премия и галочка (стр. 14)', () => {
  const S = { month: '2026-09', tariff: 60501, quarterNorm: 528, monthNorm: 176, override: { tabel: 115.6, night: 12.6, evening: 36, split: 71.2 }, profile: { seniority_start: '2024-05-01', union_member: true },
    confirmed: { overtime_hours: 6.5 } };
  it('галочка снята: база 57 200,41 → 22 880,16', () => { const r = computeMonth(S); expect(r.bonus.base).toBe(57200.41); expect(r.bonus.amount).toBe(22880.16); });
  it('галочка установлена: (57 200,41 + 2 502,54 × 2) × 40% = 24 882,20; РК 13 954,37; начислено 106 983,48; остаток 51 971,88', () => {
    const r = computeMonth({ ...S, bonus_overtime: true, confirmed: { ...S.confirmed, ndfl: 13907 }, paid: { advance: 40034.77 } });
    expect(r.bonus.amount).toBe(24882.20);
    expect(r.district.amount).toBe(13954.37);
    expect(r.accrued).toBe(106983.48);
    expect(r.withholding.union).toBe(1069.83);
    expect(r.withholding.total).toBe(14976.83);
    expect(r.remainder).toBe(51971.88);
  });
  it('выслуга считается сама: 5 340,81 + 12% × (2 502,54 × 2) = 5 941,42 (без ручного ввода)', () => {
    const l = computeMonth(S).lines.find((x) => x.code === '49');
    expect(l.amount).toBe(5941.42); expect(l.hours_part).toBe(5340.81); expect(l.overtime_part).toBe(600.61);
    expect(l.confirmed).toBeFalsy(); expect(l.note).toBeFalsy();
    // авто-суммы сверхурочных С × ч × 1,12 совпадают с квитком
    expect(computeMonth(S).lines.filter((x) => x.code === '72.74' || x.code === '73.76').map((x) => x.amount)).toEqual([2502.54, 2502.54]);
  });
  it('полная сверка сентября: начислено 106 983,48; профвзнос 1 069,83; остаток при фактическом НДФЛ и авансе — 51 971,88', () => {
    const auto = computeMonth({ ...S, bonus_overtime: true, paid: { advance: 40034.77 } });
    const L = Object.fromEntries(auto.lines.map((l) => [l.code, l.amount]));
    expect(L['7']).toBe(39738.16);
    expect(L['26']).toBe(1697.88);
    expect(L['57']).toBe(4768.58);
    expect(L['90']).toBe(2772.05);
    expect(L['161/162']).toBe(8223.74);
    expect(L['72.74']).toBe(2502.54); expect(L['73.76']).toBe(2502.54);
    expect(L['49']).toBe(5941.42);
    expect(L['11']).toBe(24882.20);
    expect(auto.bonus.base).toBe(62205.49);
    expect(auto.district.amount).toBe(13954.37);
    expect(auto.accrued).toBe(106983.48);
    expect(auto.withholding.union).toBe(1069.83);
    // НДФЛ: 13% от 106 983,48 = 13 907,8524 → 13 908 ₽; в квитке 13 907 (1 ₽) — необязательное уточнение
    expect(auto.withholding.ndfl_calc).toBe(13908);
    expect(auto.withholding.ndfl).toBe(13908);
    expect(auto.remainder).toBe(51970.88);
    const slip = computeMonth({ ...S, bonus_overtime: true, confirmed: { overtime_hours: 6.5, ndfl: 13907 }, paid: { advance: 40034.77 } });
    expect(slip.withholding.ndfl).toBe(13907);
    expect(slip.withholding.total).toBe(14976.83);
    expect(slip.remainder).toBe(51971.88);
  });
});
describe('выслуга (стр. 13)', () => {
  it('шкала и молодой специалист только вручную', () => {
    expect(seniorityOn({ seniority_start: '2026-03-01' }, '2026-10-10').pct).toBe(0);
    expect(seniorityOn({ seniority_start: '2026-03-01', young_specialist: true }, '2026-10-10').pct).toBe(10);
    expect(seniorityOn({ seniority_start: '2024-05-01' }, '2026-10-10').pct).toBe(12);
    expect(seniorityOn({ seniority_start: '2016-10-11' }, '2026-10-10').pct).toBe(19);
    expect(seniorityOn({ seniority_start: '2016-10-10' }, '2026-10-10').pct).toBe(21);
    expect(seniorityOn({ seniority_start: '1990-01-01' }, '2026-10-10').pct).toBe(25);
    expect(serviceYears('2001-10-10', '2026-10-10')).toBe(25);
  });
  it('смена процента в середине месяца раскладывается по датам', () => {
    const days = [{ date: '2026-10-05', tabel: 10 }, { date: '2026-10-20', tabel: 10 }];
    const r = computeMonth({ month: '2026-10', tariff: 60501, quarterNorm: 511, days, profile: { seniority_start: '2023-10-15' } });
    const C = hourlyRate(60501, 511);
    expect(r.lines.find((l) => l.code === '49').amount).toBe(rub((C * 10 * 0.12 + C * 10 * 0.15) * 1.12));
  });
});
describe('табель (стр. 4)', () => {
  it('2.06 — Дневная; две смены по 3,6 ч = 7,2 ч; запятая и точка; пусто ≠ 0', () => {
    expect(typeOf('2.06').label).toBe('Дневная'); expect(typeOf('1_02').label).toBe('Утренняя'); expect(typeOf('3.08').label).toBe('Ночная'); expect(typeOf('5101').conflict).toBe(true);
    expect(parseTabel('3,6')).toEqual({ ok: true, value: '3.6' }); expect(parseTabel('3.6').value).toBe('3.6'); expect(parseTabel('').value).toBeNull(); expect(parseTabel('0').value).toBe('0'); expect(parseTabel('abc').ok).toBe(false);
    expect(sumTabel(['3.6', '3.6'])).toBe(7.2);
    expect(sumTabel(Array(10).fill('0.1'))).toBe(1);
    expect(rub(hourlyRate(60501, 511) * sumTabel(['3.6', '3.6']))).toBe(rub(hourlyRate(60501, 511) * 7.2));
  });
  it('аванс 1–15: без премии и выслуги, с РК', () => {
    const a = computeAdvance({ month: '2026-10', tariff: 60501, quarterNorm: 511, days: [{ date: '2026-10-03', tabel: 8, night: 2 }, { date: '2026-10-20', tabel: 8 }], profile: { seniority_start: '2020-01-01' } });
    expect(a.hours).toBe(8); expect(a.lines.some((l) => l.code === '11' || l.code === '49')).toBe(false); expect(a.district).toBeGreaterThan(0);
  });
});
describe('производственный календарь (стр. 11)', () => {
  it('2026: I 440, II 493, III 528, IV 511, год 1972', () => {
    const days = { 1: '1,2,3,4,5,6,7,8,9+,10,11,17,18,24,25,31', 2: '1,7,8,14,15,21,22,23,28', 3: '1,7,8,9+,14,15,21,22,28,29', 4: '4,5,11,12,18,19,25,26,30*', 5: '1,2,3,8*,9,10,11+,16,17,23,24,30,31', 6: '6,7,11*,12,13,14,20,21,27,28', 7: '4,5,11,12,18,19,25,26', 8: '1,2,8,9,15,16,22,23,29,30', 9: '5,6,12,13,19,20,26,27', 10: '3,4,10,11,17,18,24,25,31', 11: '1,3*,4,7,8,14,15,21,22,28,29', 12: '5,6,12,13,19,20,26,27,31+' };
    const n = normsFromXmlcalendar({ year: 2026, months: Object.entries(days).map(([m, d]) => ({ month: Number(m), days: d })) }, 2026);
    expect(n.quarters).toEqual([440, 493, 528, 511]); expect(n.year_total).toBe(1972); expect(checkPublished(n).ok).toBe(true);
    expect(n.months.slice(9).map((x) => x.norm)).toEqual([176, 159, 176]);
  });
  it('битые данные не принимаются', () => {
    expect(() => normsFromXmlcalendar({ year: 2026, months: [] }, 2026)).toThrow();
    expect(() => normsFromXmlcalendar({ year: 2025, months: [] }, 2026)).toThrow();
  });
});
