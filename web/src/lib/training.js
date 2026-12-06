// Отметки обучения машиниста: период, статус и тексты напоминаний на главной.
// Совещание и аварийные игры — раз в квартал, техучёба — каждый месяц, упражнения — раз в календарный год.
export const PERIODS = { month: 'Каждый месяц', quarter: 'Раз в квартал', year: 'Раз в год' };
export const todayYekat = (now = Date.now()) => new Date(now + 5 * 3600e3).toISOString().slice(0, 10);

export function periodKey(period, iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const y = iso.slice(0, 4), m = Number(iso.slice(5, 7));
  if (period === 'month') return iso.slice(0, 7);
  if (period === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  if (period === 'year') return y;
  return null;
}

export function quarterOf(iso) { return Math.ceil(Number(iso.slice(5, 7)) / 3); }

/** Напоминания: техучёба — если нет отметки за текущий месяц; квартальные — если нет за квартал; годовые — только в 4-м квартале. */
export function reminderText(item) {
  const t = item.title || '';
  if (item.key === 'theory' || /техуч/i.test(t)) return 'Вы не прошли техучёбу в этом месяце';
  if (item.key === 'meeting' || /совещани/i.test(t)) return 'Вы не были на совещании в этом квартале';
  if (item.key === 'emergency' || /аварийн/i.test(t)) return 'Вы не сдали аварийные игры в этом квартале';
  if (item.period === 'month') return `Вы не прошли «${t}» в этом месяце`;
  if (item.period === 'quarter') return `Вы не отметили «${t}» в этом квартале`;
  return `Вы ещё не отметили в этом году: «${t}»`;
}

export function trainingReminders(items, marks, today) {
  const list = [];
  for (const it of items || []) {
    if (it.hidden) continue;
    const key = periodKey(it.period, today);
    if (!key) continue;
    if (it.period === 'year' && quarterOf(today) < 4) continue;
    const ok = (marks || []).some((m) => m.item_id === it.id && m.period_key === key && m.date);
    if (!ok) list.push({ id: it.id, key: it.key, period: it.period, text: reminderText(it) });
  }
  return list;
}

export function currentMark(item, marks, today) {
  const key = periodKey(item.period, today);
  return (marks || []).find((m) => m.item_id === item.id && m.period_key === key) || null;
}
