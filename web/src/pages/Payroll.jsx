// «Расчёт зарплаты» по ТЗ «Личный кабинет» (стр. 10–15): часовая ставка квартала по официальной норме, табельные часы,
// доплаты по датам, премия 40 % (галочка сверхурочных), выслуга, районный коэффициент, аванс, удержания и остаток.
// Чистый расчёт — lib/payroll.js (покрыт тестами с контрольными цифрами ТЗ).
import { useEffect, useMemo, useState, useRef } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Field, Loading, ErrorBox, Badge, toast, useAsync, Icon } from '../ui.jsx';
import { monthTotals, fmtH, fmtTabel, fmtHM0, clock } from '../lib/shifts-core.js';
import { holidaySet } from '../lib/workcal.js';
import { EVENING_RULE, SENIOR_IN_DEFAULT } from '../lib/pay-core.js';
import { FeedbackButton } from '../lib/feedback.jsx';
import { variantsFor, DAY_LABEL } from '../lib/shifts-core.js';
import { extraScenario, extraShiftHours, templateExtra, slipStatus, SLIP_STATUS } from '../lib/pay-extra.js';
import { applyCut, periodsOf } from '../lib/absence-norm.js';
import { cutsFor, AbsenceNormNote, AbsenceEditor } from '../lib/absence.jsx';
const periodsOfSafe = (c) => c?.periods || periodsOf(c?.month?.items || c?.items || []);
import { FORMULA_VERSION, slipDiff, computeMonth, rub, computeAdvance, fmtRub, quarterOf, hourlyRate, seniorityOn, classOn, PAY_DEFAULTS, SENIORITY_SCALE, MANUAL_KINDS } from '../lib/payroll.js';

const ekbToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yekaterinburg' }).format(new Date());
const shiftMonth = (ym, d) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + d, 1)).toISOString().slice(0, 7); };
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const monthName = (ym) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
const h3 = (x) => (x == null ? '—' : String(Math.round(x * 1000) / 1000).replace('.', ','));
const EVENING = EVENING_RULE; // единое правило вида 90 (16:00–22:00) — то же, что в «Расчёте смен»
// Все категории часов — по полному интервалу смены (с подменами и отдыхами); разрывные — автоматически по парам «3хх + 1хх на следующий день»
const PAY_OPTS = (hol) => ({ night: { start: '22:00', end: '06:00' }, evening: EVENING, holidays: hol, fullSpan: true, splitAuto: true });
const tariffOn = (P, ym) => { const h = (P.tariff_history || []).filter((x) => x.from && x.from <= ym + '-31').sort((a, b) => (a.from < b.from ? 1 : -1))[0]; return Number(h?.tariff) || Number(P.tariff) || PAY_DEFAULTS.tariff; };

function UserPick({ uid, setUid, users }) {
  const r = users || { data: { items: [] } };
  if (!r.data?.items?.length) return null;
  return <select value={uid || ''} onChange={(e) => setUid(Number(e.target.value) || null)} aria-label="Машинист"><option value="">Мои данные</option>{r.data.items.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>;
}
const NumIn = ({ value, onInput, label, step = '0.01', ph = 'Не введено' }) => <input type="text" inputMode="decimal" value={value ?? ''} placeholder={ph} aria-label={label} onInput={(e) => onInput(e.target.value === '' ? null : e.target.value)} style="width:100%" />;

export function ExtraPage() { return <PayPage extra />; }
export function PayPage({ extra: extraFocus = false } = {}) {
  const { settings, query } = useApp();
  const [ym, setYm] = useState(query.m || ekbToday().slice(0, 7)), [uid, setUid] = useState(null);
  const [prof, setProf] = useState(null), [slip, setSlip] = useState(null), [edit, setEdit] = useState(false), [open, setOpen] = useState(null);
  const year = Number(ym.slice(0, 4)), q = uid ? `&user_id=${uid}` : '';
  const m = useAsync(() => api(`/api/metro/work/shifts/month?m=${ym}${q}`), [ym, uid]);
  const p = useAsync(() => api(`/api/metro/work/pay/month?m=${ym}${q}`), [ym, uid]);
  const cal = useAsync(() => api(`/api/metro/work/calendar/${year}`), [year]);
  // список машинистов не блокирует страницу (ошибка/задержка не держат «Загрузка…»)
  const users = useAsync(() => api('/api/metro/admin/work/pay/users').catch(() => ({ items: [] })), []);
  const snap = useAsync(() => api(`/api/metro/work/pay/snapshot?m=${ym}${q}`).catch(() => ({ closed: false, current: null, history: [], snapshot: null })), [ym, uid]);
  useEffect(() => { setSlip(null); setProf(null); }, [ym, uid]);
  const totals = useMemo(() => {
    if (!m.data) return null;
    const hol = holidaySet(m.data.calendar, [year - 1, year, year + 1]);
    return monthTotals(ym, m.data.entries, PAY_OPTS(hol));
  }, [m.data, ym]);
  // сверхурочные при суммированном учёте: в последнем месяце квартала — табель квартала минус норма квартала (два прошлых месяца догружаются)
  const qEnd = Number(ym.slice(5)) % 3 === 0;
  const qm = quarterOf(ym).months.filter((x) => x !== ym);
  const q1 = useAsync(() => api(`/api/metro/work/shifts/month?m=${qm[0]}${q}`).catch(() => null), [ym, uid]);
  const q2 = useAsync(() => api(`/api/metro/work/shifts/month?m=${qm[1]}${q}`).catch(() => null), [ym, uid]);
  const err = m.error || p.error;
  if (err) return <div class="container"><Header title="Расчёт зарплаты" back="/metro" /><ErrorBox error={err} /></div>;
  if (!totals || !p.data || snap.loading) return <Loading />;
  // закрытый месяц показывается из снимка (правила на момент закрытия); новые и открытые — по актуальным данным и формулам
  const SNAP = snap.data?.closed ? snap.data.snapshot : null;
  const P = SNAP ? (SNAP.profile || {}) : (prof ?? p.data.profile ?? {});
  const S0 = slip ?? p.data.slip ?? {};
  const S = SNAP ? { ...(SNAP.slip || {}), ...Object.fromEntries(Object.entries(S0).filter(([k]) => /^q_/.test(k))) } : S0;
  const C = cal.data || { status: 'missing', message: cal.loading ? 'Загружаю официальную норму…' : (cal.error?.message || 'Официальная норма за выбранный год ещё не получена'), year };
  const setS = (k, v) => { if (SNAP && !/^q_/.test(k)) return; setSlip({ ...S, [k]: v }); };
  const mi = Number(ym.slice(5)) - 1;
  const quarterNorm = SNAP ? SNAP.input.quarterNorm : C.quarters ? C.quarters[Math.ceil((mi + 1) / 3) - 1] : null, monthNorm = SNAP ? SNAP.input.monthNorm : C.months ? C.months[mi].norm : null;
  const tariff = SNAP ? SNAP.input.tariff : tariffOn(P, ym);
  const qEntries = [...(m.data.entries || []), ...(q1.data?.entries || []), ...(q2.data?.entries || [])];
  const cutsLive = cutsFor(qEntries, C, ym);
  const cuts = SNAP?.absences || cutsLive;
  const monthCut = SNAP?.norms?.monthNormCut ?? cutsLive.month.hours;
  const quarterCut = SNAP?.norms?.quarterNormCut ?? cutsLive.quarterHours;
  const monthFinal = SNAP?.norms?.monthNormFinal ?? applyCut(monthNorm, monthCut).final;
  const quarterFinal = SNAP?.norms?.quarterNormFinal ?? applyCut(quarterNorm, quarterCut).final;
  const qTab = (r) => (r?.data ? monthTotals(r.data.month, r.data.entries, PAY_OPTS(holidaySet(r.data.calendar, [year - 1, year, year + 1]))).tabel : null);
  const qTabs = [qTab(q1), qTab(q2)];
  const quarterTabel = q1.data && q2.data ? (qTabs[0] || 0) + (qTabs[1] || 0) + totals.tabel : null;
  const otAuto = qEnd && quarterFinal != null && qTabs.every((x) => x != null) ? (() => { const tot = qTabs[0] + qTabs[1] + totals.tabel; return { hours: Math.max(0, Math.round((tot - quarterFinal) * 1000) / 1000), quarter_tabel: Math.round(tot * 1000) / 1000 }; })() : null;
  const ov = { tabel: num(S.h_tabel), night: num(S.h_night), evening: num(S.h_evening), split: num(S.h_split), holiday: num(S.h_holiday) };
  const input = {
    month: ym, tariff, quarterNorm, monthNorm, days: totals.days_list, parts: totals.tabelParts, override: ov, profile: P,
    confirmed: { overtime_hours: num(S.ot_hours), overtime: [num(S.ot1), num(S.ot2)].filter((x) => x), seniority: num(S.seniority), bonus_adjust: num(S.bonus_adjust), bonus_cut_pct: num(S.bonus_cut_pct), bonus_adjust_note: S.bonus_adjust_note, ndfl: num(S.ndfl), extra: (S.extra || []).map((x) => ({ ...x, amount: num(x.amount) })) },
    senior_in: { ...SENIOR_IN_DEFAULT, ...(p.data.rules?.senior_in || {}) }, ytd: S.ytd_income_prev != null && S.ytd_income_prev !== '' ? { income_prev: num(S.ytd_income_prev), ndfl_prev: num(S.ytd_ndfl_prev) } : null, overtime_auto: otAuto, bonus_overtime: !!S.bonus_ot, paid: { advance: num(S.advance), interim: (S.interim || []).map((x) => ({ ...x, amount: num(x.amount) })) },
  };
  const R = SNAP ? SNAP.result : computeMonth(input), A = !SNAP && quarterNorm ? computeAdvance(input) : null;
  const sen = seniorityOn(P, ym + '-15'), cls = classOn(P, ym + '-15');
  const SD = slipDiff(R, S), flags = { overtime_auto: R.lines.some((l) => l.auto), ytd: R.withholding?.ndfl_method === 'ytd', senior: R.lines.some((l) => l.code === 'senior'), hours_manual: Object.values(ov).some((x) => x != null), bonus_ot: !!S.bonus_ot };
  const [hint, setHint] = useState(null);
  const [photo, setPhoto] = useState(false);
  const applyPhoto = ({ fields, extra }) => {
    const f = Object.fromEntries(Object.entries(fields).filter(([k]) => !SNAP || /^q_/.test(k)));
    const ex = SNAP ? S.extra || [] : [...(S.extra || []).filter((x) => !extra.some((y) => y.code === x.code)), ...extra];
    setSlip({ ...S, ...f, ...(SNAP ? {} : { extra: ex }) }); toast('Значения внесены в сверку — проверьте и нажмите «Сохранить месяц»');
  };
  // ИИ-пояснение: только при расхождении, с задержкой после ввода; результат кэшируется на сервере
  useEffect(() => {
    setHint(null);
    if (!SD.diffs.length) return undefined;
    const t = setTimeout(() => { api('/api/metro/work/pay/hint', { method: 'POST', body: { month: ym, diffs: SD.diffs.map(({ code, site, slip, hours }) => ({ code, site, slip, hours })), flags } }).then((r) => setHint(r?.text || null)).catch(() => {}); }, 1500);
    return () => clearTimeout(t);
  }, [SD.key, ym]);
  const nowM = ekbToday().slice(0, 7), canClose = !SNAP && ym < nowM && !R.error;
  const closeMonth = async () => {
    if (!confirm('Закрыть месяц? Расчёт сохранится как снимок и больше не будет пересчитываться при изменении тарифа и формул. Открыть заново можно в любой момент.')) return;
    try {
      const slipNoQ = Object.fromEntries(Object.entries(S).filter(([k]) => !/^q_/.test(k)));
      await api('/api/metro/work/pay/close' + (uid ? '?user_id=' + uid : ''), { method: 'POST', body: { month: ym, snapshot: { input: { ...input, profile: null }, result: R, slip: slipNoQ, profile: P, norms: { monthNorm, quarterNorm, monthNormCut: monthCut, quarterNormCut: quarterCut, monthNormFinal: monthFinal, quarterNormFinal: quarterFinal }, absences: cutsLive, formula_version: FORMULA_VERSION } } });
      toast('Месяц закрыт, снимок сохранён'); snap.reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  const reopenMonth = async () => {
    const note = prompt('Почему открываете месяц заново? (необязательно)', '');
    if (note === null) return;
    try { await api('/api/metro/work/pay/reopen' + (uid ? '?user_id=' + uid : ''), { method: 'POST', body: { month: ym, note } }); toast('Месяц открыт: расчёт снова по актуальным правилам'); snap.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const save = async (kind) => {
    try {
      if (kind === 'slip') await api('/api/metro/work/pay/slip' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: { month: ym, lines: S } });
      else await api('/api/metro/work/pay/profile' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: P });
      toast('Сохранено'); kind === 'slip' ? setSlip(null) : (setProf(null), setEdit(false)); p.reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  const QK = (code) => 'q_' + code.replace(/[^0-9a-z]/gi, '_');
  const C_rate = hourlyRate(tariff, quarterNorm);
  const fmtD = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  // интервалы вечерних часов по сменам месяца (начало, конец, часы) — для расшифровки вида 90
  const evS = 16 * 60, evE = 22 * 60;
  const evIv = totals.rows.flatMap((row) => row.r.pieces.filter((p) => p.date.slice(0, 7) === ym && p.evening > 0).map((p) => { const d0 = Math.floor(p.start / 1440) * 1440; return { date: p.date, a: Math.max(p.start, d0 + evS), b: Math.min(p.end, d0 + evE) }; })).filter((x) => x.b > x.a);
  const hoursFor = { '7': 'tabel', '26': 'night', '90': 'evening', '161/162': 'split', '13': 'holiday' };
  const detailDays = (code) => { const k = hoursFor[code] || 'tabel'; return totals.days_list.filter((d) => d[k] > 0); };
  return (
    <div class="container wide pay-page">
      <Header title={'Расчёт зарплаты'} back="/metro" right={<UserPick uid={uid} setUid={setUid} users={users} />} />
      <div class="month-nav"><button class="icon-btn" aria-label="Предыдущий месяц" onClick={() => setYm(shiftMonth(ym, -1))}>‹</button><b>{monthName(ym)}</b><button class="icon-btn" aria-label="Следующий месяц" onClick={() => setYm(shiftMonth(ym, 1))}>›</button><div class="grow" /><a class="btn btn-secondary" href={`#/metro/shifts?m=${ym}`}><Icon name="calendar" size={18} /> Смены</a></div>

      <SnapBanner snap={snap.data} closed={!!SNAP} canClose={canClose} onClose={closeMonth} onReopen={reopenMonth} fmtD={fmtD} />
      <Card>
        <div class="row wrap"><h3 class="grow" style="margin:0">Норма и ставка</h3>{C.status === 'missing' ? <Badge tone="orange">Норма не получена</Badge> : C.draft_newer ? <Badge tone="orange">Есть непроверенная версия календаря</Badge> : <Badge tone="green">Официальная норма</Badge>}</div>
        {C.status === 'missing' ? <p class="warn small">{C.message}. Табель сохраняется, расчёт появится после получения нормы.</p> : <>
          <div class="kv small">
            <span>Официальная норма месяца (производственный календарь): <b>{monthNorm} ч</b></span><span>Часы по табелю (отработано): <b>{R.hours ? h3(R.hours.tabel) : '—'} ч</b> <span class="muted">— оклад (вид 7) = ставка × часы табеля, не норма</span></span><span>Норма квартала: <b>{quarterNorm} ч</b></span><span>Норма года: <b>{C.year_total} ч</b></span>
            <span>Тариф: <b>{fmtRub(tariff)}</b></span><span>Часовая ставка: <b>{R.rate ? R.rate.toLocaleString('ru-RU', { maximumFractionDigits: 6 }) + ' ₽' : '—'}</b> <span class="muted">(тариф × 3 ÷ норма квартала)</span></span>
            <span>Оклад при полной норме месяца: <b>{fmtRub(R.fullSalary)}</b></span>
          </div>
          <AbsenceNormNote officialMonth={monthNorm} officialQuarter={quarterNorm} monthCut={monthCut} quarterCut={quarterCut} tabel={totals.tabel} quarterTabel={quarterTabel} periods={cuts.periods || periodsOfSafe(cuts)} />
          {!SNAP && <AbsenceEditor ym={ym} uid={uid} entries={m.data.entries} onSaved={() => { m.reload(); q1.reload?.(); q2.reload?.(); }} />}
          <details class="small"><summary>Нормы по месяцам и источник</summary>
            <div class="table-scroll"><table class="table"><thead><tr>{C.months.map((x) => <th key={x.m}>{MONTHS[x.m - 1].slice(0, 3)}</th>)}</tr></thead><tbody><tr>{C.months.map((x) => <td key={x.m}>{x.norm}</td>)}</tr></tbody></table></div>
            <div>Кварталы: {C.quarters.join(' / ')} · год {C.year_total}. Источник: <a href={C.page} target="_blank" rel="noopener">{C.source}</a>, версия {C.version}, получено {new Date(C.fetched_at).toLocaleString('ru-RU')}.{C.published_check?.checked ? (C.published_check.ok ? ' Совпадает с опубликованными итогами.' : ' Не совпадает с опубликованными итогами!') : ''}</div>
          </details>
        </>}
      </Card>

      <fieldset class="lockset" disabled={!!SNAP}><Card>
        <div class="row wrap"><h3 class="grow" style="margin:0">Мои данные</h3><a class="btn btn-ghost" href="#/metro/cabinet">Изменить в личном кабинете</a><Btn kind="secondary" onClick={() => setEdit(!edit)}>{edit ? 'Свернуть' : 'Изменить'}</Btn></div>
        <div class="kv small"><span>Стаж: <b>{sen.years != null ? `${sen.years} полн. лет` : 'не указан'}</b></span><span>Выслуга: <b>{sen.pct} %</b> <span class="muted">({sen.basis})</span></span><span>Класс: <b>{cls.cls ? `${cls.cls}-й (${cls.pct} %)` : 'не указан'}</b></span><span>Профсоюз: <b>{P.union_member === true ? 'да' : P.union_member === false ? 'нет' : 'не указан (взнос не удерживается)'}</b></span><span>Старший машинист: <b>{(P.senior_history || []).filter((x) => x.from).length ? (P.senior_history || []).filter((x) => x.from).map((x) => `с ${fmtD(x.from)}${x.to ? ' по ' + fmtD(x.to) : ''}`).join('; ') : 'нет'}</b></span></div>
        {edit && <div class="pay-prof">
          <Field label="Тариф (оклад), ₽" hint="По ТЗ — 60 501"><NumIn value={P.tariff ?? ''} label="Тариф" onInput={(v) => setProf({ ...P, tariff: num(v) })} /></Field>
          <Field label="Дата начала непрерывного стажа"><input type="date" value={P.seniority_start || ''} onInput={(e) => setProf({ ...P, seniority_start: e.target.value || null })} /></Field>
          <label class="row" style="gap:8px"><input type="checkbox" checked={!!P.young_specialist} onChange={(e) => setProf({ ...P, young_specialist: e.target.checked })} /> Молодой специалист (отмечается вручную по кадровому решению)</label>
          <Field label="Класс квалификации"><select value={P.cls || ''} onChange={(e) => setProf({ ...P, cls: Number(e.target.value) || null })}><option value="">Нет</option><option value="3">3-й класс — 5 %</option><option value="2">2-й класс — 10 %</option><option value="1">1-й класс — 15 %</option></select></Field>
          <label class="row" style="gap:8px"><input type="checkbox" checked={P.union_member === true} onChange={(e) => setProf({ ...P, union_member: e.target.checked })} /> Член профсоюза (удержание 1 %)</label>
          <HistoryEdit title="Старший машинист (назначения; 5 % от вида 7 — с 01.01.2027)" rows={P.senior_history || []} cols={[['from', 'Дата начала', 'date'], ['to', 'Дата окончания (включительно, необяз.)', 'date'], ['basis', 'Основание (приказ)', 'text']]} onChange={(v) => setProf({ ...P, senior_history: v })} />
          <HistoryEdit title="История тарифа" rows={P.tariff_history || []} cols={[['from', 'С даты', 'date'], ['tariff', 'Тариф, ₽', 'num']]} onChange={(v) => setProf({ ...P, tariff_history: v })} />
          <HistoryEdit title="История класса" rows={P.class_history || []} cols={[['from', 'С даты', 'date'], ['cls', 'Класс (1–3)', 'num']]} onChange={(v) => setProf({ ...P, class_history: v })} />
          <HistoryEdit title="История выслуги (кадровые решения — приоритет над расчётом)" rows={P.seniority_history || []} cols={[['from', 'С даты', 'date'], ['pct', '%', 'num'], ['basis', 'Основание', 'text']]} onChange={(v) => setProf({ ...P, seniority_history: v })} />
          <details class="small"><summary>Шкала выслуги</summary><ul>{[{ label: 'Молодой специалист', pct: 10 }, ...SENIORITY_SCALE.slice().reverse()].map((s) => <li key={s.label}>{s.label} — {s.pct} %</li>)}</ul></details>
          <Btn onClick={() => save('profile')}>Сохранить мои данные</Btn>
        </div>}
      </Card></fieldset>

      {SNAP ? <Card><h3 style="margin-top:0">Часы за месяц (из снимка)</h3><div class="kv small"><span>Табельные: <b>{h3(R.hours?.tabel)}</b></span><span>Ночные: <b>{h3(R.hours?.night)}</b></span><span>Вечерние: <b>{h3(R.hours?.evening)}</b></span><span>Разрывные: <b>{h3(R.hours?.split)}</b></span></div></Card> : <fieldset class="lockset">      <Card>
        <h3 style="margin-top:0">Часы за месяц</h3>
        {(cuts.periods || periodsOfSafe(cuts)).length > 0 && <div class="small">Отсутствия (в оклад не входят): {(cuts.periods || periodsOfSafe(cuts)).map((p) => `${p.title} ${p.from}–${p.to}, вычет ${p.hours} ч`).join('; ')}</div>}
        <div class="table-scroll"><table class="table"><thead><tr><th>Категория</th><th>По сменам</th><th>Ручная правка</th></tr></thead><tbody>
          {[['tabel', 'Табельные часы (Ч)'], ['night', 'Ночные 22:00–06:00'], ['evening', 'Вечерние 16:00–22:00'], ['split', 'Разделённое рабочее время'], ['holiday', 'В праздничные дни']].map(([k, t]) => <tr key={k}>
            <td>{t}</td><td>{h3(k === 'tabel' ? totals.tabel : totals.days_list.reduce((s, d) => s + d[k], 0))}</td>
            <td><NumIn value={S['h_' + k]} label={`Ручная правка: ${t}`} ph="—" onInput={(v) => setS('h_' + k, v)} /></td></tr>)}
        </tbody></table></div>
        <p class="small">Разрывные пары (3хх + 1хх на следующий день): <b>{totals.pairs}</b>{totals.pairs ? ' — каждая идёт целиком как одна смена: часы пары — сумма часов двух смен (может быть больше или меньше 12 ч), доплата 30 % за все часы обеих частей' : ''}. «Ночь без ночи» (за ночной нет утренней 1хх): <b>{totals.nightNoNight}</b>. Ночные, вечерние и разрывные часы считаются по всему интервалу смены — с подменами и отдыхами.</p>
        {qEnd && <p class="small">Сверхурочные за квартал: {otAuto ? <>табель квартала <b>{h3(otAuto.quarter_tabel)}</b> − норма с учётом отсутствий <b>{quarterFinal}</b> = <b>{h3(otAuto.hours)} ч</b> (рассчитано автоматически; часы или суммы из квитка — только для уточнения)</> : 'считаю по табелю квартала…'}</p>}
        {(totals.tabelLegacy > 0 || totals.tabelMissing > 0) && <p class="small warn">{totals.tabelLegacy ? `${totals.tabelLegacy} смен(ы) введены до обновления — «По прежнему расчёту» (оплачиваемые часы). ` : ''}{totals.tabelMissing ? `${totals.tabelMissing} смен(ы) без «Часов в табель» — значение предварительное.` : ''}</p>}
        {totals.preliminary && <p class="small muted">Месяц заполнен не полностью ({totals.filled} из {totals.days}) — итог предварительный.</p>}
      </Card></fieldset>}

      {R.error ? <Card><p class="warn">{R.error}</p></Card> : <Card class="pay-table-card">
        <div class="row wrap"><h3 class="grow" style="margin-top:0">Начисления</h3><Btn kind="secondary" onClick={() => setPhoto(true)}>Загрузить фото листка</Btn><FeedbackButton kind="pay" refId={ym} compact fields={['Формула строки', 'Часы', 'Процент', 'Норма', 'Другое']} context={{ place: `Метрополитен → Расчёт зарплаты → ${ym}`, month: ym }} /></div>
        <div class="table-scroll"><table class="table pay-table">
          <thead><tr><th>Вид</th><th>Начисление</th><th>Часы</th><th>Рассчитано</th><th>По квитку</th><th>Разница</th></tr></thead>
          <tbody>{R.lines.map((l) => { const qv = num(S[QK(l.code)]); const diff = qv != null ? Math.round((qv - l.amount) * 100) / 100 : null; return [
            <tr key={l.code + l.title} onClick={() => setOpen(open === l.code ? null : l.code)} class={open === l.code ? 'open' : ''}>
              <td>{l.code}</td><td><b>{l.title}</b>{l.confirmed && <Badge tone="gray">по квитку</Badge>}{l.auto && <Badge tone="blue">авто</Badge>}{l.extra && (l.code === '113' || l.code === '85.285') && <Badge tone="orange">не рассчитывается автоматически</Badge>}{l.note && <div class="small warn-text">{l.note}</div>}
                {l.code === '11' && <label class="row small" style="gap:6px;margin-top:4px" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!S.bonus_ot} onChange={(e) => setS('bonus_ot', e.target.checked)} /> Начислять премию на сверхурочные</label>}</td>
              <td>{l.hours != null ? h3(l.hours) : '—'}</td><td>{fmtRub(l.amount)}</td>
              <td onClick={(e) => e.stopPropagation()}><NumIn value={S[QK(l.code)]} label={`По квитку: ${l.title}`} onInput={(v) => setS(QK(l.code), v)} /></td>
              <td>{diff == null ? '—' : <span class={diff ? 'warn-text' : ''}>{diff > 0 ? '+' : ''}{fmtRub(diff)}</span>}</td></tr>,
            open === l.code && <tr key={l.code + 'd'} class="detail"><td colSpan={6} class="small">
              {l.formula && <div><b>Формула:</b> {l.formula}</div>}
              {l.code === '11' && <div><b>База премии:</b> {fmtRub(R.bonus.base)} × {R.bonus.pct} % = {fmtRub(l.calc)}{R.bonus.overtime_included ? ' (со сверхурочными)' : ''}{l.cut_pct ? ` · снижение ${l.cut_pct} % (−${fmtRub(l.cut)}) → ${fmtRub(rub(l.calc - l.cut))}` : ''}{l.adjust ? ` · корректировка ${fmtRub(l.adjust)}${l.adjust_note ? ' — ' + l.adjust_note : ''}` : ''}</div>}
              {l.code === '44' && <div><b>База РК:</b> {fmtRub(l.base)} × 15 %</div>}
              {l.pcts && <div><b>Процент:</b> {l.pcts.map((x) => `${x.pct} %${x.from ? ' с ' + x.from : ''}${x.basis ? ' (' + x.basis + ')' : ''}`).join('; ')}</div>}
              {l.calc != null && l.code === '49' && <div><b>По формуле:</b> {fmtRub(l.calc)}</div>}
              {l.code === 'senior' && <div><b>Период:</b> {l.dates.length ? `${fmtD(l.dates[0])} – ${fmtD(l.dates[1])}` : 'в этом месяце дат назначения нет (действует с 01.01.2027)'} · часы {h3(l.hours)} · сумма вида 7 за эти часы {fmtRub(l.base)} × {l.pct} % = <b>{fmtRub(l.amount)}</b></div>}
              {l.code === '90' && <div><b>Вечерние часы — {fmtHM0(Math.round((l.hours || 0) * 60))}</b> · ставка {fmtRub(C_rate)} × {EVENING.pct} % × {EVENING.k} = {fmtRub(l.amount)}{evIv.length ? <div>{evIv.map((x) => <span key={x.date + x.a} class="chip">{fmtD(x.date)} {clock(x.a)}–{x.b % 1440 === 0 ? '22:00' : clock(x.b)} · {fmtHM0(x.b - x.a)} · {fmtRub(C_rate * (x.b - x.a) / 60 * EVENING.pct / 100 * EVENING.k)}</span>)}</div> : <div class="muted">Интервалов 16:00–22:00 в сменах месяца нет</div>}</div>}
              {hoursFor[l.code] && <div><b>По датам:</b> {detailDays(l.code).map((d) => <span key={d.date} class="chip">{d.date.slice(8)}.{d.date.slice(5, 7)} · {h3(d[hoursFor[l.code]])} ч</span>)}</div>}
            </td></tr>]; })}</tbody>
          <tfoot><tr><td colSpan={3}><b>Начислено</b></td><td><b>{fmtRub(R.accrued)}</b></td><td colSpan={2} /></tr></tfoot>
        </table></div>
        <fieldset class="lockset" disabled={!!SNAP}><details class="small" open={!!(S.ot1 || S.seniority || S.bonus_adjust || S.bonus_cut_pct || (S.extra || []).length)}><summary>Необязательные уточнения и прочие начисления</summary>
          <p class="small muted">Оклад, доплаты, выслуга, сверхурочные, премия, РК, НДФЛ и профвзнос считаются сами. Здесь — только отпуск и больничный (формулы среднего нет) или замена суммы, если она в квитке другая.</p>
          <div class="pay-prof">
            <Field label="Сверхурочные, часы" hint={otAuto ? `Автоматически: ${h3(otAuto.hours)} ч` : 'Пусто — считается автоматически в последнем месяце квартала'}><NumIn value={S.ot_hours} label="Сверхурочные часы" ph={otAuto ? h3(otAuto.hours) : 'Авто'} onInput={(v) => setS('ot_hours', v)} /></Field>
            <Field label="Вид 72.74 — оплата сверхурочных, ₽" hint="Пусто — С × ч × 1,12"><NumIn value={S.ot1} label="72.74" onInput={(v) => setS('ot1', v)} /></Field>
            <Field label="Вид 73.76 — доплата за сверхурочные, ₽" hint="Пусто — С × ч × 1,12"><NumIn value={S.ot2} label="73.76" onInput={(v) => setS('ot2', v)} /></Field>
            <Field label="Заменить выслугу вручную, ₽" hint="Необязательно. По умолчанию: % выслуги × (оклад × 1,12 + обе строки сверхурочных)"><NumIn value={S.seniority} label="Замена выслуги" ph="Считается сама" onInput={(v) => setS('seniority', v)} /></Field>
            <Field label="Снижение премии за месяц, %" hint={`0–100, по умолчанию 0. Исходная премия ${fmtRub(R.bonus?.calc)}${R.bonus?.cut_pct ? `, снижение ${R.bonus.cut_pct} % = −${fmtRub(R.bonus.cut)}, после снижения ${fmtRub(rub(R.bonus.calc - R.bonus.cut))}` : ''}`}><NumIn value={S.bonus_cut_pct} label="Снижение премии, %" ph="0" onInput={(v) => { const n = num(v); if (n != null && (n < 0 || n > 100)) { toast('Снижение премии — число от 0 до 100', 'error'); return; } setS('bonus_cut_pct', v); }} /></Field>
            <Field label="Корректировка премии, ₽"><NumIn value={S.bonus_adjust} label="Корректировка премии" onInput={(v) => setS('bonus_adjust', v)} /></Field>
            <Field label="Основание корректировки"><input value={S.bonus_adjust_note || ''} onInput={(e) => setS('bonus_adjust_note', e.target.value)} /></Field>
            <div class="small warn" style="grid-column:1/-1">Больничный (вид 113, дни за счёт работодателя) и донорские дни (вид 85.285) <b>не рассчитываются автоматически</b> — средний заработок сайт не знает. Введите суммы из листка; по умолчанию без районного коэффициента и без профвзноса.</div>
            <div class="row wrap" style="gap:6px;grid-column:1/-1">{MANUAL_KINDS.map((k) => <Btn key={k.code} kind="ghost" onClick={() => setS('extra', [...(S.extra || []), { code: k.code, title: k.title, amount: '', district: false, union: false }])}>+ {k.code} · {k.title}</Btn>)}</div>
            <HistoryEdit title="Прочие начисления — не рассчитываются автоматически (отпуск, больничный, донорские и т. п.)" rows={S.extra || []} cols={[['code', 'Вид', 'text'], ['title', 'Название', 'text'], ['amount', 'Сумма, ₽', 'num'], ['district', 'РК', 'bool'], ['union', 'В базу профвзноса', 'bool']]} onChange={(v) => setS('extra', v)} />
          </div>
        </details></fieldset>
      </Card>}

      {!R.error && <Card class="slip-totals"><b>Итоги по листку</b>
        <div class="row wrap small" style="gap:10px;align-items:flex-end;margin-top:6px">
          <Field label={`Начислено по листку (по расчёту ${fmtRub(R.accrued)})`}><NumIn value={S.q_accrued} label="Начислено по листку" onInput={(v) => setS('q_accrued', v)} /></Field>
          <Field label={`Выплачено по листку (по расчёту ${fmtRub(rub(R.accrued - (R.withholding?.total || 0)))})`}><NumIn value={S.q_paid} label="Выплачено по листку" onInput={(v) => setS('q_paid', v)} /></Field>
        </div>
        {num(S.q_accrued) != null && <div class="small">Начислено: {Math.abs(num(S.q_accrued) - R.accrued) < 0.01 ? 'Совпало' : `Есть расхождение ${fmtRub(rub(num(S.q_accrued) - R.accrued))}`}</div>}
        {num(S.q_paid) != null && <div class="small">Выплачено: {Math.abs(num(S.q_paid) - (R.accrued - (R.withholding?.total || 0))) < 0.01 ? 'Совпало' : `Есть расхождение ${fmtRub(rub(num(S.q_paid) - (R.accrued - (R.withholding?.total || 0))))} (аванс и выплаты вносятся ниже)`}</div>}
      </Card>}
      {SD.diffs.length > 0 && <Card class="slip-diff"><b>Расхождение с расчётным листком</b>
        <table class="table small"><thead><tr><th>Строка</th><th>По расчёту</th><th>По листку</th><th>Разница</th><th>Статус</th></tr></thead><tbody>{SD.diffs.map((x) => { const ln = R.lines.find((l) => l.code === x.code); const st = x.code === 'ndfl' ? 'diff' : slipStatus(ln, x.slip); return <tr key={x.code}><td>{x.code} · {x.title}{ln?.formula ? <div class="muted">{ln.formula}</div> : null}</td><td>{fmtRub(x.site)}</td><td>{fmtRub(x.slip)}</td><td class="warn-text">{x.diff > 0 ? '+' : ''}{fmtRub(x.diff)}</td><td>{SLIP_STATUS[st] || SLIP_STATUS.unclear}</td></tr>; })}</tbody></table>
        <div class="small muted">Совпавшие строки: {SD.matched} · Снижение премии: {R.bonus?.cut_pct ? `${R.bonus.cut_pct} %` : 'нет'}{S.bonus_adjust ? ` · корректировка ${fmtRub(num(S.bonus_adjust))}${S.bonus_adjust_note ? ' — ' + S.bonus_adjust_note : ''}` : ''}</div>
        {SD.hints.length > 0 && <ul class="small">{SD.hints.map((h) => <li key={h}>{h}</li>)}</ul>}
        {hint && <div class="small ai-hint"><b>Подсказка ИИ:</b> {hint}<div class="muted">Предположение, а не вывод — проверьте по листку.</div></div>}</Card>}
      {!R.error && !SNAP && <ExtraShift input={input} focus={extraFocus} night={m.data?.night} evening={EVENING} entries={m.data.entries} opts={PAY_OPTS(holidaySet(m.data.calendar, [year - 1, year, year + 1]))} uid={uid} />}
      {!R.error && <fieldset class="lockset" disabled={!!SNAP}><Card>
        <h3 style="margin-top:0">Удержания и к выплате</h3>
        <div class="table-scroll"><table class="table"><tbody>
          <tr><td>НДФЛ 13 % <span class="small muted">(15 % с дохода за год свыше 2,4 млн ₽ — при расчёте нарастающим итогом)</span>{R.withholding.ndfl_high ? <Badge tone="orange">доход за год выше 2,4 млн — часть по 15 %</Badge> : null}{R.withholding.ndfl_actual ? ' (фактически удержанный)' : ' (расчётно, до рубля)'}</td><td>{fmtRub(R.withholding.ndfl)}</td><td><NumIn value={S.ndfl} label="НДФЛ по квитку" ph="Фактический НДФЛ" onInput={(v) => setS('ndfl', v)} /></td></tr>
          <tr class="small"><td colSpan={3}><details open={S.ytd_income_prev != null && S.ytd_income_prev !== ''}><summary>НДФЛ нарастающим итогом с начала года{R.withholding.ndfl_method === 'ytd' ? ` · налог с дохода за год ${fmtRub(R.withholding.income_ytd)}` : ' · для расчёта введите данные прошлых месяцев (в январе — не нужно)'}</summary>
            <div class="row wrap" style="gap:8px;align-items:flex-end"><Field label="Доход с начала года до этого месяца, ₽" hint="По расчётному листку: «налогооблагаемый доход нарастающим»"><NumIn value={S.ytd_income_prev} label="Доход прошлых месяцев" onInput={(v) => setS('ytd_income_prev', v)} /></Field>
            <Field label="НДФЛ, удержанный за прошлые месяцы, ₽" hint="Пусто — налог, округлённый с этого дохода"><NumIn value={S.ytd_ndfl_prev} label="НДФЛ прошлых месяцев" onInput={(v) => setS('ytd_ndfl_prev', v)} /></Field></div></details></td></tr>
          <tr><td>Профсоюзный взнос 1 % <span class="small muted">(база {fmtRub(R.withholding.union_base)})</span></td><td>{fmtRub(R.withholding.union)}</td><td /></tr>
          <tr><td>Аванс выплачен</td><td>{fmtRub(R.paid.advance)}</td><td><NumIn value={S.advance} label="Аванс" onInput={(v) => setS('advance', v)} /></td></tr>
          <tr><td>Межрасчётные выплаты</td><td>{fmtRub(R.paid.interim)}</td><td /></tr>
          <tr><td><b>Остаток к выплате</b></td><td><b>{fmtRub(R.remainder)}</b></td><td /></tr>
        </tbody></table></div>
        <HistoryEdit title="Межрасчётные выплаты" rows={S.interim || []} cols={[['title', 'Название', 'text'], ['amount', 'Сумма, ₽', 'num']]} onChange={(v) => setS('interim', v)} />
        {A && !A.error && <details class="small"><summary>Ожидаемый аванс за 1–15 число: {fmtRub(A.expected)}</summary>
          <div>Часы 1–15: {h3(A.hours)} · начислено {fmtRub(A.accrued)} (с РК {fmtRub(A.district)}) · НДФЛ {fmtRub(A.ndfl)} · профвзнос {fmtRub(A.union)}. Премия и выслуга в аванс не входят.</div></details>}
      </Card></fieldset>}
      {photo && <LazySlipPhoto ym={ym} uid={uid} onApply={applyPhoto} onClose={() => setPhoto(false)} />}
      <div class="row wrap" style="gap:8px;margin:10px 0"><Btn disabled={!slip} onClick={() => save('slip')}>Сохранить месяц</Btn><span class="small muted">Ручные правки часов, суммы квитка и галочка премии хранятся по месяцу.</span></div>
      <p class="small muted"><a href={`#/metro/pay-legacy?m=${ym}`}>Прежний конструктор формул</a></p>
    </div>
  );
}

// ТЗ 06.12, стр. 8: «На сколько изменится зарплата, если выйти в выходной» — месяц считается дважды, табель не меняется
function ExtraShift({ input, focus, night, evening, entries, opts, uid }) {
  const [d, setD] = useState({ date: '', start: '', end: '', hours: '' });
  const [code, setCode] = useState(''), [varId, setVarId] = useState('');
  const tp = useAsync(() => api('/api/metro/work/shifts/templates' + (uid ? '?user_id=' + uid : '')).catch(() => ({ items: [] })), [uid]);
  const items = (tp.data?.items || []).filter((t) => t.status !== 'draft');
  const codes = [...new Set(items.map((t) => String(t.code)))].sort();
  const vars = code && d.date ? variantsFor(items, code.trim(), d.date, opts.holidays) : [];
  const tpl = vars.find((t) => String(t.id) === varId) || vars[0] || null;
  const T = tpl ? templateExtra(input.month, entries, tpl, d.date, opts) : null;
  const ref = useRef(null);
  useEffect(() => { if (focus && ref.current) ref.current.scrollIntoView({ block: 'start' }); }, [focus]);
  const h = !T && d.date ? extraShiftHours(d, { night: night || undefined, evening }) : null;
  const inMonth = T ? T.inMonth : d.date && d.date.slice(0, 7) === input.month;
  const res = T ? (T.inMonth ? extraScenario(computeMonth, input, T.day) : null) : h && !h.error && inMonth ? extraScenario(computeMonth, input, { date: d.date, tabel: h.tabel, night: h.night, evening: h.evening }) : null;
  const row = (t, k, f = fmtRub) => <tr key={k}><td>{t}</td><td>{f(res.now[k])}</td><td>{f(res.with[k])}</td><td><b>{res.diff[k] > 0 ? '+' : ''}{f(res.diff[k])}</b></td></tr>;
  return (<Card><div ref={ref} id="extra" />
    <h3 style="margin-top:0">Дополнительная смена (прогноз)</h3>
    <p class="small muted">Выберите свой выходной и время смены — месяц пересчитается дважды: по текущему графику и со сменой. В табель ничего не записывается.</p>
    <div class="row wrap" style="gap:8px;align-items:flex-end">
      <Field label="Дата выходного"><input type="date" value={d.date} onInput={(e) => setD({ ...d, date: e.target.value })} /></Field>
      <Field label="Смена из каталога (код)"><input list="extra-codes" placeholder="например 141" value={code} onInput={(e) => { setCode(e.target.value); setVarId(''); }} /><datalist id="extra-codes">{codes.map((c) => <option key={c} value={c} />)}</datalist></Field>
      {vars.length > 1 && <Field label="Вариант раскладки"><select value={String(tpl?.id || '')} onChange={(e) => setVarId(e.target.value)}>{vars.map((t) => <option key={t.id} value={String(t.id)}>{t.title || t.code} · {(t.days || []).map((x) => DAY_LABEL[x] || x).join(', ')}</option>)}</select></Field>}
      <Field label="Начало"><input placeholder="ЧЧ:ММ" value={d.start} onInput={(e) => setD({ ...d, start: e.target.value })} /></Field>
      <Field label="Конец"><input placeholder="ЧЧ:ММ" value={d.end} onInput={(e) => setD({ ...d, end: e.target.value })} /></Field>
      <Field label="или часы"><input inputMode="decimal" value={d.hours} onInput={(e) => setD({ ...d, hours: e.target.value })} /></Field>
    </div>
    {code && d.date && !tpl && !tp.loading && <p class="warn small">Для кода «{code}» нет подходящей раскладки на эту дату — проверьте код и дату или введите время вручную.</p>}
    {T && <div class="small" style="margin:6px 0"><p style="margin:0">Табельные {h3(T.paidHours)} ч{T.splitHours > 0 ? ` · разрыв внутри смены ${h3(T.splitHours)} ч` : ''} · ночные {h3(T.shift.night / 60)} · вечерние {h3(T.shift.evening / 60)}{T.shift.holiday ? ` · праздничные ${h3(T.shift.holiday / 60)}` : ''} (подмены и отдыхи — по раскладке каталога).</p>
      {T.crossesMonth && <p class="warn" style="margin:4px 0">Смена переходит через границу месяцев{T.crossesQuarter ? ' и кварталов' : ''}, часы разнесены по частям: {T.months.map((x) => `${x.month} — ${h3(x.work)} ч (ночных ${h3(x.night)}, вечерних ${h3(x.evening)})`).join('; ')}. Табель смены относится к месяцу даты начала.{T.crossesQuarter ? ' Квартальная норма и сверхурочные считаются отдельно по каждому кварталу.' : ''}</p>}
      {!T.inMonth && <p class="warn" style="margin:4px 0">Эта смена не затрагивает {input.month} — переключите месяц вверху страницы.</p>}</div>}
    {!T && d.date && !inMonth && <p class="warn small">Дата вне выбранного месяца — переключите месяц вверху страницы.</p>}
    {h?.error && <p class="warn small">{h.error}</p>}
    {h && !h.error && <p class="small">Табельные часы {h3(h.tabel)} · вечерние {h3(h.evening)} · ночные {h3(h.night)}{h.crossesMidnight ? ' · смена переходит через полночь' : ''}</p>}
    {res?.conflict && <p class="warn small">{res.conflict}</p>}
    {res?.error && <p class="warn small">{res.error}</p>}
    {res && res.now && <><div class="table-scroll"><table class="table small"><thead><tr><th /><th>Сейчас</th><th>Со сменой</th><th>Разница</th></tr></thead><tbody>
      {row('Часы', 'hours', (x) => h3(x) + ' ч')}{row('Начислено', 'accrued')}{row('Удержания', 'withheld')}{row('На руки', 'net')}</tbody></table></div>
      {res.lines.length > 0 && <details class="small"><summary>Вклад строк</summary><ul>{res.lines.map((l) => <li key={l.code}>{l.code} · {l.title}: {l.diff > 0 ? '+' : ''}{fmtRub(l.diff)}</li>)}</ul></details>}
      <p class="small muted">Личный выходной сам по себе отдельной надбавки не даёт (0 ₽); праздник, ручные настройки и подтверждённые сверхурочные — по действующим правилам.</p></>}
  </Card>);
}

// Закрытие месяца: снимок расчёта, история версий, повторное открытие (сам сотрудник или главный администратор)
let photoMod = null;
function LazySlipPhoto(props) {
  const [M, setM] = useState(() => photoMod);
  useEffect(() => { if (!photoMod) import('./SlipPhoto.jsx').then((m) => { photoMod = m.default; setM(() => m.default); }); }, []);
  return M ? <M {...props} /> : null;
}
function SnapBanner({ snap, closed, canClose, onClose, onReopen, fmtD }) {
  const cur = snap?.current, hist = snap?.history || [];
  if (!closed && !canClose && !hist.length) return null;
  const when = (x) => (x ? fmtD(x.slice(0, 10)) : '');
  return (<Card class={closed ? 'snap-closed' : ''}>
    {closed ? <>
      <div class="row wrap"><b class="grow">Месяц закрыт {when(cur?.closed_at)} · версия {cur?.version}</b><Btn kind="secondary" onClick={onReopen}>Открыть заново</Btn></div>
      <p class="small muted" style="margin:6px 0 0">Показан снимок расчёта по правилам на день закрытия (формулы: {cur?.formula_version || '—'}). Он не пересчитывается при изменении тарифа, процентов и формул. Править можно только значения «по листку» для сверки.</p>
    </> : <>
      <div class="row wrap"><b class="grow">{cur?.status === 'reopened' ? `Месяц открыт заново ${when(cur.reopened_at)}` : 'Месяц ещё не закрыт'}</b>{canClose && <Btn onClick={onClose}>Закрыть месяц</Btn>}</div>
      <p class="small muted" style="margin:6px 0 0">Открытый месяц считается по актуальным данным и формулам. Когда листок получен и всё сошлось — закройте месяц, и расчёт сохранится как снимок.</p>
    </>}
    {hist.length > 0 && <details class="small"><summary>История версий ({hist.length})</summary><ul>{hist.map((h) => <li key={h.version}>Версия {h.version}: закрыт {when(h.closed_at)}, начислено {fmtRub(h.accrued)}, к выплате {fmtRub(h.remainder)}{h.status === 'reopened' ? ` · открыт заново ${when(h.reopened_at)}${h.reopen_note ? ' — ' + h.reopen_note : ''}` : ' · действует'}</li>)}</ul></details>}
  </Card>);
}

function HistoryEdit({ title, rows, cols, onChange }) {
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div class="hist-edit small"><b>{title}</b>
      {rows.map((r, i) => <div class="row wrap" key={i} style="gap:6px;margin:4px 0">
        {cols.map(([k, t, type]) => type === 'bool' ? <label key={k} class="row" style="gap:4px"><input type="checkbox" checked={r[k] !== false && (k !== 'district' || !!r[k])} onChange={(e) => set(i, k, e.target.checked)} />{t}</label>
          : <input key={k} type={type === 'date' ? 'date' : 'text'} inputMode={type === 'num' ? 'decimal' : undefined} placeholder={t} aria-label={t} value={r[k] ?? ''} onInput={(e) => set(i, k, type === 'num' ? num(e.target.value) : e.target.value)} style="min-width:110px;flex:1" />)}
        <button class="icon-btn" aria-label="Удалить строку" onClick={() => onChange(rows.filter((_, j) => j !== i))}>✕</button>
      </div>)}
      <Btn kind="ghost" onClick={() => onChange([...rows, {}])}>Добавить строку</Btn>
    </div>
  );
}
