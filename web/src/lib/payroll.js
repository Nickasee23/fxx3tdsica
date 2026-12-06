// Расчёт зарплаты машиниста по ТЗ «Личный кабинет» (05.12.2026, стр. 10–15). Чистые функции: сайт и тесты используют один модуль.
// Обозначения: С — часовая ставка квартала (полная точность), Ч — табельные часы периода. Деньги округляются до копеек
// только в показанных строках; ставка и средняя норма в промежуточных вычислениях — точные.
/** Версия формул расчёта: сохраняется в снимке закрытого месяца; менять при изменении правил расчёта */
export const FORMULA_VERSION = 'pay-2026-12-06';
export const PAY_DEFAULTS = {
  tariff: 60501,          // тариф (оклад) машиниста, ₽
  k: 1.12,                // множитель — только в указанных видах
  night_pct: 35, evening_pct: 20, split_pct: 30, harm_pct: 12, bonus_pct: 40, district_pct: 15, ndfl_pct: 13, ndfl_high_pct: 15, union_pct: 1,
  class_pct: { 0: 0, 3: 5, 2: 10, 1: 15 },     // класс квалификации → %
};
// Шкала выслуги ЕМУП «Метрополитен» (положение от 25.02.2025, стр. 28)
export const SENIORITY_SCALE = [
  { from: 25, pct: 25, label: 'Свыше 25 лет' }, { from: 20, pct: 24, label: 'От 20 до 25 лет' }, { from: 15, pct: 23, label: 'От 15 до 20 лет' },
  { from: 10, pct: 21, label: 'От 10 до 15 лет' }, { from: 5, pct: 19, label: 'От 5 до 10 лет' }, { from: 3, pct: 15, label: 'От 3 до 5 лет' },
  { from: 1, pct: 12, label: 'От 1 года до 3 лет' },
];
/** Числа из настроек (Администрирование → Тексты и справочники → Параметры расчёта) поверх значений по умолчанию. Формулы не меняются:
 *  пока настройка пуста или совпадает с кодом, расчёт тот же до копейки. Неверные значения игнорируются. */
export const PAY_PARAM_LIMITS = { tariff: [10000, 500000], k: [1, 2], night_pct: [0, 100], evening_pct: [0, 100], split_pct: [0, 100], harm_pct: [0, 100], bonus_pct: [0, 100], district_pct: [0, 100], ndfl_pct: [0, 30], ndfl_high_pct: [0, 40], union_pct: [0, 10] };
const BASE_DEFAULTS = JSON.parse(JSON.stringify({ ...PAY_DEFAULTS, scale: SENIORITY_SCALE.map((x) => x.pct) }));
export function payParamsError(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'Ожидается набор параметров';
  for (const [k, [lo, hi]] of Object.entries(PAY_PARAM_LIMITS)) if (k in v && !(Number.isFinite(Number(v[k])) && Number(v[k]) >= lo && Number(v[k]) <= hi)) return `Параметр «${k}»: число от ${lo} до ${hi}`;
  if (v.class_pct) for (const c of ['1', '2', '3']) if (c in v.class_pct && !(Number(v.class_pct[c]) >= 0 && Number(v.class_pct[c]) <= 50)) return `Класс ${c}: процент от 0 до 50`;
  if (v.seniority_pct && !(Array.isArray(v.seniority_pct) && v.seniority_pct.length === SENIORITY_SCALE.length && v.seniority_pct.every((x) => Number(x) >= 0 && Number(x) <= 60))) return `Шкала выслуги: ${SENIORITY_SCALE.length} чисел от 0 до 60`;
  return null;
}
export function applyPayParams(v) {
  const bad = v && typeof v === 'object' ? payParamsError(v) : null;
  const src = v && typeof v === 'object' && !bad ? v : {};
  for (const k of Object.keys(PAY_PARAM_LIMITS)) PAY_DEFAULTS[k] = k in src ? Number(src[k]) : BASE_DEFAULTS[k];
  PAY_DEFAULTS.class_pct = { ...BASE_DEFAULTS.class_pct };
  for (const c of ['1', '2', '3']) if (src.class_pct && c in src.class_pct) PAY_DEFAULTS.class_pct[c] = Number(src.class_pct[c]);
  SENIORITY_SCALE.forEach((row, i) => { row.pct = src.seniority_pct ? Number(src.seniority_pct[i]) : BASE_DEFAULTS.scale[i]; });
}
export const payParamsDefaults = () => ({ ...Object.fromEntries(Object.keys(PAY_PARAM_LIMITS).map((k) => [k, BASE_DEFAULTS[k]])), class_pct: { 1: BASE_DEFAULTS.class_pct[1], 2: BASE_DEFAULTS.class_pct[2], 3: BASE_DEFAULTS.class_pct[3] }, seniority_pct: BASE_DEFAULTS.scale.slice() });
export const rub = (x) => (x == null || !Number.isFinite(x) ? null : Math.round((x + Math.sign(x) * 1e-9) * 100) / 100);
export const fmtRub = (x) => (x == null ? '—' : x.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽');

// Старший машинист (ТЗ-2, стр. 2): 5% от оплаты по виду 7 за часы, попавшие в период назначения, но не раньше 01.01.2027.
export const SENIOR_FROM = '2027-01-01', SENIOR_PCT = 5;
/** Назначения старшего машиниста: profile.senior_history [{from, to?, basis?}] (дата окончания входит в период) */
export const seniorPeriods = (profile = {}) => (Array.isArray(profile.senior_history) ? profile.senior_history : []).filter((x) => x && x.from);
export const seniorOn = (profile, date) => date >= SENIOR_FROM && seniorPeriods(profile).some((x) => x.from <= date && (!x.to || date <= x.to));
/** Квартал месяца 'YYYY-MM' → номер 1..4 и месяцы квартала */
export const quarterOf = (ym) => { const m = Number(ym.slice(5, 7)); const q = Math.ceil(m / 3); return { q, months: [0, 1, 2].map((i) => `${ym.slice(0, 4)}-${String((q - 1) * 3 + 1 + i).padStart(2, '0')}`) }; };
/** Часовая ставка = тариф × 3 / норма квартала (= тариф / средняя месячная норма квартала) */
export const hourlyRate = (tariff, quarterNorm) => (quarterNorm > 0 ? (tariff * 3) / quarterNorm : null);

/** Полных лет непрерывного стажа на дату (право — ежегодно на день приёма: годы считаются от даты начала стажа) */
export function serviceYears(start, date) {
  if (!start) return null;
  const [y1, m1, d1] = start.split('-').map(Number), [y2, m2, d2] = date.split('-').map(Number);
  let y = y2 - y1; if (m2 < m1 || (m2 === m1 && d2 < d1)) y--; return Math.max(0, y);
}
/** Процент выслуги на дату — по формуле от даты начала стажа. profile: { seniority_start, young_specialist (вручную), seniority_history: [{from, pct, basis}] }.
 *  Явная запись истории (кадровое решение) имеет приоритет. Ровно 25 лет — 24 % (шкала «от 20 до 25»), свыше 25 лет — 25 % (ответ владельца, п. 8). */
export function seniorityOn(profile = {}, date) {
  const hist = (profile.seniority_history || []).filter((h) => h.from && h.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  if (hist) return { pct: Number(hist.pct) || 0, basis: hist.basis || 'Запись истории выслуги', years: serviceYears(profile.seniority_start, date), from: hist.from };
  const years = serviceYears(profile.seniority_start, date);
  if (years == null) return { pct: 0, basis: 'Дата начала стажа не указана', years: null };
  if (years < 1) return profile.young_specialist ? { pct: 10, basis: 'Молодой специалист (отмечено в профиле)', years } : { pct: 0, basis: 'Стаж менее года, статус молодого специалиста не отмечен', years };
  const exact25 = years === 25 && profile.seniority_start && date.slice(5) === profile.seniority_start.slice(5);
  const row = SENIORITY_SCALE.find((s) => (s.from === 25 ? years > 25 || (years === 25 && !exact25) : years >= s.from));
  return { pct: row.pct, basis: `${row.label} (${years} полн. лет)`, years };
}
/** Класс квалификации на дату: profile.class_history [{from, cls}] или profile.cls */
export function classOn(profile = {}, date) {
  const h = (profile.class_history || []).filter((x) => x.from && x.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  const cls = Number(h ? h.cls : profile.cls) || 0;
  return { cls, pct: PAY_DEFAULTS.class_pct[cls] || 0 };
}

/**
 * Расчёт месяца.
 * input: {
 *   month: 'YYYY-MM', tariff, quarterNorm, monthNorm,
 *   days: [{date, tabel, night, evening, split, holiday}]   — часы по датам (табель и категории), уже разложенные по фактическим датам
 *   override: {tabel?, night?, evening?, split?, holiday?}  — ручная правка часов категорий за месяц (проверка/корректировка)
 *   profile: {seniority_start, young_specialist, seniority_history, cls, class_history, union_member}
 *   confirmed: { overtime_hours, overtime: [сумма1, сумма2], seniority?, bonus_adjust?, ndfl?, extra: [{code,title,amount,district:false,union:true}] }
 *   bonus_overtime: bool — галочка «Начислять премию на сверхурочные» (по умолчанию снята)
 *   paid: { advance, interim: [{title, amount}] }
 *   params: переопределение PAY_DEFAULTS
 * }
 */
export function computeMonth(input) {
  const P = { ...PAY_DEFAULTS, ...(input.params || {}) };
  const tariff = Number(input.tariff ?? P.tariff);
  const C = hourlyRate(tariff, input.quarterNorm);
  if (C == null) return { error: 'Официальная норма за выбранный год ещё не получена', lines: [] };
  const days = input.days || [];
  const sum = (k) => days.reduce((s, d) => s + (Number(d[k]) || 0), 0);
  const ov = input.override || {};
  const H = {};
  for (const k of ['tabel', 'night', 'evening', 'split', 'holiday']) H[k] = ov[k] != null && ov[k] !== '' ? Number(ov[k]) : sum(k);
  const K = P.k, pct = (x) => x / 100;
  const L = []; const add = (code, title, amount, meta = {}) => { const a = rub(amount); L.push({ code, title, amount: a, ...meta }); return a; };
  // справочно: оклад при полной норме месяца
  const fullSalary = input.monthNorm ? rub(C * input.monthNorm) : null;
  // Ч — все табельные часы месяца (ответ владельца): из них считаются оклад (вид 7), класс, вредность и остальные надбавки «за все часы».
  // Сверхурочные — отдельные строки 72.74 и 73.76, из табеля не вычитаются (сентябрь: вид 7 = 115,60 ч → 39 738,16; база премии 57 200,41).
  const base7 = add('7', 'Оплата по окладу', C * H.tabel, { hours: H.tabel, formula: 'С × Ч', bonus: true, district: true });
  // старший машинист · 5%: база — оплата вида 7 за часы в период назначения (по местным датам частей смены), округление строки один раз
  const prof0 = input.profile || {};
  let senior = 0;
  const sin = input.senior_in || {}; // куда входит надбавка «Старший машинист»: по умолчанию НИКУДА (настройки правил зарплаты)
  if (seniorPeriods(prof0).length) {
    const tabelTyped = ov.tabel != null && ov.tabel !== '';
    let parts = Array.isArray(input.parts) && input.parts.length ? input.parts : days.map((d) => ({ date: d.date, hours: Number(d.tabel) || 0 }));
    let sNote = null;
    if (tabelTyped) {
      // часы введены вручную: распределяем их по датам пропорционально табелю смен (если смен нет — по середине месяца)
      const tot = parts.reduce((s, x) => s + x.hours, 0);
      parts = tot > 0 ? parts.map((x) => ({ ...x, hours: (x.hours / tot) * H.tabel })) : [{ date: `${input.month}-15`, hours: H.tabel }];
      if (!(tot > 0)) sNote = 'Часы введены вручную без смен — дата для периода назначения взята по середине месяца';
    }
    const inP = parts.filter((x) => seniorOn(prof0, x.date) && x.hours > 0);
    const hrs = inP.reduce((s, x) => s + x.hours, 0);
    const base = rub(C * hrs);
    const dates = inP.map((x) => x.date).sort();
    senior = add('senior', `Старший машинист · ${SENIOR_PCT}%`, base * SENIOR_PCT / 100, { hours: Math.round(hrs * 1000) / 1000, base, pct: SENIOR_PCT, dates: dates.length ? [dates[0], dates[dates.length - 1]] : [], formula: `вид 7 за часы в период назначения × ${SENIOR_PCT}%`, bonus: !!sin.bonus, district: !!sin.district, in_advance: !!sin.advance, note: sNote || `В базу входит: премия — ${sin.bonus ? 'да' : 'нет'}, районный коэффициент — ${sin.district ? 'да' : 'нет'}, аванс — ${sin.advance ? 'да' : 'нет'} (настройки правил зарплаты)` });
  }
  const night = add('26', 'Доплата за работу в ночное время (35%)', C * H.night * pct(P.night_pct) * K, { hours: H.night, formula: `С × ночные ч × ${P.night_pct}% × ${K}`, bonus: true, district: true });
  const evening = add('90', 'Доплата за работу в вечернее время машиниста на линии', C * H.evening * pct(P.evening_pct) * K, { hours: H.evening, formula: `С × вечерние ч × ${P.evening_pct}% × ${K}`, bonus: true, district: true });
  const split = add('161/162', 'Доплата за работу с разделённым рабочим временем', C * H.split * pct(P.split_pct) * K, { hours: H.split, formula: `С × разрывные ч × ${P.split_pct}% × ${K}`, bonus: true, district: true });
  // класс и выслуга — по дате работы (смена процента в середине месяца раскладывается по датам)
  const prof = input.profile || {};
  const byDate = (fn) => { if (!days.length || ov.tabel != null) { const r = fn(prof, `${input.month}-15`); return { amount: C * H.tabel * pct(r.pct), pcts: [r] }; } let a = 0; const pcts = []; for (const d of days) { const r = fn(prof, d.date); a += C * (Number(d.tabel) || 0) * pct(r.pct); if (!pcts.some((x) => x.pct === r.pct)) pcts.push({ ...r, from: d.date }); } return { amount: a, pcts }; };
  const cl = byDate(classOn);
  const clsAmt = cl.pcts.some((x) => x.pct) ? add('25', 'Надбавка за класс квалификации', cl.amount * K, { hours: H.tabel, formula: `С × Ч × % класса × ${K}`, pcts: cl.pcts, bonus: true, district: true }) : 0;
  const harm = add('57', 'Надбавка за вредные условия труда', C * H.tabel * pct(P.harm_pct), { hours: H.tabel, formula: `С × Ч × ${P.harm_pct}% (без ${K})`, bonus: true, district: true });
  const holiday = H.holiday ? add('13', 'Доплата за работу в праздничные дни', C * H.holiday * K, { hours: H.holiday, formula: `С × праздничные ч × ${K}`, bonus: false, district: true }) : 0;
  const conf = input.confirmed || {};
  const otHours = conf.overtime_hours != null && conf.overtime_hours !== '' ? Number(conf.overtime_hours) || 0 : Number(input.overtime_auto?.hours) || 0;
  const otLines = (conf.overtime || []).map(Number).filter((x) => Number.isFinite(x) && x);
  // Сверхурочные: суммы из квитка (если введены) или автоматически по часам — оплата и доплата по С × ч × 1,12 каждая
  // (как праздничные в двойном размере и как в сентябрьском квитке: 6,50 ч → 2 502,54 + 2 502,54).
  // Часы — введённые или рассчитанные за учётный период (квартал: табель квартала − норма квартала, в последнем месяце квартала).
  const otAuto = !otLines.length && otHours > 0;
  const ot = otAuto
    ? [add('72.74', 'Оплата за работу в сверхурочное время', C * otHours * K, { hours: otHours, formula: `С × сверхурочные ч × ${K}`, auto: true, bonus: !!input.bonus_overtime, district: true }),
      add('73.76', 'Доплата за работу в сверхурочное время', C * otHours * K, { hours: otHours, formula: `С × сверхурочные ч × ${K} (двойной размер)`, auto: true, bonus: !!input.bonus_overtime, district: true })]
    : otLines.map((a, i) => add(i ? '73.76' : '72.74', i ? 'Доплата за работу в сверхурочное время' : 'Оплата за работу в сверхурочное время', a, { hours: otHours || null, confirmed: true, bonus: !!input.bonus_overtime, district: true }));
  // Выслуга (ответ владельца): % × (оклад + обе строки сверхурочных); на оклад дополнительно множитель 1,12.
  // Сентябрь: 5 340,81 + 12% × (2 502,54 × 2) = 5 941,42. Сумма считается сама; ручной ввод — только необязательная замена.
  const sen = byDate(seniorityOn);
  const otSum = ot.reduce((s, x) => s + x, 0);
  const senPct = H.tabel > 0 ? sen.amount / (C * H.tabel) : pct((sen.pcts[0] || {}).pct || 0);
  const senHoursPart = sen.amount * K, senOtPart = otSum * senPct;
  const senCalc = rub(senHoursPart + senOtPart);
  const senMeta = { hours: H.tabel, formula: otSum ? `С × Ч × % выслуги × ${K} + % выслуги × сверхурочные` : `С × Ч × % выслуги × ${K}`, hours_part: rub(senHoursPart), overtime_part: rub(senOtPart), pcts: sen.pcts, district: true };
  const senAmt = conf.seniority != null && conf.seniority !== '' ? add('49', 'Надбавка за выслугу лет', Number(conf.seniority), { ...senMeta, confirmed: true, calc: senCalc, note: senCalc !== rub(Number(conf.seniority)) ? `Введено вручную; по формуле ${fmtRub(senCalc)}` : null })
    : add('49', 'Надбавка за выслугу лет', senCalc, senMeta);
  // премия (вид 11): 40 % базы; выслуга, РК и праздничные — не входят; сверхурочные — только с галочкой
  const bonusBase = base7 + night + clsAmt + harm + evening + split + (sin.bonus ? senior : 0) + (input.bonus_overtime ? ot.reduce((s, x) => s + x, 0) : 0);
  const bonusCalc = rub(rub(bonusBase) * pct(P.bonus_pct));
  // ТЗ 06.12 стр. 9: снижение премии за месяц, % — после правила «премия на сверхурочные», один раз, до копеек
  const cutP = Number(conf.bonus_cut_pct);
  const cutPct = Number.isFinite(cutP) && cutP > 0 && cutP <= 100 ? cutP : 0;
  const bonusAfterCut = rub(bonusCalc * (1 - cutPct / 100));
  const bonusAdj = Number(conf.bonus_adjust) || 0;
  const bonus = add('11', `Премия по результатам работы (${P.bonus_pct}%)`, bonusAfterCut + bonusAdj, { base: rub(bonusBase), calc: bonusCalc, cut_pct: cutPct || null, cut: cutPct ? rub(bonusCalc - bonusAfterCut) : null, adjust: bonusAdj || null, adjust_note: conf.bonus_adjust_note || null, district: true });
  const extra = (conf.extra || []).filter((x) => Number(x.amount)).map((x) => add(x.code || '—', x.title || 'Прочее начисление', Number(x.amount), { confirmed: true, district: !!x.district, union: x.union !== false, extra: true }));
  // районный коэффициент 15 % от входящих начислений (до самого РК)
  const districtBase = L.filter((l) => l.district).reduce((s, l) => s + l.amount, 0);
  const district = add('44', `Районный коэффициент (${P.district_pct}%)`, rub(districtBase) * pct(P.district_pct), { base: rub(districtBase) });
  const accrued = rub(L.reduce((s, l) => s + l.amount, 0));
  // удержания: НДФЛ 13 % (или фактически удержанный), профвзнос 1 % для члена профсоюза (база — без больничного работодателя)
  // НДФЛ нарастающим итогом с начала года (как бухгалтерия): налог с (доход прошлых месяцев + этот месяц) минус уже удержанное.
  // Нет данных прошлых месяцев → в январе начало с нуля; в остальных месяцах — простой расчёт «налог с месяца» (метод указан в результате)
  const ytd = input.ytd && input.ytd.income_prev != null && input.ytd.income_prev !== '' ? input.ytd : String(input.month || '').slice(5, 7) === '01' ? { income_prev: 0, ndfl_prev: 0 } : null;
  let ndflCalc, ndflMethod = 'month';
  if (ytd) {
    const prevInc = Number(ytd.income_prev) || 0, prevTax = ytd.ndfl_prev != null && ytd.ndfl_prev !== '' ? Number(ytd.ndfl_prev) : Math.round(ndflYear(prevInc, P));
    ndflCalc = Math.max(0, Math.round(ndflYear(prevInc + accrued, P)) - prevTax); ndflMethod = 'ytd';
  } else ndflCalc = Math.round(accrued * pct(P.ndfl_pct));
  const ndfl = conf.ndfl != null && conf.ndfl !== '' ? rub(Number(conf.ndfl)) : ndflCalc;
  const unionBase = rub(L.filter((l) => l.union !== false).reduce((s, l) => s + l.amount, 0));
  // профвзнос — только если в профиле отмечено членство; не указано → не удерживается (не предполагаем)
  const union = prof.union_member === true ? rub(unionBase * pct(P.union_pct)) : 0;
  const withheld = rub(ndfl + union);
  const paid = input.paid || {};
  const interim = (paid.interim || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const remainder = rub(accrued - withheld - (Number(paid.advance) || 0) - interim);
  return {
    rate: C, quarterNorm: input.quarterNorm, monthNorm: input.monthNorm, fullSalary, hours: H, lines: L,
    bonus: { base: rub(bonusBase), pct: P.bonus_pct, amount: bonus, calc: bonusCalc, cut_pct: cutPct, cut: rub(bonusCalc - bonusAfterCut), overtime_included: !!input.bonus_overtime },
    district: { base: rub(districtBase), amount: district }, accrued,
    withholding: { ndfl, ndfl_calc: ndflCalc, ndfl_method: ndflMethod, income_ytd: ytd ? rub((Number(ytd.income_prev) || 0) + accrued) : null, ndfl_high: ytd ? (Number(ytd.income_prev) || 0) + accrued > NDFL_THRESHOLD : false, union_known: prof.union_member === true || prof.union_member === false, ndfl_actual: conf.ndfl != null && conf.ndfl !== '', union, union_base: unionBase, total: withheld },
    paid: { advance: Number(paid.advance) || 0, interim }, remainder,
  };
}

/** НДФЛ за год нарастающим: 13 % до 2,4 млн ₽, 15 % с превышения (ст. 224 НК, доход сверх 2,4 млн в год) */
export const NDFL_THRESHOLD = 2400000;
export function ndflYear(income, P = PAY_DEFAULTS) {
  const lo = (P.ndfl_pct ?? 13) / 100, hi = (P.ndfl_high_pct ?? 15) / 100, x = Math.max(0, Number(income) || 0);
  return x <= NDFL_THRESHOLD ? x * lo : NDFL_THRESHOLD * lo + (x - NDFL_THRESHOLD) * hi;
}
/** Ручные начисления, которые сайт не считает (средний заработок): по умолчанию без РК и без профвзноса */
export const MANUAL_KINDS = [
  { code: '113', title: 'Больничный за счёт работодателя (первые 3 дня)', district: false, union: false },
  { code: '85.285', title: 'Оплата донорских дней', district: false, union: false },
];
export const MANUAL_NOTE = 'не рассчитывается автоматически — введите сумму из расчётного листка';

/** Аванс за 1–15-е: фактические часы и доплаты по тем же формулам + РК; премия и выслуга не входят */
export function computeAdvance(input) {
  const days = (input.days || []).filter((d) => Number(d.date.slice(8, 10)) <= 15);
  const r = computeMonth({ ...input, days, override: {}, confirmed: { overtime: [] }, overtime_auto: null, bonus_overtime: false });
  if (r.error) return r;
  const lines = r.lines.filter((l) => !['11', '49', '44'].includes(l.code) && (l.code !== 'senior' || (input.senior_in || {}).advance));
  const base = rub(lines.reduce((s, l) => s + l.amount, 0));
  const P = { ...PAY_DEFAULTS, ...(input.params || {}) };
  const district = rub(base * P.district_pct / 100);
  const accrued = rub(base + district);
  const ndfl = Math.round(accrued * P.ndfl_pct / 100);
  const union = (input.profile || {}).union_member === true ? rub(accrued * P.union_pct / 100) : 0;
  return { lines, district, accrued, ndfl, union, expected: rub(accrued - ndfl - union), hours: lines.find((l) => l.code === '7')?.hours ?? 0 };
}

/**
 * Построчное сравнение расчёта сайта с фактическими цифрами расчётного листка + детерминированные подсказки (ИИ — только пояснение сверху).
 * slip: { q_<код>: сумма, ndfl, ... }; R — результат computeMonth. Возвращает { diffs, hints, key }.
 */
export function slipDiff(R, S = {}, flags = {}) {
  const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
  const QK = (code) => 'q_' + String(code).replace(/[^0-9a-z]/gi, '_');
  const diffs = []; let matched = 0;
  for (const l of R.lines || []) {
    const q = num(S[QK(l.code)] ?? (l.code === '25' ? S.q_class : undefined)); if (q == null) continue;
    const d = rub(q - l.amount); if (Math.abs(d) < 0.01) matched++; if (Math.abs(d) >= 0.01) diffs.push({ code: l.code, title: l.title, site: l.amount, slip: q, diff: d, hours: l.hours ?? null });
  }
  const nd = num(S.ndfl);
  if (nd != null && R.withholding && Math.abs(nd - R.withholding.ndfl_calc) >= 1) diffs.push({ code: 'ndfl', title: 'НДФЛ', site: R.withholding.ndfl_calc, slip: nd, diff: rub(nd - R.withholding.ndfl_calc), hours: null });
  const hints = [];
  // премия выше в листке, всё остальное совпало (РК может отличаться только на 15 % разницы премии и прочих начислений)
  const b11 = diffs.find((x) => x.code === '11');
  const others = diffs.filter((x) => !['11', '44', 'ndfl'].includes(x.code));
  const d44 = diffs.find((x) => x.code === '44');
  const bonusPct = (R.bonus && R.bonus.pct) || 40, distPct = 15;
  let bonusOnly = false;
  if (b11 && b11.diff > 1 && !others.length && (!d44 || d44.diff >= b11.diff * distPct / 100 - 1)) {
    bonusOnly = true;
    const X = rub(b11.diff / (bonusPct / 100));
    hints.push(`11: база премии в листке на ${X.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽ больше — проверьте неучтённое начисление или введите корректировку премии (${b11.diff.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽).`);
  }
  for (const x of diffs) {
    if (bonusOnly && x.code === '11') continue;
    const abs = Math.abs(x.diff), rel = x.site ? abs / Math.abs(x.site) : null;
    if (x.code === 'ndfl') {
      hints.push(abs <= 1 ? 'НДФЛ: разница в 1 ₽ — округление или налог нарастающим итогом (введите доход и налог прошлых месяцев).' : 'НДФЛ: разница больше рубля — вероятно, другая налоговая база (не учтено начисление или выплата) или налог прошлых месяцев удержан иначе.');
      continue;
    }
    if (!x.site) { hints.push(`${x.code}: на сайте начисления нет, а в листке есть — возможно, не внесена доплата или не заданы часы.`); continue; }
    if (!x.slip) { hints.push(`${x.code}: в листке начисления нет, а сайт его считает — проверьте, положена ли доплата (период назначения, правило).`); continue; }
    if (Math.abs(x.slip / x.site - 1.12) < 0.004) hints.push(`${x.code}: листок больше ровно в 1,12 раза — на сайте, вероятно, не применён районный множитель 1,12.`);
    else if (Math.abs(x.site / x.slip - 1.12) < 0.004) hints.push(`${x.code}: сайт больше ровно в 1,12 раза — в листке множитель 1,12 не применялся.`);
    else if (abs <= 1) hints.push(`${x.code}: разница до 1 ₽ — округление (копейки или рубли).`);
    else if (x.hours) { const h = x.hours * x.slip / x.site; hints.push(`${x.code}: разница ${rub(abs)} ₽ пропорциональна часам — в листке примерно ${Math.round(h * 100) / 100} ч вместо ${x.hours} ч; проверьте часы (в т. ч. ручные правки и переход через полночь).`); }
  }
  const ov = diffs.find((x) => x.code === '49');
  if (ov && flags.overtime) hints.push('49: выслуга зависит от сверхурочных — проверьте их часы или суммы 72.74/73.76.');
  const key = diffs.map((x) => `${x.code}:${x.site}:${x.slip}`).join('|');
  return { diffs, hints, key, matched };
}
