// ТЗ 06.12.2026: расписание v3 (таблицы сайта обоих типов дня + ГПД), фазы табло, оборот, компактный формат.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { encodeSchedule, decodeSchedule, expandSchedule } from '../../web/src/lib/schedule-core.js';
import { buildRuns, boardState, turnPhases, lineMarkers, trainState, DWELL_TABLE, hhmmss } from '../../web/src/lib/train-phase.js';
const j = JSON.parse(execFileSync('node', [new URL('../seed/schedule/build3.mjs', import.meta.url).pathname], { maxBuffer: 1 << 26 }).toString());
const data = j.data;
const site = JSON.parse(readFileSync(new URL('../seed/schedule/weekday_site_2026-12-06.json', import.meta.url), 'utf8'));
const T = (h, m, s = 0) => h * 3600 + m * 60 + s;
const we = buildRuns(data, 'weekend'), wd = buildRuns(data, 'weekday');

describe('данные v3', () => {
  it('будни: минуты всех 16 списков = таблицы сайта (кроме исправленной опечатки Динамо II 12:05 → 12:15)', () => {
    for (const tr of ['I', 'II']) for (const [st, mins] of Object.entries(site[tr])) {
      const got = data.days.weekday[tr][st].map((x) => Math.floor(x / 60));
      const exp = tr === 'II' && st === 'dinamo' ? mins.map((m) => (m === 12 * 60 + 5 ? 12 * 60 + 15 : m)).sort((a, b) => a - b) : mins;
      expect(got, `${tr} ${st}`).toEqual(exp);
    }
    expect(data.disputed.some((d) => d.day === 'weekday' && d.station === 'dinamo' && d.kind === 'fixed')).toBe(true);
    expect(data.disputed.some((d) => d.day === 'weekday' && d.station === 'uralskaya')).toBe(false); // подтверждено владельцем 06.12: Уральская I 18:15 верно
  });
  it('модель маршрутов без замечаний автосверки (будни: все заходы в депо по ГПД; выходные: вся последовательность оборотов)', () => {
    expect(j.report.autocheck.weekday).toEqual([]);
    expect(j.report.autocheck.weekend).toEqual([]);
  });
  it('нумерация: I — нечётные, II — чётные, 51xx без пассажиров', () => {
    for (const day of ['weekday', 'weekend']) {
      const t = data.days[day].ops.trips;
      for (const x of t.filter((x) => x[2])) expect(x[0] % 2).toBe(x[3] ? 0 : 1);
      expect(t.filter((x) => !x[2]).every((x) => x[0] > 5100)).toBe(true);
    }
    expect(data.days.weekend.ops.trips.filter((x) => !x[2]).map((x) => x[0]).sort()).toEqual([5101, 5102, 5104]);
    expect(data.days.weekday.ops.trips.filter((x) => !x[2]).map((x) => x[0]).sort()).toEqual([5101, 5102, 5103]);
  });
  it('депо: выходов = заходов (будни 18, выходные 13)', () => {
    expect(data.days.weekday.ops.depot.exits.length).toBe(18); expect(data.days.weekday.ops.depot.entries.length).toBe(18);
    expect(data.days.weekend.ops.depot.exits.length).toBe(13); expect(data.days.weekend.ops.depot.entries.length).toBe(13);
    expect(lineMarkers(we, data.days.weekend.ops, T(30, 0), 11).depot).toBe(11);
  });
  it('компактный формат: кодирование и раскрытие без потерь, меньше по объёму', () => {
    const enc = encodeSchedule(JSON.parse(JSON.stringify(data)));
    expect(JSON.stringify(enc).length).toBeLessThan(JSON.stringify(data).length * 0.8);
    const back = decodeSchedule(JSON.parse(JSON.stringify(enc)));
    expect(back.days).toEqual(data.days);
    expect(expandSchedule(JSON.parse(JSON.stringify(enc))).days.weekday.I.kos).toEqual(data.days.weekday.I.kos);
  });
});

describe('фазы табло (стр. 3): контроль М6', () => {
  const run = we.runs.find((r) => r.track === 'I' && r.ev.some((e) => e.st === 'uralskaya' && e.D === T(10, 1, 40)));
  it('Уральская 10:01:40 → Динамо 10:03:30, стоянка 16 с, остановка 10:03:14, перегон 94 с', () => {
    const e = run.ev.find((x) => x.st === 'dinamo');
    expect(e.D).toBe(T(10, 3, 30)); expect(DWELL_TABLE.I.dinamo).toBe(16); expect(e.A).toBe(T(10, 3, 14)); expect(e.seg).toBe(94);
  });
  it('табло Динамо I по секундам', () => {
    const b = (h, m, s) => boardState(we, 'I', 'dinamo', T(h, m, s));
    expect(b(10, 2, 57).phase).toBe('approach');
    expect(b(10, 2, 58)).toMatchObject({ phase: 'arriving', cd: 16 });
    expect(b(10, 3, 14)).toMatchObject({ phase: 'dwell', cd: 16 }); expect(b(10, 3, 14).text).toContain('00:16');
    expect(b(10, 3, 29).text).toBe('Поезд на станции · до отправления 00:01');
    expect(b(10, 3, 30).phase).toBe('departing'); expect(b(10, 3, 37).text).toBe('Поезд отправляется');
    const nx = b(10, 3, 38); expect(nx.phase).toBe('approach'); expect(nx.A).toBeGreaterThan(T(10, 3, 38));
  });
  it('маркер М6 в 10:03:31 — «Поезд отправляется», в 10:02:00 — на перегоне', () => {
    expect(trainState(run, T(10, 3, 31)).label).toBe('Поезд отправляется');
    expect(trainState(run, T(10, 2, 0)).label).toBe('На перегоне');
  });
});

describe('оборот (стр. 5)', () => {
  it('контроль 10:13:00 → 10:17:00: 27 + 8 + 159 + 16 + 30 = 240', () => {
    const t = turnPhases(T(10, 13), T(10, 17));
    expect(t.move).toBe(159);
    expect(t.phases.map((p) => [hhmmss(p.from), hhmmss(p.to)])).toEqual([['10:12:44', '10:13:00'], ['10:13:00', '10:13:27'], ['10:13:27', '10:13:35'], ['10:13:35', '10:16:14'], ['10:16:14', '10:16:30'], ['10:16:30', '10:17:00'], ['10:17:00', '10:17:08']]);
  });
  it('короткие обороты: 3:00 → 109 с, 3:30 → 139 с, 3:33 → 142 с (посадка 20 с)', () => {
    expect(turnPhases(0, 180).move).toBe(109); expect(turnPhases(0, 210).move).toBe(139); expect(turnPhases(0, 213).move).toBe(142);
  });
  it('по графику выходного дня: М6 прибывает на Ботаническую 10:13:00, отправляется по II 10:17:00; в 10:14 — один маркер «На обороте»', () => {
    const r = we.runs.find((x) => x.track === 'I' && x.arr === T(10, 13));
    expect(r.next.dep).toBe(T(10, 17)); expect(r.next.board).toBe(30);
    const m = lineMarkers(we, data.days.weekend.ops, T(10, 14), 11).markers.filter((x) => x.where === 'turn' && x.run === r);
    expect(m.length).toBe(1);
    expect(boardState(we, 'I', 'bot', T(10, 13, 10)).text).toContain('Высадка');
    expect(boardState(we, 'I', 'bot', T(10, 13, 30)).text).toBe('Отправляется под оборот');
  });
});

describe('начало и конец движения, нет данных', () => {
  it('до первого рейса — время первого прибытия; после последнего + 8 с — «Движение завершено»', () => {
    expect(boardState(wd, 'I', 'dinamo', T(4, 0)).phase).toBe('first');
    expect(boardState(wd, 'I', 'dinamo', T(4, 0)).text).toMatch(/^Первое прибытие в 05:5/);
    const last = data.days.weekday.I.dinamo.at(-1);
    expect(boardState(wd, 'I', 'dinamo', last + 7).phase).toBe('departing');
    expect(boardState(wd, 'I', 'dinamo', last + 8).text).toBe('Движение завершено');
    expect(boardState(null, 'I', 'dinamo', 0).text).toBe('Нет данных');
  });
});

describe('обороты на конечных (прибытие и следующее отправление того же маршрута)', () => {
  it('схема берёт прибытие из ops (порейсово), а не только фиксированный хвост', () => {
    const r = wd.runs.find((x) => x.p && x.track === 'I' && x.dep === 20940);
    expect(r).toBeTruthy();
    const o = data.days.weekday.ops.trips.find((t) => t[3] === 0 && t[4] === 20940 && t[2]);
    expect(r.arr).toBe(o[4] + o[5]);
  });
  it('большинство оборотов 3 или 4 минуты; сопоставление по маршруту', () => {
    const cnt = (m) => m.runs.filter((r) => r.p && r.turn != null);
    const weT = cnt(we), wdT = cnt(wd);
    expect(weT.length).toBeGreaterThan(200); expect(wdT.length).toBeGreaterThan(300);
    const min = (xs) => xs.reduce((h, r) => { const k = Math.round(r.turn / 60); h[k] = (h[k] || 0) + 1; return h; }, {});
    const wh = min(weT), dh = min(wdT);
    expect(wh[4]).toBeGreaterThan(200);
    expect((dh[3] || 0) + (dh[4] || 0)).toBeGreaterThan(200);
  });
});
