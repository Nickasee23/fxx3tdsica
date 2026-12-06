// ТЗ 06.12 (v3): оперативная модель по точным станционным таблицам обоих путей + события депо из ГПД.
// Отправления I пути с Космонавтов и II пути с Ботанической берутся из таблиц сайта (с секундами справочника),
// прибытие на конечную — по последней промежуточной станции (+140 с / +120 с, карточка М6).
// Поезда на конечных — очередь FIFO (проверено по подписям маршрутов на ГПД); выход из депо — к ближайшему
// отправлению с Космонавтов через ≈ exit_min; заход в депо — после прибытия на Космонавтов (≈ entry_min по ССВ).
// Нумерация: пассажирские I путь 1, 3, 5 … по порядку отправления с Космонавтов, II путь 2, 4, 6 … с Ботанической; 51xx — без пассажиров.
import { OFFSETS } from '../../../web/src/lib/schedule-core.js';
export const MIN_TURN = 150; // с: минимальный оборот (16 + 27 + 8 + … по ТЗ, короткий ≥ 3:00 по графику; запас)
const M = (m) => Math.round(m * 60);
export function simulate(day, inp, arrive = { I: 140, II: 120 }) {
  const warnings = [];
  const kos = day.I.kos, chk = day.I.chk, bot = day.II.bot, um = day.II.uralmash;
  const near = (arr, want) => { let b = null; for (const x of arr) if (Math.abs(x - want) <= 90 && (b == null || Math.abs(x - want) < Math.abs(b - want))) b = x; return b; };
  const I = kos.map((t) => { const c = near(chk, t + OFFSETS.I.chk); if (!c) warnings.push(`I ${t}: нет Чкаловской`); return { t, arr: (c ?? t + 1080) + arrive.I, p: 1 }; });
  for (const e of inp.empty_I || []) I.push({ t: M(e.kos), arr: M(e.bot_arr), p: 0, train: e.train, route: e.route, depot: M(e.depot), fromDepot: true });
  const II = bot.map((t) => { const u = near(um, t + OFFSETS.II.uralmash); if (!u) warnings.push(`II ${t}: нет Уралмаша`); return { t, arr: (u ?? t + 1020) + arrive.II, p: 1 }; });
  for (const e of inp.empty_II || []) II.push({ t: M(e.bot), arr: M(e.kos_arr), p: 0, train: e.train, route: e.route, depotT: M(e.depot), toDepot: true });
  I.sort((a, b) => a.t - b.t); II.sort((a, b) => a.t - b.t);
  // выходы из депо → ближайшее пассажирское отправление с Космонавтов около depot + exit_min
  for (const [dm, r] of inp.exits) {
    const want = M(dm + inp.exit_min);
    const c = I.filter((x) => x.p && !x.fromDepot && Math.abs(x.t - want) <= 180).sort((a, b) => Math.abs(a.t - want) - Math.abs(b.t - want))[0];
    if (!c) { warnings.push(`выход ${dm} (м. ${r}): нет отправления с Космонавтов`); continue; }
    Object.assign(c, { fromDepot: true, route: r, depot: M(dm) });
  }
  // заходы в депо ← прибытие II пути на Космонавтов около kos_arr
  for (const [km, r, dm] of inp.entries) {
    const want = M(km);
    const c = II.filter((x) => !x.toDepot && Math.abs(x.arr - want) <= 180).sort((a, b) => Math.abs(a.arr - want) - Math.abs(b.arr - want))[0];
    if (!c) { warnings.push(`заход ${dm}: нет прибытия на Космонавтов около ${km}`); continue; }
    Object.assign(c, { toDepot: true, expRoute: r, depotT: M(dm) });
  }
  // события по времени: прибытия раньше отправлений
  const ev = [];
  I.forEach((x) => { ev.push({ t: x.t, k: 'Idep', x }); ev.push({ t: x.arr, k: 'Iarr', x }); });
  II.forEach((x) => { ev.push({ t: x.t, k: 'IIdep', x }); ev.push({ t: x.arr, k: 'IIarr', x }); });
  const pri = { Iarr: 0, IIarr: 0, Idep: 1, IIdep: 1 };
  ev.sort((a, b) => a.t - b.t || pri[a.k] - pri[b.k]);
  const qK = [], qB = [];
  const pop = (q, t, side) => { const i = q.findIndex((y) => y.ready + MIN_TURN <= t); if (i < 0) { warnings.push(`${side} ${t}: нет готового поезда (очередь ${q.length})`); return q.length ? q.splice(0, 1)[0] : null; } if (i > 0) warnings.push(`${side} ${t}: обгон в очереди`); return q.splice(i, 1)[0]; };
  for (const e of ev) {
    const x = e.x;
    if (e.k === 'Idep') { if (!x.fromDepot) { const y = pop(qK, e.t, 'Космонавтов'); x.route = y?.route ?? null; x.turn = y ? e.t - y.ready : null; } }
    else if (e.k === 'Iarr') qB.push({ route: x.route, ready: e.t });
    else if (e.k === 'IIdep') { const y = pop(qB, e.t, 'Ботаническая'); const r = y?.route ?? null; if (!x.p && x.route !== r) warnings.push(`${x.train}: маршрут ${r}, по ГПД ${x.route}`); x.route = r; x.turn = y ? e.t - y.ready : null; }
    else if (e.k === 'IIarr') { if (x.toDepot) { if (x.expRoute != null && x.expRoute !== x.route) warnings.push(`заход ${x.depotT}: маршрут ${x.route}, по ГПД ${x.expRoute}`); } else qK.push({ route: x.route, ready: e.t }); }
  }
  if (qK.length) warnings.push(`в конце суток на Космонавтах остались маршруты ${qK.map((q) => q.route).join(', ')}`);
  if (qB.length) warnings.push(`в конце суток на Ботанической остались маршруты ${qB.map((q) => q.route).join(', ')}`);
  let n = -1; for (const x of I) if (x.p) x.train = (n += 2);
  let m = 0; for (const x of II) if (x.p) x.train = (m += 2);
  // контроль по ГПД: последовательность маршрутов на обороте у Космонавтов, маршруты на Ботанической
  const ch = inp.checks || {};
  if (ch.kos_seq) { const got = I.filter((x) => x.p && !x.fromDepot).map((x) => x.route); const L = Math.min(got.length, ch.kos_seq.length); let bad = -1; for (let i = 0; i < L; i++) if (got[i] !== ch.kos_seq[i]) { bad = i; break; } if (bad >= 0 || got.length !== ch.kos_seq.length) warnings.push(`порядок маршрутов на Космонавтах расходится с ГПД с позиции ${bad} (${got.length}/${ch.kos_seq.length})`); }
  for (const [tm, r] of ch.bot_routes || []) { const x = II.find((y) => Math.abs(y.t - M(tm)) <= 120); if (!x || x.route !== r) warnings.push(`Ботаническая ${tm}: маршрут ${x?.route}, по ГПД ${r}`); }
  return { I, II, warnings };
}
/** Компактный формат для приложения: trips [[поезд, маршрут, пасс, путь 0/1, отпр, ход до прибытия]], depot {exits, entries} */
export function toOps(res, inp) {
  const trips = [];
  for (const x of res.I) trips.push([x.train, x.route, x.p, 0, x.t, x.arr - x.t]);
  for (const x of res.II) trips.push([x.train, x.route, x.p, 1, x.t, x.arr - x.t]);
  trips.sort((a, b) => a[4] - b[4] || a[3] - b[3]);
  const exits = res.I.filter((x) => x.fromDepot).map((x) => [x.depot, x.route, x.t]).sort((a, b) => a[0] - b[0]);
  const entries = res.II.filter((x) => x.toDepot).map((x) => [x.depotT, x.route, x.arr + 27]).sort((a, b) => a[0] - b[0]);
  return { v: 3, trips, depot: { exits, entries, exit_sec: M(inp.exit_min), entry_sec: M(inp.entry_min) } };
}
