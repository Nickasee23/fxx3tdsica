// ТЗ 06.12.2026, стр. 6–9: квартальный баланс часов, сценарий «Дополнительная смена», снижение премии, стаж в кабинете,
// статусы сверки расчётного листка. Чистые функции — общие для сайта и тестов.
import { rub } from './payroll.js';
import { windowMin, calcShift, monthTotals } from './shifts-core.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };

/** Снижение премии за месяц: премия × (1 − % / 100), % в [0, 100], округление до копеек. Неверный ввод → ошибка, премия не меняется. */
export function applyBonusCut(bonus, pct) {
  const p = pct == null || pct === '' ? 0 : Number(String(pct).replace(',', '.'));
  if (!Number.isFinite(p) || p < 0 || p > 100) return { amount: rub(bonus), pct: 0, cut: 0, error: 'Снижение премии — число от 0 до 100' };
  const amount = rub(bonus * (1 - p / 100));
  return { amount, pct: p, cut: rub(bonus - amount), error: null };
}

/**
 * Баланс часов за квартал. months: [{ym, norm|null, fact, plan, complete}] — три месяца квартала.
 * Остаток = max(0, норма − факт); превышение отдельно; прогноз = факт + запланированные (смена учтена один раз: план — только будущие).
 * Для примера ТЗ (511; 150/180): остаток 331, исходная норма оставшихся месяцев 361, можно запланировать на 30 ч меньше (−30).
 */
export function quarterBalance(qNorm, months) {
  const fact = r3(months.reduce((s, m) => s + (Number(m.fact) || 0), 0));
  const plan = r3(months.reduce((s, m) => s + (Number(m.plan) || 0), 0));
  const known = qNorm != null && qNorm !== '' && Number.isFinite(Number(qNorm));
  if (!known) return { status: 'Норма уточняется', fact, plan, forecast: r3(fact + plan), norm: null, months: months.map((m) => ({ ...m, dev: null })) };
  const N = Number(qNorm);
  const remaining = r3(Math.max(0, N - fact)), over = r3(Math.max(0, fact - N));
  const done = months.filter((m) => m.complete);
  const restNorm = r3(N - done.reduce((s, m) => s + (Number(m.norm) || 0), 0));
  const forecast = r3(fact + plan), forecastOver = r3(Math.max(0, forecast - N));
  return {
    status: 'ok', norm: N, fact, plan, remaining, over, forecast, forecastOver,
    restNorm, planDelta: r3(remaining - restNorm), // < 0 — можно отработать меньше исходной нормы оставшихся месяцев
    months: months.map((m) => ({ ...m, dev: m.norm == null ? null : r3((Number(m.fact) || 0) + (Number(m.plan) || 0) - m.norm) })),
  };
}

/** Часы дополнительной смены по времени начала и конца (конец ≤ начала — через полночь). */
export function extraShiftHours({ start, end, hours }, { night = { start: '22:00', end: '06:00' }, evening = null } = {}) {
  const a = toMin(start), b0 = toMin(end);
  if (a == null || b0 == null) {
    const h = Number(String(hours ?? '').replace(',', '.'));
    if (!(h > 0 && h <= 24)) return { error: 'Укажите начало и конец смены (ЧЧ:ММ) или часы от 0 до 24' };
    return { tabel: r3(h), night: 0, evening: 0, manual: true, crossesMidnight: false };
  }
  const b = b0 <= a ? b0 + 1440 : b0;
  const ns = toMin(night.start), ne = toMin(night.end);
  const ev = evening && toMin(evening.start) != null ? [toMin(evening.start), toMin(evening.end)] : null;
  return { tabel: r3((b - a) / 60), night: r3(windowMin(a, b, ns, ne) / 60), evening: ev ? r3(windowMin(a, b, ev[0], ev[1]) / 60) : 0, crossesMidnight: b > 1440, manual: false };
}

/**
 * «На сколько изменится зарплата, если выйти в выходной»: полный перерасчёт месяца дважды.
 * compute(input) → результат computeMonth; day = {date, tabel, night, evening, holiday?}. Табель не меняется (только прогноз).
 */
export function extraScenario(compute, input, day) {
  const busy = (input.days || []).find((d) => d.date === day.date && (Number(d.tabel) || 0) > 0);
  if (busy) return { conflict: `На ${day.date} уже есть работа (${busy.tabel} ч) — выберите свой выходной` };
  const ov = { ...(input.override || {}) };
  for (const k of ['tabel', 'night', 'evening', 'holiday']) if (ov[k] != null) ov[k] = r3(ov[k] + (Number(day[k]) || 0));
  const withIn = { ...input, days: [...(input.days || []), { date: day.date, tabel: day.tabel, night: day.night || 0, evening: day.evening || 0, split: 0, holiday: day.holiday || 0 }], parts: input.parts ? [...input.parts, { date: day.date, hours: day.tabel }] : input.parts, override: ov };
  if (day.totals) { withIn.days = day.totals.days_list; withIn.parts = day.totals.tabelParts; } // смена из каталога: полная раскладка по датам частей
  const now = compute(input), w = compute(withIn);
  if (now.error || w.error) return { error: now.error || w.error };
  const net = (R) => rub(R.accrued - (R.withholding ? R.withholding.total : 0));
  const pick = (R) => ({ hours: R.hours ? R.hours.tabel : null, accrued: R.accrued, withheld: R.withholding ? R.withholding.total : 0, net: net(R) });
  const a = pick(now), b = pick(w);
  const codes = [...new Set([...now.lines.map((l) => l.code), ...w.lines.map((l) => l.code)])];
  const amt = (R, c) => R.lines.filter((l) => l.code === c).reduce((s, l) => s + l.amount, 0);
  const lines = codes.map((c) => ({ code: c, title: (w.lines.find((l) => l.code === c) || now.lines.find((l) => l.code === c)).title, now: rub(amt(now, c)), with: rub(amt(w, c)), diff: rub(amt(w, c) - amt(now, c)) })).filter((x) => Math.abs(x.diff) >= 0.01);
  return { now: a, with: b, diff: { hours: r3((b.hours || 0) - (a.hours || 0)), accrued: rub(b.accrued - a.accrued), withheld: rub(b.withheld - a.withheld), net: rub(b.net - a.net) }, lines };
}

/** Стаж в кабинете: непрерывный — от даты начала непрерывного стажа; общий — начальное значение на дату отсчёта + прошедшее время. */
export function serviceAt(P = {}, date) {
  const diff = (from, to) => { if (!from || from > to) return null; const [y1, m1, d1] = from.split('-').map(Number), [y2, m2, d2] = to.split('-').map(Number); let m = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0); return { y: Math.floor(m / 12), m: m % 12 }; };
  const cont = diff(P.seniority_start, date);
  let gen = null;
  if (P.service_initial_date && (P.service_initial_years != null || P.service_initial_months != null)) {
    const e = diff(P.service_initial_date, date);
    if (e) { const t = (Number(P.service_initial_years) || 0) * 12 + (Number(P.service_initial_months) || 0) + e.y * 12 + e.m; gen = { y: Math.floor(t / 12), m: t % 12 }; }
  }
  return { continuous: cont, general: gen || cont, date, generalFromInitial: !!gen };
}
export const fmtYM = (x) => (x ? `${x.y} ${plural(x.y, 'год', 'года', 'лет')} ${x.m} мес.` : 'не указан');
function plural(n, a, b, c) { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d >= 2 && d <= 4 && (h < 12 || h > 14) ? b : c; }

/** Статус строки сверки листка (ТЗ стр. 9) */
export const SLIP_STATUS = { ok: 'Совпало', diff: 'Есть расхождение', unclear: 'Нужно уточнить', manual: 'Введено по листку, формула не проверена' };
export function slipStatus(line, slipValue) {
  if (slipValue == null || slipValue === '') return null;
  if (line && line.extra) return 'manual';
  if (!line) return 'unclear';
  return Math.abs(Number(slipValue) - line.amount) < 0.01 ? 'ok' : 'diff';
}

const quarterKey = (ym) => `${ym.slice(0, 4)}-Q${Math.ceil(Number(ym.slice(5, 7)) / 3)}`;
/**
 * Дополнительная смена из каталога смен: часы по раскладке (подмены, ночные, вечерние, разрывные, праздничные), разнесённые по
 * месяцам и кварталам. entries — записи календаря месяца ym; tpl — шаблон смены {code, segments, breaks, extra, norm_paid_min};
 * opts — те же, что у monthTotals. Табель смены относится к месяцу даты начала (как в календаре), ночные/вечерние/праздничные
 * часы — к месяцам своих частей (переход через полночь на 1-е число и т. п.). Ничего не записывается.
 */
export function templateExtra(ym, entries, tpl, date, opts) {
  const r = calcShift(date, tpl, opts);
  const entry = { date, kind: 'shift', data: { code: tpl.code, segments: tpl.segments, breaks: tpl.breaks || [], extra: tpl.extra || [], norm_paid_min: tpl.norm_paid_min } };
  const base = monthTotals(ym, entries, opts), w = monthTotals(ym, [...entries, entry], opts);
  const sum = (t, k) => t.days_list.reduce((x, d) => x + (d[k] || 0), 0);
  const d = (k) => r3(sum(w, k) - sum(base, k));
  const startMonth = date.slice(0, 7);
  const months = Object.entries(r.months).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([month, x]) => ({
    month, quarter: quarterKey(month), work: r3(x.work / 60), night: r3(x.night / 60), evening: r3(x.evening / 60), holiday: r3(x.holiday / 60),
    tabel: month === startMonth ? r3(r.paid / 60) : 0,
  }));
  const quarters = [...new Set(months.map((m) => m.quarter))];
  return {
    entry, shift: r, months, quarters, crossesMonth: months.length > 1, crossesQuarter: quarters.length > 1,
    inMonth: months.some((m) => m.month === ym), paidHours: r3(r.paid / 60), splitHours: r3((r.gapMin || 0) / 60),
    day: { date, totals: w, tabel: d('tabel'), night: d('night'), evening: d('evening'), holiday: d('holiday') },
  };
}
