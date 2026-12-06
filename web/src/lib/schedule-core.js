// Расписание метро (ТЗ-2, стр. 6–11): чистые функции для трёх экранов и тестов воркера.
// Время — Asia/Yekaterinburg (UTC+5, без перехода). Отправления хранятся секундами от полуночи операционных суток
// (после полуночи — больше 86 400: «+1 день»). Прибытие на конечную отправлением не считается.
export const TZ_OFFSET = 5 * 3600;
export const STATIONS = [
  { id: 'kos', name: 'Проспект Космонавтов' }, { id: 'uralmash', name: 'Уралмаш' }, { id: 'mash', name: 'Машиностроителей' },
  { id: 'uralskaya', name: 'Уральская' }, { id: 'dinamo', name: 'Динамо' }, { id: 'p1905', name: 'Площадь 1905 года' },
  { id: 'geol', name: 'Геологическая' }, { id: 'chk', name: 'Чкаловская' }, { id: 'bot', name: 'Ботаническая' },
];
export const TRACKS = {
  I: { title: 'I путь · к Ботанической', short: 'к Ботанической', arrow: '↓', terminal: 'bot', origin: 'kos' },
  II: { title: 'II путь · к Проспекту Космонавтов', short: 'к Проспекту Космонавтов', arrow: '↑', terminal: 'kos', origin: 'bot' },
};
// Справочник секунд «станция + путь» (стр. 6, карточка маршрута М6)
export const SECONDS = {
  I: { kos: 0, uralmash: 20, mash: 20, uralskaya: 40, dinamo: 30, p1905: 20, geol: 10, chk: 40, bot: 0 },
  II: { bot: 0, chk: 40, geol: 50, p1905: 40, dinamo: 30, uralskaya: 30, mash: 0, uralmash: 0, kos: 0 },
};
// Прибытие на конечную по карточке М6: Чкаловская 10:10:40 → Ботаническая 10:13:00; Уралмаш 10:34:00 → Космонавтов 10:36:00
export const ARRIVE = { I: { from: 'chk', sec: 140 }, II: { from: 'uralmash', sec: 120 } };
export const OFFSETS = {
  I: { kos: 0, uralmash: 140, mash: 260, uralskaya: 460, dinamo: 570, p1905: 680, geol: 790, chk: 1000 },
  II: { bot: 0, chk: 160, geol: 350, p1905: 460, dinamo: 570, uralskaya: 690, mash: 900, uralmash: 1020 },
};
export const RUN = 19 * 60; // время хода конечная — конечная (с)
export const CFG_DEFAULT = { depot_start: 11, dwell: 30 };
export const DWELL = 30; // стоянка ориентировочная: прибытие = отправление − 30 с
export const NIGHT_WINDOW = 4 * 3600; // до 04:00 проверяем и предыдущие операционные сутки
export const DAY_TYPES = { weekday: 'Будни', weekend: 'Выходные' };
export const CAPTION = 'По графику движения. Время отправления и положение поездов расчётные. Задержки и изменения движения в реальном времени здесь не отображаются';

const pad = (n) => String(n).padStart(2, '0');
export const addDay = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Местные дата и секунды от полуночи (Екатеринбург) для момента ms */
export function ekb(ms) {
  const t = Math.floor(ms / 1000) + TZ_OFFSET, day = Math.floor(t / 86400);
  const date = new Date(day * 864e5).toISOString().slice(0, 10);
  return { date, sec: t - day * 86400, dow: new Date(day * 864e5).getUTCDay() };
}
export const hms = (sec) => { const s = ((sec % 86400) + 86400) % 86400; return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
/** Отсчёт мм:сс; больше 59 минут — полное число минут без часов */
export const countdown = (d) => `${pad(Math.floor(d / 60))}:${pad(d % 60)}`;
/** Тип дня движения: подтверждённое назначение на дату → базовое правило (пн–пт будни, сб–вс выходные). Зарплатный праздник сам по себе тип не меняет. */
export function dayTypeOf(date, assign = {}) {
  const a = assign[date]; const v = typeof a === 'string' ? a : a?.day_type;
  if (v === 'weekday' || v === 'weekend') return v;
  return [0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay()) ? 'weekend' : 'weekday';
}
export const isTerminal = (track, st) => TRACKS[track].terminal === st;
/** Отправления станции по пути на тип дня: null — нет данных, [] — конечная */
export function listFor(data, dayType, track, st) {
  const d = data?.days?.[dayType]; if (!d) return null;
  if (isTerminal(track, st)) return [];
  const l = d[track]?.[st]; return Array.isArray(l) && l.length ? l : null;
}
/**
 * Ближайшее отправление ≥ текущей целой секунды. Ночное окно — с предыдущими операционными сутками.
 * status: next | finished (движение завершено; next — первый рейс следующих суток) | terminal | nodata
 */
export function nextDep(data, assign, nowMs, track, st) {
  if (isTerminal(track, st)) return { status: 'terminal' };
  const { date, sec } = ekb(nowMs);
  const prevD = addDay(date, -1), dtPrev = dayTypeOf(prevD, assign), dt = dayTypeOf(date, assign);
  const lp = listFor(data, dtPrev, track, st);
  if (sec < NIGHT_WINDOW && lp) {
    const t = lp.find((x) => x >= sec + 86400);
    if (t != null) return { status: 'next', opDate: prevD, dayType: dtPrev, sec: t, wait: t - (sec + 86400), isFirst: false };
  }
  const l = listFor(data, dt, track, st);
  if (!l) return { status: 'nodata', dayType: dt, opDate: date };
  if (sec < NIGHT_WINDOW && lp) return { status: 'finished', opDate: prevD, dayType: dtPrev, next: { opDate: date, dayType: dt, sec: l[0], wait: l[0] - sec } };
  const t = l.find((x) => x >= sec);
  if (t != null) return { status: 'next', opDate: date, dayType: dt, sec: t, wait: t - sec, isFirst: t === l[0] };
  const nd = addDay(date, 1), ndt = dayTypeOf(nd, assign), ln = listFor(data, ndt, track, st);
  return { status: 'finished', opDate: date, dayType: dt, next: ln ? { opDate: nd, dayType: ndt, sec: ln[0], wait: ln[0] + 86400 - sec } : null };
}
/** Часовые блоки для экрана «По станциям»: [{hour (0..27), items: [sec]}] за операционные сутки */
export function hourBlocks(list) {
  const m = new Map();
  for (const s of list || []) { const h = Math.floor(s / 3600); (m.get(h) || m.set(h, []).get(h)).push(s); }
  if (!m.size) return [];
  const hs = [...m.keys()], lo = Math.min(...hs), hi = Math.max(...hs), out = [];
  for (let h = lo; h <= hi; h++) out.push({ hour: h, items: m.get(h) || [] });
  return out;
}

// ---------- Поезда на линии ----------
const order = (track) => (track === 'I' ? STATIONS.map((s) => s.id) : STATIONS.map((s) => s.id).reverse());
export const posOf = (st) => STATIONS.findIndex((s) => s.id === st); // 0 = Космонавтов … 8 = Ботаническая
/** Нитки поездов из станционных отправлений: цепочка «отправление → следующая станция через 1–6 мин», каждое отправление — в одной нитке */
export function buildTrips(data, dayType) {
  const d = data?.days?.[dayType]; if (!d) return null;
  const trips = [];
  for (const track of ['I', 'II']) {
    const ord = order(track).filter((id) => Array.isArray(d[track]?.[id]));
    const used = Object.fromEntries(ord.map((id) => [id, new Set()]));
    for (let si = 0; si < ord.length; si++) {
      const list = d[track][ord[si]];
      list.forEach((t0, k) => {
        if (used[ord[si]].has(k)) return;
        used[ord[si]].add(k);
        const ev = [{ st: ord[si], dep: t0 }];
        let t = t0;
        for (let sj = si + 1; sj < ord.length; sj++) {
          const l = d[track][ord[sj]]; const j = l.findIndex((x, jj) => !used[ord[sj]].has(jj) && x - t >= 60 && x - t <= 360);
          if (j < 0) break; used[ord[sj]].add(j); t = l[j]; ev.push({ st: ord[sj], dep: t });
        }
        const last = ev[ev.length - 1], a = ARRIVE[track];
        const arr = last.st === a.from ? { st: TRACKS[track].terminal, at: last.dep + a.sec } : null;
        trips.push({ id: `${track}-${ord[si]}-${t0}`, track, ev, arr });
      });
    }
  }
  // обороты: прибытие на конечную ↔ ближайшее свободное отправление обратного пути с той же станции (длительность — по расписанию)
  for (const [tr, back] of [['I', 'II'], ['II', 'I']]) {
    const term = TRACKS[tr].terminal;
    const arrivals = trips.filter((x) => x.track === tr && x.arr).sort((a, b) => a.arr.at - b.arr.at);
    const deps = trips.filter((x) => x.track === back && x.ev[0].st === term).sort((a, b) => a.ev[0].dep - b.ev[0].dep);
    let i = 0;
    for (const dp of deps) {
      while (i < arrivals.length && arrivals[i].next) i++;
      const cand = arrivals.findIndex((a) => !a.next && a.arr.at <= dp.ev[0].dep - 60);
      if (cand < 0) continue;
      // берём самое раннее неспаренное прибытие (порядок FIFO на конечной)
      const a = arrivals[cand]; a.next = dp.id; dp.prev = a.id; dp.turn = { st: term, from: a.arr.at, to: dp.ev[0].dep };
    }
  }
  return trips;
}
/** Маркеры поездов на момент sec операционных суток. pos — доля вдоль схемы (0 = Космонавтов … 8 = Ботаническая). */
export function trainsAt(trips, sec) {
  const out = [];
  for (const t of trips || []) {
    const ev = t.ev, P = (st) => posOf(st);
    if (t.turn && sec >= t.turn.from && sec < t.turn.to - DWELL) { out.push({ id: t.id, track: t.track, kind: 'turn', pos: P(t.turn.st), st: t.turn.st, from: t.turn.from, to: t.turn.to }); continue; }
    if (sec >= ev[0].dep - DWELL && sec < ev[0].dep && !(t.turn && sec < t.turn.from)) { out.push({ id: t.id, track: t.track, kind: 'dwell', pos: P(ev[0].st), st: ev[0].st, dep: ev[0].dep, origin: !t.prev }); continue; }
    let done = false;
    for (let i = 0; i < ev.length && !done; i++) {
      const nx = ev[i + 1];
      if (nx) {
        if (sec >= ev[i].dep && sec < nx.dep - DWELL) { const f = (sec - ev[i].dep) / Math.max(1, nx.dep - DWELL - ev[i].dep); out.push({ id: t.id, track: t.track, kind: 'run', pos: P(ev[i].st) + (P(nx.st) - P(ev[i].st)) * f, from: ev[i].st, to: nx.st, dep: ev[i].dep, next: nx.dep }); done = true; }
        else if (sec >= nx.dep - DWELL && sec < nx.dep) { out.push({ id: t.id, track: t.track, kind: 'dwell', pos: P(nx.st), st: nx.st, dep: nx.dep }); done = true; }
      } else if (t.arr && sec >= ev[i].dep && sec < t.arr.at) {
        const f = (sec - ev[i].dep) / Math.max(1, t.arr.at - ev[i].dep);
        out.push({ id: t.id, track: t.track, kind: 'run', pos: P(ev[i].st) + (P(t.arr.st) - P(ev[i].st)) * f, from: ev[i].st, to: t.arr.st, dep: ev[i].dep, next: t.arr.at, arrival: true }); done = true;
      }
    }
    if (done) continue;
    // прибыл на конечную и оборот не найден в расписании — состояние неизвестно (депо/отстой не подтверждены)
    if (t.arr && !t.next && sec >= t.arr.at && sec < t.arr.at + 120) out.push({ id: t.id, track: t.track, kind: 'end', pos: P(t.arr.st), st: t.arr.st, at: t.arr.at });
  }
  return out;
}

/** Данные поезда для карточки рейса: номер по ГПД и пассажирский признак */
export const trainKind = (p) => (p ? 'с пассажирами' : 'без пассажиров');
const tripIdx = new WeakMap();
/** Поезд по отправлению со станции: { n: номер, r: маршрут, p: пассажирский } либо null */
export function tripAt(data, day, track, st, sec) {
  const ops = data?.days?.[day]?.ops; if (!ops) return null;
  let m = tripIdx.get(ops);
  if (!m) { m = new Map(); for (const [n, r, p, k, t] of ops.trips) m.set(`${k ? 'II' : 'I'}${t}`, { n, r, p }); tripIdx.set(ops, m); }
  return m.get(`${track}${sec - (OFFSETS[track][st] ?? 0)}`) || null;
}
/** Плановая метка источника данных для станции/пути/типа дня */
export function sourceNote(data, day, track, st) {
  if (data?.status?.[day] !== 'gpd_derived') return null;
  if (track === 'I' && st === 'kos') return 'Официальная таблица станции';
  if (track === 'I') return 'Расчёт: отправление с Космонавтов + перегоны · требует сверки с таблицей станции';
  return 'По ГПД рабочего дня (± 1 мин на переходных часах) · требует сверки';
}

const expanded = new WeakSet();
/** Дни с флагом derive хранят только Космонавтов (I) и Ботаническую (II): остальные станции — по перегонным временам. Идемпотентно. */
// ТЗ 06.12: компактный формат хранения и передачи (enc 'd1'): списки станций — разности соседних значений,
// trips — по столбцам, время отправления — разностями. ≈ 4 раза меньше после gzip. Раскрывается на месте один раз.
const delta = (a) => a.map((x, i) => (i ? x - a[i - 1] : x));
const undelta = (a) => { const o = new Array(a.length); let s = 0; for (let i = 0; i < a.length; i++) o[i] = s = i ? s + a[i] : a[i]; return o; };
export function encodeSchedule(data) {
  if (!data?.days || data.enc) return data;
  const out = { ...data, enc: 'd1', days: {} };
  for (const [k, d] of Object.entries(data.days)) {
    const nd = { ...d, I: {}, II: {} };
    for (const tr of ['I', 'II']) for (const [st, a] of Object.entries(d[tr] || {})) nd[tr][st] = delta(a);
    if (d.ops?.trips) { const t = d.ops.trips; const cols = [0, 1, 2, 3, 4, 5].map((c) => t.map((r) => r[c])); cols[4] = delta(cols[4]); nd.ops = { ...d.ops, trips: null, cols }; }
    out.days[k] = nd;
  }
  return out;
}
export function decodeSchedule(data) {
  if (!data?.days || data.enc !== 'd1') return data;
  for (const d of Object.values(data.days)) {
    for (const tr of ['I', 'II']) for (const st of Object.keys(d[tr] || {})) d[tr][st] = undelta(d[tr][st]);
    if (d.ops?.cols) { const c = d.ops.cols; c[4] = undelta(c[4]); d.ops.trips = c[0].map((_, i) => c.map((col) => col[i])); delete d.ops.cols; }
  }
  delete data.enc; return data;
}
export function expandSchedule(data) {
  if (!data?.days || expanded.has(data)) return data;
  decodeSchedule(data);
  for (const d of Object.values(data.days)) {
    if (!d?.derive) continue;
    for (const [tr, base] of [['I', 'kos'], ['II', 'bot']]) {
      const src = d[tr]?.[base]; if (!src) continue;
      for (const id of Object.keys(OFFSETS[tr])) if (id !== base && !d[tr][id]) d[tr][id] = src.map((t) => t + OFFSETS[tr][id]);
    }
  }
  expanded.add(data); return data;
}
