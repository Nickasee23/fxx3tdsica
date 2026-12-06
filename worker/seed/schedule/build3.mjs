// Сборка версии расписания v3 (ТЗ 06.12.2026): обе таблицы дня — станционные таблицы сайта, маршруты/номера/депо — ГПД (все часы).
// node build3.mjs > /tmp/v3.json   (gen_sql3.mjs пишет schedule_v3.sql)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { STATIONS, SECONDS, ARRIVE } from '../../../web/src/lib/schedule-core.js';
import { DWELL_TABLE } from '../../../web/src/lib/train-phase.js';
import { simulate, toOps } from './ops3.mjs';
import { weekdayDay, WEEKDAY_NOTES } from './weekday3.mjs';
import { applyGpdArrivals, loadWeekdayBotGpd, listTurns, summarize } from './turns.mjs';
const rd = (f) => JSON.parse(readFileSync(new URL('./' + f, import.meta.url), 'utf8'));
const v1 = rd('schedule_v1.json').data;
const wdIn = rd('weekday_gpd3.json'), weIn = rd('weekend_gpd.json');
const wd = weekdayDay();
const we = { day: v1.days.weekend, flags: (v1.disputed || []).map((d) => ({ track: d.track, station: d.station, sec: d.sec, why: d.why + ' — требует сверки', kind: 'conflict' })) };
const ARR = { weekday: { I: 120, II: 120 }, weekend: { I: ARRIVE.I.sec, II: ARRIVE.II.sec } };
const sims = { weekday: simulate(wd.day, wdIn, ARR.weekday), weekend: simulate(we.day, weIn, ARR.weekend) };
const sheetsWd = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 5), 'IMG_' + (4343 + i)]));
const days = {
  weekday: { ...wd.day, ops: toOps(sims.weekday, wdIn), arrive: ARR.weekday, sheets: sheetsWd },
  weekend: { ...we.day, ops: toOps(sims.weekend, weIn), arrive: ARR.weekend, sheets: weIn.sheets },
};
const disputed = [...wd.flags.map((f) => ({ day: 'weekday', ...f })), ...we.flags.map((f) => ({ day: 'weekend', ...f }))];
const gpdBot = applyGpdArrivals({ days }, loadWeekdayBotGpd());
const turnRep = Object.fromEntries(['weekday', 'weekend'].map((d) => [d, summarize(listTurns(d, days[d].ops))]));

// сравнение с прежней версией v2 (будни были расчётными)
let cmp = null;
try {
  const old = JSON.parse(execFileSync('node', [new URL('./build.mjs', import.meta.url).pathname], { maxBuffer: 1 << 26 }).toString()).data.days.weekday;
  const exp = (o) => o; // v2 хранила только I.kos и II.bot; остальные — сдвиг по OFFSETS
  const site = rd('weekday_site_2026-12-06.json');
  const diff = (a, b) => a.reduce((n, x, i) => n + (Math.round(x / 60) !== b[i] ? 1 : 0), 0);
  cmp = { bot_II_changed: diff(exp(old.II.bot), site.II.bot), kos_I_changed: diff(old.I.kos, site.I.kos), total_II: site.II.bot.length };
} catch { cmp = null; }
const report = {
  generated: new Date().toISOString(),
  sources: { weekend: 'metro-ektb.ru, станционные таблицы выходного дня (05.12.2026) + ГПД выходного дня вариант № 6 (IMG_4321–4342)', weekday: 'станционные таблицы рабочего дня (скриншоты Никиты 06.12.2026, все 9 станций) + ГПД рабочего дня вариант № 6 (IMG_4343–4362)' },
  rows: ['weekday', 'weekend'].flatMap((d) => ['I', 'II'].flatMap((tr) => Object.entries(days[d][tr]).map(([st, a]) => ({ day: d, track: tr, station: st, source: a.length, disputed: disputed.filter((x) => x.day === d && x.track === tr && x.station === st).length })))),
  seconds_adjusted: wd.adj.reduce((m, a) => { const k = `${a.track} ${a.station} ${a.shift > 0 ? '+' : ''}${a.shift} с`; m[k] = (m[k] || 0) + 1; return m; }, {}),
  autocheck: { weekday: sims.weekday.warnings, weekend: sims.weekend.warnings },
  compare_v2: cmp, turns: turnRep, gpd_bot_arrivals_applied: gpdBot,
  numbering: 'Пассажирские поезда: I путь — нечётные 1, 3, 5 … по порядку отправления с «Проспекта Космонавтов»; II путь — чётные 2, 4, 6 … по порядку отправления с «Ботанической». 51xx — без пассажиров (5101, 5103 — выход из депо; 5102, 5104 — уход в депо). Маршрут — номер оборотного состава с ГПД (выход из депо с номером маршрута).',
  notes: [
    'Минуты — как на сайте. Секунды — справочник «станция + путь» (карточка М6 по выходному графику); в буднях, где минута сайта с ним несовместима, секунда сдвинута внутри той же минуты (см. seconds_adjusted).',
    'Прибытие на конечную: выходные — Чкаловская +140 с, Уралмаш +120 с (карточка М6); будни — +120 с / +120 с (ход конечная—конечная 19:00 по ГПД) — требует сверки.',
    'Маршруты и номера поездов: очередь FIFO на конечных, проверена по подписям маршрутов ГПД (выходные — вся последовательность оборотов на Космонавтах; будни — маршруты всех 18 заходов в депо и 5102).',
    'Время по ССВ: выход ≈ 9 мин до отправления с Космонавтов, заход ≈ 8–8,5 мин — по ГПД, ± 1 мин — требует сверки.',
    'Оборот на конечной: отправление того же маршрута с соседнего пути минус прибытие. Прибытие на Ботаническую в будни — по ГПД (где отметка надёжная), иначе — предпоследняя станция плюс перегон (Чкаловская +140 с / Уралмаш +120 с; будни оба пути +120 с). Отправления — из таблиц сайта. Несопоставленные рейсы (выход из депо, конец суток) оставлены как были.',
    ...WEEKDAY_NOTES,
  ],
  coverage: { weekday: 'все 9 станций, оба пути — таблицы сайта; маршруты, номера, депо — ГПД (все часы 05–00)', weekend: 'все 9 станций, оба пути — таблицы сайта; маршруты, номера, депо — ГПД (все часы 05–00)' },
};
const data = { v: 3, tz: 'Asia/Yekaterinburg', stations: STATIONS, seconds: SECONDS, arrive: ARRIVE, dwell: DWELL_TABLE, days, disputed, status: { weekend: 'reconciled', weekday: 'reconciled' } };
process.stdout.write(JSON.stringify({ data, report }));
