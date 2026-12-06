// Оборот на конечной: отправление того же маршрута с соседнего пути минус прибытие на эту станцию
// (Ник, 06.12.2026). Прибытие — из ГПД, если есть надёжная отметка, иначе отправление с предпоследней + перегон.
// Отправление в обратную сторону — из таблиц опубликованного расписания. Несопоставленные рейсы не трогаем.
import { readFileSync } from 'node:fs';
import { hms, ARRIVE } from '../../../web/src/lib/schedule-core.js';

const M = (m) => Math.round(m * 60);
const MAX_TURN = 1800, MIN_RUN = 12 * 60, MAX_RUN = 28 * 60;

/** Применить прибытия с ГПД к ops.trips (путь I, прибытие на Ботаническую). Возвращает число правок. */
export function applyGpdArrivals(data, items) {
  const trips = data.days.weekday.ops.trips;
  let n = 0;
  for (const x of items || []) {
    const dep = M(x.prevKos), arr = M(x.arr);
    if (!(arr - dep >= MIN_RUN && arr - dep <= MAX_RUN)) continue;
    const t = trips.find((r) => r[2] && r[3] === 0 && r[1] === x.route && r[4] === dep);
    if (!t) continue;
    if (t[5] === arr - dep) continue;
    t[5] = arr - dep; n++;
  }
  return n;
}

/**
 * Сопоставление: прибывающий рейс → следующее отправление того же маршрута с соседнего пути.
 * arrival = dep + trip[5] (уже: ГПД или предпоследняя + перегон).
 */
export function listTurns(day, ops) {
  const trips = (ops.trips || []).filter((t) => t[2]);
  const fromDepot = new Set((ops.depot?.exits || []).map((x) => x[2]));
  const entries = ops.depot?.entries || [];
  const out = [];
  for (const a of trips) {
    const arr = a[4] + a[5];
    const next = trips
      .filter((b) => b[1] === a[1] && b[3] !== a[3] && b[4] > arr && b[4] - arr <= MAX_TURN && !fromDepot.has(b[4]))
      .sort((x, y) => x[4] - y[4])[0];
    const rec = {
      day, track: a[3] ? 'II' : 'I', term: a[3] ? 'kos' : 'bot',
      train: a[0], route: a[1], dep: a[4], arr,
      fromDepot: fromDepot.has(a[4]),
    };
    if (!next) { rec.unmatched = true; out.push(rec); continue; }
    rec.nextDep = next[4]; rec.nextTrain = next[0]; rec.turn = next[4] - arr;
    rec.entryNear = entries.some((e) => e[1] === a[1] && Math.abs((e[2] ?? e[0]) - arr) <= 600);
    out.push(rec);
  }
  return out;
}

export function summarize(rows) {
  const matched = rows.filter((r) => r.turn != null);
  const unmatched = rows.filter((r) => r.unmatched);
  const hist = {};
  for (const r of matched) { const m = Math.round(r.turn / 60); hist[m] = (hist[m] || 0) + 1; }
  const odd = matched.filter((r) => r.turn < 180 || r.turn > 300)
    .sort((a, b) => a.dep - b.dep)
    .map((r) => ({
      day: r.day, term: r.term === 'bot' ? 'Ботаническая' : 'Проспект Космонавтов',
      route: r.route, train: r.train,
      arr: hms(r.arr), dep: hms(r.nextDep),
      turnMin: Math.round(r.turn / 60 * 10) / 10, turnSec: r.turn,
      maybeDepot: !!r.entryNear,
    }));
  return { total: rows.length, matched: matched.length, unmatched: unmatched.length, hist, odd };
}

export function loadWeekdayBotGpd() {
  return JSON.parse(readFileSync(new URL('./weekday_bot_gpd.json', import.meta.url), 'utf8')).items;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // node turns.mjs /tmp/v.json — отчёт
  const j = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const data = j.data || j;
  console.log('applied GPD Bot arrivals', applyGpdArrivals(data, loadWeekdayBotGpd()));
  for (const day of ['weekday', 'weekend']) {
    const s = summarize(listTurns(day, data.days[day].ops));
    console.log('\n' + day, 'сопоставлено', s.matched, 'из', s.total, 'не сопоставлено', s.unmatched);
    console.log('минуты (округлено):', s.hist, 'подозрительных', s.odd.length);
    for (const o of s.odd) console.log(`  ${o.term}, маршрут ${o.route}, поезд ${o.train}: приб ${o.arr} → отпр ${o.dep}, оборот ${o.turnMin} мин${o.maybeDepot ? ' (рядом заход в депо)' : ''}`);
  }
}
