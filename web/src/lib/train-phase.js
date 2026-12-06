// ТЗ 06.12.2026, стр. 3–5: единые фазы поезда и табло. Время — секунды операционных суток (Asia/Yekaterinburg).
// Интервалы включают начало и исключают конец. A — полная остановка, D — начало движения.
import { STATIONS, OFFSETS } from './schedule-core.js';

/** Стоянки (с), стр. 4. Конечные: посадка 30 с после 4-минутного оборота, 20 с после короткого; высадка 27 с. */
export const DWELL_TABLE = {
  I: { kos: 30, uralmash: 28, mash: 28, uralskaya: 30, dinamo: 16, p1905: 22, geol: 28, chk: 28, bot: 27 },
  II: { kos: 27, uralmash: 28, mash: 25, uralskaya: 28, dinamo: 20, p1905: 17, geol: 15, chk: 22, bot: 30 },
};
export const ARRIVING = 16, DEPARTING = 8, ALIGHT = 27, BOARD_LONG = 30, BOARD_SHORT = 20, LONG_TURN = 240;
export const ORDER = { I: STATIONS.map((s) => s.id), II: STATIONS.map((s) => s.id).reverse() };
export const boardAfterTurn = (turn) => (turn == null || turn >= LONG_TURN ? BOARD_LONG : BOARD_SHORT);

/** Фазы оборота между прибытием A (высадка) и пассажирским отправлением D на соседнем пути (стр. 5). */
export function turnPhases(A, D, board = boardAfterTurn(D - A)) {
  const move = D - A - ALIGHT - DEPARTING - ARRIVING - board;
  return {
    move, ok: move > 0,
    phases: [
      { from: A - ARRIVING, to: A, kind: 'arriving', label: 'Прибывает под высадку' },
      { from: A, to: A + ALIGHT, kind: 'alight', label: 'Высадка' },
      { from: A + ALIGHT, to: A + ALIGHT + DEPARTING, kind: 'to_turn', label: 'Отправляется под оборот' },
      { from: A + ALIGHT + DEPARTING, to: D - board - ARRIVING, kind: 'turn', label: 'На обороте' },
      { from: D - board - ARRIVING, to: D - board, kind: 'arriving2', label: 'Прибывает под посадку' },
      { from: D - board, to: D, kind: 'board', label: 'Посадка' },
      { from: D, to: D + DEPARTING, kind: 'departing', label: 'Отправляется с пассажирами' },
    ],
  };
}

/**
 * Рейсы с событиями по станциям для типа дня. Цепочка: следующая станция — отправление в окне OFFSETS ± 150 с
 * от первой станции. A = D − S; на конечной прибытие = D последней промежуточной + хвост (arrive).
 * Номер поезда и маршрут — из ops (отдельные поля); нет — null («Номер уточняется»).
 */
export function buildRuns(data, dayType) {
  const d = data?.days?.[dayType];
  if (!d) return null;
  const dw = data.dwell || DWELL_TABLE;
  const tail = d.arrive || { I: data.arrive?.I?.sec ?? 140, II: data.arrive?.II?.sec ?? 120 };
  const opsBy = {};
  for (const t of d.ops?.trips || []) opsBy[`${t[3]}:${t[4]}`] = t;
  const runs = [], flags = [];
  for (const tr of ['I', 'II']) {
    const order = ORDER[tr], origin = order[0], term = order[order.length - 1];
    const used = {};
    for (const D0 of d[tr]?.[origin] || []) {
      const ev = [{ st: origin, D: D0 }];
      for (const st of order.slice(1, -1)) {
        const want = D0 + (OFFSETS[tr][st] ?? 0);
        const arr = d[tr]?.[st] || [];
        let best = null;
        let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < want - 150) lo = mid + 1; else hi = mid; }
        for (let i = lo; i < arr.length && arr[i] <= want + 150; i++) { const x = arr[i]; if (!used[st + x] && (best == null || Math.abs(x - want) < Math.abs(best - want))) best = x; }
        if (best == null) { flags.push({ track: tr, station: st, origin: D0, why: 'нет отправления на станции для рейса' }); continue; }
        used[st + best] = 1; ev.push({ st, D: best });
      }
      const last = ev[ev.length - 1];
      const o = opsBy[`${tr === 'I' ? 0 : 1}:${D0}`];
      // прибытие на конечную: из ops (ГПД или предпоследняя + перегон); если рейс не сопоставлен — как раньше, фиксированный хвост
      const At = o && o[5] != null ? D0 + o[5] : last.D + (tail[tr] ?? 120);
      for (let i = 1; i < ev.length; i++) {
        ev[i].A = ev[i].D - (dw[tr][ev[i].st] ?? 30);
        const run = ev[i].A - ev[i - 1].D;
        ev[i].seg = run;
        if (run <= ARRIVING + DEPARTING) { ev[i].check = true; flags.push({ track: tr, station: ev[i].st, sec: ev[i].D, why: `перегон ${run} с — для сверки` }); }
      }
      ev.push({ st: term, A: At, D: At + ALIGHT, terminal: true });
      runs.push({ track: tr, dep: D0, arr: At, train: o ? o[0] : null, route: o ? o[1] : null, p: o ? o[2] : 1, ev });
    }
  }
  // рейсы без пассажиров (51xx): без остановок, конечная → конечная
  for (const t of d.ops?.trips || []) {
    if (t[2]) continue;
    const tr = t[3] ? 'II' : 'I', order = ORDER[tr];
    runs.push({ track: tr, dep: t[4], arr: t[4] + t[5], train: t[0], route: t[1], p: 0, ev: [{ st: order[0], A: t[4], D: t[4] }, { st: order[order.length - 1], A: t[4] + t[5], D: t[4] + t[5] + ALIGHT, terminal: true }] });
  }
  // посадка на начальной конечной: 30 с после 4-минутного оборота, 20 с после короткого (по прибытию того же маршрута)
  // оборот — только если следующий рейс того же маршрута уходит с этой же конечной не позже чем через 30 мин и не из депо
  const fromDepot = new Set((d.ops?.depot?.exits || []).map((x) => x[2]));
  const MAX_TURN = 1800;
  const byRoute = {};
  for (const r of runs) if (r.route != null) (byRoute[r.route] ||= []).push(r);
  for (const list of Object.values(byRoute)) {
    list.sort((a, b) => a.dep - b.dep);
    for (let i = 0; i < list.length; i++) {
      const p0 = i ? list[i - 1] : null;
      const prev = p0 && list[i].dep > p0.arr && list[i].dep - p0.arr <= MAX_TURN && !(list[i].track === 'I' && fromDepot.has(list[i].dep)) ? p0 : null;
      const turn = prev && prev.track !== list[i].track ? list[i].dep - prev.arr : null;
      list[i].turn = turn; list[i].prev = prev && prev.track !== list[i].track ? prev : null;
      if (prev && prev.track !== list[i].track) prev.next = list[i];
    }
  }
  for (const r of runs) { if (!r.p) continue; const b = boardAfterTurn(r.turn); r.ev[0].A = r.ev[0].D - b; r.board = b; }
  runs.sort((a, b) => a.dep - b.dep);
  return { runs, flags };
}

/** Событие станции/пути для табло: на конечной прибытия — высадка (A … A+27), на конечной отправления — посадка. */
function stationEvents(runs, track, st) {
  const out = [];
  for (const r of runs) { if (r.track !== track || !r.p) continue; const e = r.ev.find((x) => x.st === st); if (e) out.push({ ...e, run: r }); }
  return out;
}
const pad = (n) => String(n).padStart(2, '0');
export const mmss = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

/**
 * Состояние табло «станция + путь» в секунду sec (стр. 3). Ровно в D + 8 — следующее прибытие.
 * phase: approach | arriving | dwell | departing | first | finished | nodata
 */
export function boardState(model, track, st, sec) {
  if (!model?.runs?.length) return { phase: 'nodata', text: 'Нет данных' };
  const evs = stationEvents(model.runs, track, st);
  if (!evs.length) return { phase: 'nodata', text: 'Нет данных' };
  const isTermArr = evs[0].terminal;
  const e = evs.find((x) => sec < x.D + DEPARTING);
  if (!e) return { phase: 'finished', text: 'Движение завершено' };
  const first = e === evs[0] && sec < e.A - ARRIVING;
  const base = { run: e.run, A: e.A, D: e.D, train: e.run.train, route: e.run.route };
  if (sec < e.A - ARRIVING) return { ...base, phase: first ? 'first' : 'approach', cd: e.A - sec, text: first ? `Первое прибытие в ${hhmmss(e.A)}` : `До прибытия ${mmss(e.A - sec)}` };
  if (sec < e.A) return { ...base, phase: 'arriving', cd: e.A - sec, text: `Поезд прибывает · до прибытия ${mmss(e.A - sec)}` };
  if (sec < e.D) return isTermArr ? { ...base, phase: 'dwell', cd: e.D - sec, text: `Высадка · ${mmss(e.D - sec)}` } : { ...base, phase: 'dwell', cd: e.D - sec, text: `Поезд на станции · до отправления ${mmss(e.D - sec)}` };
  return { ...base, phase: 'departing', text: isTermArr ? (e.run.next ? 'Отправляется под оборот' : 'Отправляется в депо') : 'Поезд отправляется' };
}
export const hhmmss = (s) => { const x = ((s % 86400) + 86400) % 86400; return `${pad(Math.floor(x / 3600))}:${pad(Math.floor(x / 60) % 60)}:${pad(x % 60)}`; };

/**
 * Положение и действие состава в секунду sec: {where: 'station'|'between'|'turn'|'depot', st, st2, frac, label}
 * Используется маркерами схемы; без рейса — null.
 */
export function trainState(r, sec) {
  const ev = r.ev;
  if (sec < ev[0].A - ARRIVING || sec >= ev[ev.length - 1].D + DEPARTING) return null;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    if (sec >= e.A - ARRIVING && sec < e.A) return { where: 'arriving', st: e.st, prev: i ? ev[i - 1].st : null, frac: (sec - (e.A - ARRIVING)) / ARRIVING, label: e.terminal ? 'Прибывает под высадку' : i === 0 ? 'Прибывает под посадку' : 'Поезд прибывает' };
    if (sec >= e.A && sec < e.D) return { where: 'station', st: e.st, label: e.terminal ? 'Высадка' : i === 0 ? 'Посадка' : 'Поезд на станции', cd: e.D - sec };
    if (sec >= e.D && sec < e.D + DEPARTING) return { where: 'departing', st: e.st, next: ev[i + 1]?.st ?? null, frac: (sec - e.D) / DEPARTING, label: e.terminal ? (r.next ? 'Отправляется под оборот' : 'Отправляется в депо') : 'Поезд отправляется' };
    const nx = ev[i + 1];
    if (nx && sec >= e.D + DEPARTING && sec < nx.A - ARRIVING) return { where: 'between', st: e.st, st2: nx.st, frac: (sec - e.D) / (nx.A - e.D), label: 'На перегоне' };
  }
  return null;
}

/**
 * Все маркеры схемы в секунду sec: составы на линии, на обороте (один маркер на связанную пару рейсов),
 * на ССВ (выход/заход), число составов в депо (start − выходы + заходы).
 */
export function lineMarkers(model, ops, sec, depotStart = 11) {
  const out = [];
  if (!model) return { markers: out, depot: null };
  for (const r of model.runs) {
    const s = trainState(r, sec);
    if (s) { out.push({ ...s, run: r, train: r.train, route: r.route, p: r.p, track: r.track }); continue; }
    const last = r.ev[r.ev.length - 1];
    if (r.next && sec >= last.D + DEPARTING && sec < r.next.ev[0].A - ARRIVING) out.push({ where: 'turn', st: last.st, label: 'На обороте', cd: r.next.dep - sec, run: r, nextRun: r.next, train: r.next.train, route: r.route, p: 1, track: r.track });
  }
  const dep = ops?.depot;
  let depot = null;
  if (dep) {
    for (const [tD, route, kos] of dep.exits || []) if (sec >= tD && sec < kos - (BOARD_LONG + ARRIVING)) out.push({ where: 'branch', dir: 'out', frac: (sec - tD) / Math.max(1, kos - BOARD_LONG - ARRIVING - tD), route, label: 'Выход из депо по ССВ', p: 0 });
    for (const [tD, route, leave] of dep.entries || []) if (sec >= leave + DEPARTING && sec < tD) out.push({ where: 'branch', dir: 'in', frac: (sec - leave - DEPARTING) / Math.max(1, tD - leave - DEPARTING), route, label: 'Уход в депо по ССВ', p: 0 });
    const ex = (dep.exits || []).filter((e) => e[0] <= sec).length, en = (dep.entries || []).filter((e) => e[0] <= sec).length;
    depot = depotStart - ex + en;
  }
  return { markers: out, depot };
}
