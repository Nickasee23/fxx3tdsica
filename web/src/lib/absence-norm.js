// Вычет из нормы месяца и квартала за дни отсутствия (больничный, отпуск, сессия, без содержания, другое).
// Будний день −8 ч, сокращённый предпраздничный −7 ч; суббота, воскресенье и уже нерабочий день производственного
// календаря норму не меняют. Личный выходной по графику (dayoff без вида) в норму не входит. Оклад считается только
// по отработанным часам; этот модуль норму для «сколько осталось» и сверхурочных не подменяет в формулах тарифа.
export const CUT_TYPES = {
  sick: 'Больничный', vacation: 'Ежегодный отпуск', study: 'Учебный отпуск / сессия',
  unpaid: 'Отпуск без сохранения зарплаты', other: 'Другое отсутствие',
};
export const cutTypeOf = (e) => (e?.kind === 'dayoff' && CUT_TYPES[e.data?.absence] ? e.data.absence : null);
export const quarterKey = (ym) => `${ym.slice(0, 4)}-Q${Math.ceil(Number(ym.slice(5, 7)) / 3)}`;

/** Часы, которые этот календарный день снимает с нормы: 8, 7 или 0. */
export function dayCutHours(iso, cal = {}) {
  const dow = new Date(iso + 'T12:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6) return { hours: 0, why: 'weekend' };
  if ((cal.nonworking_days || []).includes(iso)) return { hours: 0, why: 'holiday' };
  if ((cal.short_days || []).includes(iso)) return { hours: 7, why: 'short' };
  return { hours: 8, why: 'weekday' };
}

export function absenceCuts(entries, cal = {}) {
  const items = [];
  for (const e of entries || []) {
    const type = cutTypeOf(e); if (!type) continue;
    const k = dayCutHours(e.date, cal);
    items.push({ date: e.date, type, title: e.data?.title || CUT_TYPES[type], hours: k.hours, why: k.why, month: e.date.slice(0, 7) });
  }
  items.sort((a, b) => (a.date < b.date ? -1 : 1));
  const byMonth = {}, byQuarter = {};
  for (const it of items) {
    const m = (byMonth[it.month] ||= { hours: 0, days: 0, items: [], byType: {} });
    m.hours += it.hours; if (it.hours > 0) m.days++; m.items.push(it);
    const t = (m.byType[it.type] ||= { type: it.type, title: it.title, hours: 0, days: 0, from: it.date, to: it.date });
    t.hours += it.hours; if (it.hours > 0) t.days++; if (it.date < t.from) t.from = it.date; if (it.date > t.to) t.to = it.date;
    const qk = quarterKey(it.month);
    const q = (byQuarter[qk] ||= { hours: 0 }); q.hours += it.hours;
  }
  return { items, byMonth, byQuarter, hours: items.reduce((s, x) => s + x.hours, 0) };
}

export const applyCut = (official, cut) => (official == null || official === '' || !Number.isFinite(Number(official))
  ? { official: null, cut: cut || 0, final: null }
  : { official: Number(official), cut: cut || 0, final: Math.max(0, Number(official) - (cut || 0)) });

/** Склеить подряд идущие дни одного вида в отрезки (для подписи «за что»). */
export function periodsOf(items = []) {
  const out = [];
  for (const it of items) {
    const last = out[out.length - 1];
    const prev = new Date(Date.parse(it.date + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
    if (last && last.type === it.type && last.to === prev) { last.to = it.date; last.hours += it.hours; last.days += it.hours > 0 ? 1 : 0; }
    else out.push({ type: it.type, title: it.title, from: it.date, to: it.date, hours: it.hours, days: it.hours > 0 ? 1 : 0 });
  }
  return out;
}

export const fmtD = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '');
export const periodLabel = (p) => `${p.title} ${fmtD(p.from)}${p.to !== p.from ? '–' + fmtD(p.to) : ''}: −${p.hours} ч`;
