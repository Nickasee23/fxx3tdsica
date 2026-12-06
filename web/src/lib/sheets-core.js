// Ведомости путей и «баранки» (ТЗ стр. 7). Чистые функции: проверка строк и определение снятых/добавленных рейсов.
/** «2 баранки», «3 баранки», «1 баранка», «5 баранок» — число баранок (кругов) из пометки «N бар» */
export function barankiWord(n) {
  const k = Math.round(Number(n)); if (!(k > 0)) return '';
  const m10 = k % 10, m100 = k % 100;
  const w = m10 === 1 && m100 !== 11 ? 'баранка' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'баранки' : 'баранок';
  return `${k} ${w}`;
}
export const normY = (y) => String(y ?? '').trim().replace(',', '.').replace(/_/g, '.');
/** Проверка строк ведомости: пропуски, сомнительное время, конфликт исполнителей (один исполнитель на рейс) */
export function checkRows(rows = []) {
  const issues = [], seen = new Map();
  rows.forEach((r, i) => {
    const n = i + 1;
    if (!r.time) issues.push({ i, text: `Строка ${n}: не указано время` });
    else if (!/^([01]?\d|2[0-3])[:.][0-5]\d$/.test(String(r.time).trim())) issues.push({ i, text: `Строка ${n}: сомнительное время «${r.time}»` });
    if (!r.route) issues.push({ i, text: `Строка ${n}: не указан маршрут/рейс` });
    if (!r.plan) issues.push({ i, text: `Строка ${n}: не указана исходная явка` });
    const key = `${String(r.route || '').trim()}|${String(r.time || '').trim().replace('.', ':')}`;
    if (r.route && r.time) { if (seen.has(key)) { const j = seen.get(key); const a = normY(rows[j].actual || rows[j].plan), b = normY(r.actual || r.plan); if (a !== b) issues.push({ i, text: `Строка ${n}: рейс ${r.route} ${r.time} уже назначен явке ${a} (строка ${j + 1}) — требует сверки` }); } else seen.set(key, i); }
  });
  return issues;
}
/** «Баранки» для явки: снятые с неё (едет другая) и добавленные ей рейсы по опубликованным ведомостям */
export const tripId = (track, route, time) => `${String(track || '').trim()}|${String(route || '').trim()}|${String(time || '').trim().replace('.', ':')}`;
export function baranki(sheets, code, dayType) {
  const c = normY(code), removed = [], added = [];
  // стабильный идентификатор поездки: путь + маршрут + время; разные исполнители одной поездки в опубликованных ведомостях — «Требует сверки»
  const who = new Map();
  for (const s of sheets) { if (dayType && s.day_type && s.day_type !== dayType) continue; for (const r of s.rows || []) { if (!r.route || !r.time) continue; const k = r.trip || tripId(s.track, r.route, r.time); const a = normY(r.actual || r.plan); (who.get(k) || who.set(k, new Set()).get(k)).add(a); } }
  for (const s of sheets) {
    if (dayType && s.day_type && s.day_type !== dayType) continue;
    for (const r of s.rows || []) {
      const p = normY(r.plan), a = normY(r.actual);
      if (!a || a === p) continue;
      const trip = r.trip || tripId(s.track, r.route, r.time);
      const ref = { sheet: s.title, sheet_id: s.id, track: s.track, route: r.route, time: r.time, trip, note: r.note, conflict: !!r.conflict || (who.get(trip)?.size || 0) > 1, baranki: r.baranki || null, lap: Number(r.lap) || null };
      if (p === c) removed.push({ ...ref, by: a });
      if (a === c) added.push({ ...ref, from: p });
    }
  }
  return { removed, added };
}

/** «1-я», «2-я» … */
export const ordinal = (n) => `${n}-я`;
const toM = (t) => { const m = /^(\d{1,2})[:.](\d{2})/.exec(String(t || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
/** Привязка снятых поездок к строкам работы/подмены разъяснения и номер «баранки» (ТЗ-2, стр. 5).
 *  ops — строки checkOps (start/end «ЧЧ:ММ», baranki); removed — из baranki(). Номер: указанный в ведомости (lap) или по доле времени строки.
 *  Возвращает Map(индекс строки → [{n, ...removed}]) и список снятых без подходящей строки. */
export function removedByOp(ops, removed) {
  const map = new Map(), loose = [];
  for (const x of removed) {
    const t = toM(x.time);
    const i = t == null ? -1 : ops.findIndex((o) => { if (!o || !(o.type === 'work' || o.type === 'sub' || o.baranki > 0)) return false; let a = toM(o.start), b = toM(o.end); if (a == null || b == null) return false; if (b <= a) b += 1440; const tt = t < a ? t + 1440 : t; return tt >= a && tt <= b; });
    if (i < 0) { loose.push(x); continue; }
    const o = ops[i], k = Math.max(1, Number(o.baranki) || 1);
    let a = toM(o.start), b = toM(o.end); if (b <= a) b += 1440; const tt = t < a ? t + 1440 : t;
    const n = x.lap && x.lap <= k ? x.lap : Math.min(k, Math.floor(((tt - a) / Math.max(1, b - a)) * k) + 1);
    const key = o.i ?? i; (map.get(key) || map.set(key, []).get(key)).push({ ...x, n, n_source: x.lap ? 'ведомость' : 'по времени строки' });
  }
  return { map, loose };
}

/**
 * ТЗ 06.12, стр. 11: компактное «Примечание» под раскладкой вместо красных отметок в строках.
 * Записи администратора (settings barank_notes) имеют приоритет над выведенными из ведомостей по той же поездке;
 * правка одной записи не трогает другие. Ненадёжная старая привязка — исходный текст для сверки (legacy_text).
 */
export function barankaNotes(code, { removed = [], added = [] } = {}, adminItems = [], nOf = () => null) {
  const c = normY(code), out = [], seen = new Set();
  const ord = (n) => (n ? `${n}-ю «баранку»` : "«баранку»");
  for (const x of adminItems || []) {
    if (normY(x.code) !== c && normY(x.taker) !== c) continue;
    if (x.trip) seen.add(x.trip);
    const text = x.legacy_text && !x.time ? x.legacy_text
      : `${x.time ? `В ${x.time} ` : ''}${ord(x.n)} явки ${x.code}${x.version ? ` (${x.version})` : ''} забирает ${x.taker ? (/^\d/.test(x.taker) ? `явка ${x.taker}` : x.taker) : '—'}${x.route ? ` · маршрут ${x.route}` : ''}${x.track ? ` · путь ${x.track}` : ''}${x.dates || x.days ? ` · ${x.dates || x.days}` : ''}${x.comment ? `. ${x.comment}` : ''}`;
    out.push({ id: x.id, text: text.charAt(0).toUpperCase() + text.slice(1), admin: true, item: x, check: !!x.legacy_text && !x.time });
  }
  for (const x of removed) { if (seen.has(x.trip)) continue; const t = `В ${x.time} ${ord(nOf(x))} явки ${code} забирает явка ${x.by} · рейс ${x.route}${x.track ? `, путь ${x.track}` : ''}`; out.push({ id: 'r:' + x.trip, text: t, trip: x.trip, conflict: x.conflict, source: x.sheet }); }
  for (const x of added) { if (seen.has(x.trip)) continue; out.push({ id: 'a:' + x.trip, text: `В ${x.time} явка ${code} забирает рейс ${x.route}${x.track ? `, путь ${x.track}` : ''} вместо явки ${x.from}`, trip: x.trip, conflict: x.conflict, source: x.sheet }); }
  return out;
}
