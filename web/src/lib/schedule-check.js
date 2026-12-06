// ТЗ 06.12 (п. 3): проверка версии расписания после ручной правки — согласованность с соседними станциями.
// Ошибки блокируют публикацию: порядок времени, отрицательный перегон или наложение фаз. Предупреждения — показать администратору.
import { STATIONS } from './schedule-core.js';
import { buildRuns, ARRIVING, DEPARTING } from './train-phase.js';
const NAME = Object.fromEntries(STATIONS.map((s) => [s.id, s.name]));
const hms = (s) => { const x = ((s % 86400) + 86400) % 86400; return [Math.floor(x / 3600), Math.floor(x / 60) % 60, x % 60].map((n) => String(n).padStart(2, '0')).join(':'); };
export function checkSchedule(data) {
  const errors = [], warnings = [];
  for (const [day, d] of Object.entries(data?.days || {})) {
    for (const tr of ['I', 'II']) for (const [st, a] of Object.entries(d[tr] || {})) {
      for (let i = 1; i < a.length; i++) if (!(a[i] > a[i - 1])) errors.push({ day, track: tr, station: st, sec: a[i], text: `${NAME[st]} · ${tr} путь: ${hms(a[i])} не позже предыдущего ${hms(a[i - 1])}` });
      for (const x of a) if (!Number.isInteger(x) || x < 3 * 3600 || x > 30 * 3600) errors.push({ day, track: tr, station: st, sec: x, text: `${NAME[st]} · ${tr} путь: недопустимое время ${x}` });
    }
    const m = buildRuns(data, day);
    if (!m) continue;
    // типичный перегон по сегменту (медиана) — для предупреждений о выбросах
    const seg = {};
    for (const r of m.runs) if (r.p) for (let i = 1; i < r.ev.length - 1; i++) (seg[`${r.track}:${r.ev[i].st}`] ||= []).push(r.ev[i].seg);
    const med = Object.fromEntries(Object.entries(seg).map(([k, v]) => { const s = [...v].sort((x, y) => x - y); return [k, s[s.length >> 1]]; }));
    for (const r of m.runs) {
      if (!r.p) continue;
      for (let i = 1; i < r.ev.length - 1; i++) {
        const e = r.ev[i];
        if (e.seg <= ARRIVING + DEPARTING) errors.push({ day, track: r.track, station: e.st, sec: e.D, text: `${NAME[e.st]} · ${r.track} путь ${hms(e.D)}: перегон ${e.seg} с — отрицательный или фазы накладываются` });
        else if (Math.abs(e.seg - med[`${r.track}:${e.st}`]) > 75) warnings.push({ day, track: r.track, station: e.st, sec: e.D, text: `${NAME[e.st]} · ${r.track} путь ${hms(e.D)}: перегон ${e.seg} с, обычно ${med[`${r.track}:${e.st}`]} с` });
      }
    }
    for (const f of m.flags) if (f.why.startsWith('нет отправления')) errors.push({ day, track: f.track, station: f.station, sec: f.origin, text: `${NAME[f.station]} · ${f.track} путь: для рейса ${hms(f.origin)} нет отправления — соседние станции не согласованы` });
    for (const tr of ['I', 'II']) { const lens = Object.entries(d[tr] || {}).map(([st, a]) => [st, a.length]); const n0 = lens[0]?.[1]; for (const [st, n] of lens) if (n !== n0 && Math.abs(n - n0) > 0) warnings.push({ day, track: tr, station: st, text: `${NAME[st]} · ${tr} путь: ${n} отправлений, на начальной станции ${n0}` }); }
  }
  return { ok: errors.length === 0, errors: errors.slice(0, 200), warnings: warnings.slice(0, 200), counts: { errors: errors.length, warnings: warnings.length } };
}
/** Правка одной отметки: old → value (секунды операционных суток; null — удалить / добавить). Номер поезда и маршрут на конечной сохраняются. */
export function applyEdit(data, { day, track, station, old, value }) {
  const d = data.days?.[day]; if (!d) throw new Error('Нет типа дня');
  const a = d[track]?.[station]; if (!Array.isArray(a)) throw new Error('Нет станции на этом пути');
  if (old != null) { const i = a.indexOf(old); if (i < 0) throw new Error('Отметка уже изменена — обновите страницу'); if (value == null) a.splice(i, 1); else a[i] = value; }
  else if (value != null) a.push(value);
  a.sort((x, y) => x - y);
  const origin = track === 'I' ? 'kos' : 'bot';
  if (station === origin && old != null && d.ops) {
    const tk = track === 'I' ? 0 : 1;
    for (const t of d.ops.trips || []) if (t[3] === tk && t[4] === old && t[2]) { if (value == null) t[2] = -1; else t[4] = value; }
    if (d.ops.trips) d.ops.trips = d.ops.trips.filter((t) => t[2] !== -1).sort((x, y) => x[4] - y[4]);
    if (track === 'I') for (const e of d.ops.depot?.exits || []) if (e[2] === old && value != null) e[2] = value;
  }
  return data;
}
