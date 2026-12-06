import { describe, it, expect } from 'vitest';
import { dayCutHours, absenceCuts, applyCut, periodsOf, quarterKey } from '../../web/src/lib/absence-norm.js';

const cal = {
  // 2026: 1 мая — пятница, нерабочий; 30 апреля — четверг, сокращённый предпраздничный
  nonworking_days: ['2026-05-01', '2026-01-01', '2026-01-02', '2026-01-07', '2026-01-09'],
  short_days: ['2026-04-30', '2026-05-08'],
};
const e = (date, type, title) => ({ date, kind: 'dayoff', data: { absence: type, title: title || undefined } });

describe('вычет из нормы за отсутствие', () => {
  it('будни минус 8 часов, выходные норму не меняют', () => {
    // 9–15 марта 2026: пн–вс
    const days = ['2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14', '2026-03-15'];
    const c = absenceCuts(days.map((d) => e(d, 'sick')), cal);
    expect(days.map((d) => dayCutHours(d, cal).hours)).toEqual([8, 8, 8, 8, 8, 0, 0]);
    expect(c.hours).toBe(40); expect(c.byMonth['2026-03'].hours).toBe(40); expect(c.byMonth['2026-03'].days).toBe(5);
  });
  it('период через границу месяца и квартала делится по частям', () => {
    // 28.09.2026 пн … 02.10.2026 пт: сентябрь — 3-й квартал, октябрь — 4-й
    const days = ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02'];
    expect(days.map((d) => new Date(d + 'T12:00:00Z').getUTCDay())).toEqual([1, 2, 3, 4, 5]);
    const c = absenceCuts(days.map((d) => e(d, 'vacation')), cal);
    expect(c.byMonth['2026-09'].hours).toBe(24); expect(c.byMonth['2026-10'].hours).toBe(16);
    expect(quarterKey('2026-09')).toBe('2026-Q3'); expect(quarterKey('2026-10')).toBe('2026-Q4');
    expect(c.byQuarter['2026-Q3'].hours).toBe(24); expect(c.byQuarter['2026-Q4'].hours).toBe(16);
  });
  it('праздник внутри периода не вычитается; предпраздничный будний тоже минус 8 часов', () => {
    // 29.04 ср 8 + 30.04 чт 8 (предпраздничный) + 01.05 пт праздник 0
    const days = ['2026-04-29', '2026-04-30', '2026-05-01'];
    const c = absenceCuts(days.map((d) => e(d, 'study')), cal);
    expect(days.map((d) => dayCutHours(d, cal))).toEqual([
      { hours: 8, why: 'weekday' }, { hours: 8, why: 'weekday' }, { hours: 0, why: 'holiday' },
    ]);
    expect(c.hours).toBe(16); expect(c.byMonth['2026-04'].hours).toBe(16); expect(c.byMonth['2026-05'].hours).toBe(0);
  });
  it('личный выходной по графику норму не уменьшает; итоговая норма не ниже нуля', () => {
    const c = absenceCuts([{ date: '2026-03-09', kind: 'dayoff', data: {} }, e('2026-03-09', 'unpaid')], cal);
    expect(c.hours).toBe(8);
    expect(applyCut(168, 16)).toEqual({ official: 168, cut: 16, final: 152 });
    expect(applyCut(10, 16).final).toBe(0);
    const p = periodsOf(['2026-03-09', '2026-03-10', '2026-03-12'].map((d) => ({ date: d, type: 'sick', title: 'Больничный', hours: 8 })));
    expect(p).toHaveLength(2); expect(p[0].to).toBe('2026-03-10'); expect(p[1].from).toBe('2026-03-12');
  });
});
