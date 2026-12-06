// ТЗ 06.12.2026, стр. 6–7: «Метрополитен → Личный кабинет машиниста». Сверху — личные показатели (год / «За всё время»),
// баланс часов за квартал, ниже «Мои данные» (класс, стаж). Доступ к чужим данным — только главному администратору (проверка на сервере).
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Field, Loading, ErrorBox, Badge, toast, useAsync } from '../ui.jsx';
import { monthTotals, typeOf } from '../lib/shifts-core.js';
import { holidaySet } from '../lib/workcal.js';
import { EVENING_RULE } from '../lib/pay-core.js';
import { computeMonth, fmtRub, rub, classOn, PAY_DEFAULTS } from '../lib/payroll.js';
import { FeedbackButton } from '../lib/feedback.jsx';
import { quarterBalance, serviceAt, fmtYM } from '../lib/pay-extra.js';
import { absenceCuts, applyCut, periodsOf, quarterKey } from '../lib/absence-norm.js';
import { AbsenceNormNote, AbsenceEditor } from '../lib/absence.jsx';
import { CabinetTraining } from '../lib/training.jsx';

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const h1 = (x) => (x == null ? '—' : (Math.round(x * 10) / 10).toLocaleString('ru-RU'));
const todayEkb = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
const OPTS = (hol) => ({ night: { start: '22:00', end: '06:00' }, evening: EVENING_RULE, holidays: hol, fullSpan: true, splitAuto: true });
const tariffOn = (P, ym) => { const h = (P.tariff_history || []).filter((x) => x.from && x.from <= ym + '-31').sort((a, b) => (a.from < b.from ? 1 : -1))[0]; return Number(h?.tariff) || Number(P.tariff) || PAY_DEFAULTS.tariff; };
const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));

export function CabinetPage() {
  const { user } = useApp();
  const today = todayEkb();
  const [year, setYear] = useState(today.slice(0, 4)), [uid, setUid] = useState(null), [pick, setPick] = useState(null), [prof, setProf] = useState(null), [busy, setBusy] = useState(false);
  const q = uid ? `&user_id=${uid}` : '';
  const d = useAsync(() => api(`/api/metro/work/cabinet?year=${year}${q}`), [year, uid]);
  const calY = year === 'all' ? today.slice(0, 4) : year;
  const cal = useAsync(() => api(`/api/metro/work/calendar/${calY}`).catch(() => null), [calY]);
  const users = useAsync(() => (user?.is_owner ? api('/api/metro/admin/work/pay/users').catch(() => ({ items: [] })) : Promise.resolve({ items: [] })), [user?.id]);
  useEffect(() => { setProf(null); setPick(null); }, [uid]);
  const stats = useMemo(() => {
    if (!d.data) return null;
    const E = d.data.entries, years = [...new Set(E.map((e) => +e.date.slice(0, 4)))];
    const hol = holidaySet(d.data.calendar, years.length ? [Math.min(...years) - 1, ...years, Math.max(...years) + 1] : [+calY]);
    const months = [...new Set(E.map((e) => e.date.slice(0, 7)))].filter((m) => year === 'all' || m.startsWith(year)).sort();
    const per = months.map((ym) => {
      const past = E.filter((e) => e.date < today), fut = E.filter((e) => e.date >= today);
      const t = monthTotals(ym, past, OPTS(hol)), p = monthTotals(ym, fut, OPTS(hol));
      const nightShifts = E.filter((e) => e.kind === 'shift' && e.date.slice(0, 7) === ym && e.date < today && typeOf(e.data?.code).key === 'night').length;
      return { ym, shifts: t.shifts, tabel: t.tabel, night: t.night / 60, evening: t.evening / 60, nightShifts, plan: p.tabel, days: t.days_list, parts: t.tabelParts };
    });
    const sum = (k) => per.reduce((s, x) => s + (x[k] || 0), 0);
    return { per, shifts: sum('shifts'), tabel: sum('tabel'), night: sum('night'), evening: sum('evening'), nightShifts: sum('nightShifts') };
  }, [d.data, year]);
  if (d.error) return <div class="container"><Header title="Личный кабинет машиниста" back="/metro" /><ErrorBox error={d.error} /></div>;
  if (!d.data || !stats) return <Loading />;
  const P = prof ?? d.data.profile ?? {};
  const C = cal.data;
  const end = year === 'all' || year === today.slice(0, 4) ? today : `${year}-12-31`;
  const sv = serviceAt(P, end), cls = classOn(P, end);
  // деньги: оценка по формулам сайта (без квартальных сверхурочных) + подтверждённые выплаты (аванс, межрасчётные — по одному разу)
  const slips = Object.fromEntries(d.data.slips.map((s) => [s.month, s.lines]));
  const money = stats.per.map((m) => {
    const S = slips[m.ym] || {}, mi = +m.ym.slice(5) - 1;
    const sameYear = C && C.months && m.ym.startsWith(String(C.year || calY));
    let accrued = null;
    const cl = (d.data.closed || []).find((x) => x.month === m.ym); // закрытый месяц — из снимка, не пересчитывается
    if (cl && cl.accrued != null) accrued = cl.accrued;
    else if (sameYear && m.tabel > 0) { const r = computeMonth({ month: m.ym, tariff: tariffOn(P, m.ym), quarterNorm: C.quarters?.[Math.floor(mi / 3)], monthNorm: C.months[mi]?.norm, days: m.days, parts: m.parts, profile: P, confirmed: { bonus_cut_pct: num(S.bonus_cut_pct), bonus_adjust: num(S.bonus_adjust), extra: (S.extra || []).map((x) => ({ ...x, amount: num(x.amount) })) } }); accrued = r.error ? null : r.accrued; }
    const got = (num(S.advance) || 0) + (Array.isArray(S.interim) ? S.interim.reduce((s, x) => s + (Number(x.amount) || 0), 0) : 0) + (num(S.salary_paid) || 0);
    return { ym: m.ym, accrued, got: got || null };
  });
  const accrued = rub(money.reduce((s, x) => s + (x.accrued || 0), 0)), got = rub(money.reduce((s, x) => s + (x.got || 0), 0));
  const moneyCover = `${money.filter((x) => x.accrued != null).length} из ${money.length} мес. рассчитано; выплаты введены за ${money.filter((x) => x.got).length} мес.`;
  // квартал: текущий (или последний в выбранном году)
  const qym = year === 'all' || year === today.slice(0, 4) ? today.slice(0, 7) : `${year}-12`;
  const qi = Math.floor((+qym.slice(5) - 1) / 3), qMonths = [0, 1, 2].map((k) => `${qym.slice(0, 4)}-${String(qi * 3 + k + 1).padStart(2, '0')}`);
  const qNorm = C && C.quarters && String(C.year || calY) === qym.slice(0, 4) ? C.quarters?.[qi] : null;
  const cuts = absenceCuts(d.data.entries || [], C || {});
  const qCut = cuts.byQuarter[quarterKey(qym)]?.hours || 0;
  const qNormFinal = qNorm != null ? applyCut(qNorm, qCut).final : null;
  const QB = quarterBalance(qNormFinal, qMonths.map((ym) => { const m = stats.per.find((x) => x.ym === ym) || {}; const mi = +ym.slice(5) - 1; const last = new Date(Date.UTC(+ym.slice(0, 4), mi + 1, 0)).toISOString().slice(0, 10); const off = qNorm ? C.months[mi]?.norm ?? null : null; const cut = cuts.byMonth[ym]?.hours || 0; return { ym, norm: off != null ? applyCut(off, cut).final : null, fact: m.tabel || 0, plan: m.plan || 0, complete: last < today, official: off, cut }; }));
  const maxH = Math.max(1, ...stats.per.map((x) => x.tabel + x.plan));
  const range = d.data.range;
  const save = async () => { setBusy(true); try { await api(`/api/metro/work/pay/profile${uid ? '?user_id=' + uid : ''}`, { method: 'PUT', body: P }); toast('Сохранено'); d.reload?.(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const yrs = []; for (let y = +today.slice(0, 4); y >= Math.max(2024, +(range?.first || today).slice(0, 4)); y--) yrs.push(String(y));
  return (
    <div class="container wide cabinet">
      <Header title="Личный кабинет машиниста" back="/metro" right={<FeedbackButton kind="pay" refId="cabinet" compact fields={['Смены и часы', 'Стаж', 'Квартальный баланс', 'Деньги', 'Другое']} context={{ place: 'Метрополитен → Личный кабинет машиниста', year }} />} />
      {user?.is_owner && (users.data?.items || []).length > 0 && <div class="warn small row wrap" style="gap:8px">Режим просмотра главного администратора: <select value={uid || ''} onChange={(e) => setUid(Number(e.target.value) || null)}><option value="">мои данные</option>{users.data.items.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></div>}
      <div class="row wrap" style="gap:8px;align-items:center;margin-bottom:8px">
        <select aria-label="Год" value={year} onChange={(e) => setYear(e.target.value)}>{yrs.map((y) => <option key={y} value={y}>{y}</option>)}<option value="all">За всё время</option></select>
        <span class="small muted">{range?.n ? `Записи в системе: ${range.first.split('-').reverse().join('.')} — ${range.last.split('-').reverse().join('.')}` : 'Записей смен пока нет'}</span>
      </div>
      <Card>
        <div class="kpis">
          <div><b>{stats.shifts}</b><span>смен отработано</span></div><div><b>{h1(stats.tabel)}</b><span>часов по табелю</span></div>
          <div><b>{stats.nightShifts}</b><span>ночных смен</span></div><div><b>{h1(stats.night)}</b><span>ночных часов</span></div><div><b>{h1(stats.evening)}</b><span>вечерних часов</span></div>
          <div><b>{fmtYM(sv.general)}</b><span>общий стаж на {end.split('-').reverse().join('.')}</span></div>
        </div>
        <div class="kpis">
          <div><b>{year === 'all' ? '—' : fmtRub(accrued)}</b><span>Начислено (оценка по формулам сайта{year === 'all' ? ' — выберите год' : ''})</span></div>
          <div><b>{fmtRub(got)}</b><span>Фактически получено (введённые выплаты)</span></div>
        </div>
        <p class="small muted">Охват: {moneyCover} Пустой месяц — нет записей; 0 — подтверждённый ноль.</p>
        {stats.per.length > 0 ? <div class="cab-bars" role="list" aria-label="Часы по месяцам">{stats.per.map((m) => <button key={m.ym} role="listitem" class={`cab-bar ${pick === m.ym ? 'on' : ''}`} onClick={() => setPick(pick === m.ym ? null : m.ym)} aria-label={`${m.ym}: ${h1(m.tabel)} ч`}>
          <i style={`height:${Math.round((m.tabel / maxH) * 100)}%`} /><i class="plan" style={`height:${Math.round((m.plan / maxH) * 100)}%`} /><span>{MONTHS[+m.ym.slice(5) - 1]}{year === 'all' ? ' ' + m.ym.slice(2, 4) : ''}</span></button>)}</div> : <p class="empty">За выбранный период записей нет</p>}
        {pick && (() => { const m = stats.per.find((x) => x.ym === pick), $ = money.find((x) => x.ym === pick); return <div class="small card" style="margin-top:8px"><b>{pick}</b>: смен {m.shifts}, часов {h1(m.tabel)} (ночных {h1(m.night)}, вечерних {h1(m.evening)}){m.plan ? `, запланировано ещё ${h1(m.plan)} ч` : ''} · начислено {$.accrued != null ? fmtRub($.accrued) : 'нет расчёта'} · получено {$.got ? fmtRub($.got) : 'не введено'} · <a href={`#/metro/shifts?m=${pick}`}>смены</a> · <a href={`#/metro/pay?m=${pick}`}>расчёт</a></div>; })()}
      </Card>
      <Card>
        <h3 style="margin-top:0">Баланс часов за квартал · {qi + 1}-й кв. {qym.slice(0, 4)}</h3>
        {QB.status !== 'ok' ? <p><Badge tone="orange">Норма уточняется</Badge> Отработано {h1(QB.fact)} ч, запланировано {h1(QB.plan)} ч.</p> : <>
          <AbsenceNormNote officialMonth={null} officialQuarter={qNorm} monthCut={0} quarterCut={qCut} tabel={null} quarterTabel={QB.fact} periods={periodsOf(cuts.items.filter((x) => quarterKey(x.month) === quarterKey(qym)))} />
          <div class="kpis"><div><b>{QB.norm}</b><span>норма квартала (с учётом отсутствий), ч</span></div><div><b>{h1(QB.fact)}</b><span>отработано на сегодня</span></div><div><b>{h1(QB.remaining)}</b><span>остаток до нормы</span></div>{QB.over > 0 && <div><b>{h1(QB.over)}</b><span>превышение</span></div>}<div><b>{h1(QB.plan)}</b><span>по будущему графику</span></div><div><b>{h1(QB.forecast)}</b><span>прогноз итога{QB.forecastOver ? ` (+${h1(QB.forecastOver)})` : ''}</span></div></div>
          {QB.planDelta < 0 && <p class="small">Исходная норма оставшихся месяцев {h1(QB.restNorm)} ч — для выхода на {QB.norm} ч можно запланировать на {h1(-QB.planDelta)} ч меньше.</p>}
          <div class="table-scroll"><table class="table small"><thead><tr><th>Месяц</th><th>Норма</th><th>Факт</th><th>План</th><th>Отклонение</th></tr></thead><tbody>{QB.months.map((m) => <tr key={m.ym}><td>{MONTHS[+m.ym.slice(5) - 1]}{!m.complete ? ' (неполный)' : ''}</td><td>{m.norm ?? '—'}</td><td>{h1(m.fact)}</td><td>{h1(m.plan)}</td><td>{m.dev == null ? '—' : (m.dev > 0 ? '+' : '') + h1(m.dev)}</td></tr>)}</tbody></table></div></>}
        <p class="small muted">Факт — тот же табель, что в зарплате (отпуск, больничный, личный выходной и домашний разрыв часов не дают). Смена учитывается один раз: прошедшие — факт, будущие — план. Оклад за дни отсутствия не начисляется; оплату по среднему по-прежнему вводят вручную.</p>
        <h4 style="margin:12px 0 0">Отметить отсутствие</h4>
        <AbsenceEditor ym={qym} uid={uid} entries={d.data.entries} onSaved={() => d.reload?.()} />
      </Card>
      <CabinetTraining uid={uid} />
      <Card>
        <h3 style="margin-top:0">Мои данные</h3>
        <div class="kv small"><span>Стаж непрерывный: <b>{fmtYM(sv.continuous)}</b></span><span>Стаж общий: <b>{fmtYM(sv.general)}</b>{sv.generalFromInitial ? '' : <span class="muted"> (= непрерывный, начальное значение не задано)</span>}</span><span>Вычислено на: <b>{end.split('-').reverse().join('.')}</b></span><span>Класс: <b>{cls.cls ? `${cls.cls}-й (${cls.pct} %)` : 'не указан'}{P.cls_date ? ` с ${P.cls_date.split('-').reverse().join('.')}` : ''}</b></span></div>
        <div class="pay-prof">
          <Field label="Класс квалификации"><select value={P.cls || ''} onChange={(e) => setProf({ ...P, cls: Number(e.target.value) || null })}><option value="">Нет</option><option value="3">3-й класс — 5 %</option><option value="2">2-й класс — 10 %</option><option value="1">1-й класс — 15 %</option></select></Field>
          <Field label="Дата присвоения класса"><input type="date" value={P.cls_date || ''} onInput={(e) => setProf({ ...P, cls_date: e.target.value || null })} /></Field>
          <Field label="Дата начала непрерывного стажа"><input type="date" value={P.seniority_start || ''} onInput={(e) => setProf({ ...P, seniority_start: e.target.value || null })} /></Field>
          <Field label="Начальное значение общего стажа" hint="Стаж до начала ведения календаря — по подтверждённым данным"><div class="row" style="gap:6px"><input inputMode="numeric" style="width:70px" placeholder="лет" value={P.service_initial_years ?? ''} onInput={(e) => setProf({ ...P, service_initial_years: num(e.target.value) })} /><input inputMode="numeric" style="width:70px" placeholder="мес." value={P.service_initial_months ?? ''} onInput={(e) => setProf({ ...P, service_initial_months: num(e.target.value) })} /></div></Field>
          <Field label="Дата отсчёта начального значения"><input type="date" value={P.service_initial_date || ''} onInput={(e) => setProf({ ...P, service_initial_date: e.target.value || null })} /></Field>
          <label class="row" style="gap:8px"><input type="checkbox" checked={!!P.young_specialist} onChange={(e) => setProf({ ...P, young_specialist: e.target.checked })} /> Молодой специалист</label>
          <label class="row" style="gap:8px"><input type="checkbox" checked={P.union_member === true} onChange={(e) => setProf({ ...P, union_member: e.target.checked })} /> Член профсоюза (удержание 1 %)</label>
        </div>
        <div class="row wrap" style="gap:8px;margin-top:8px"><Btn disabled={!prof || busy} onClick={save}>Сохранить</Btn><a class="btn btn-secondary" href="#/metro/pay">Расчёт зарплаты</a><a class="btn btn-ghost" href="#/metro/extra">Дополнительная смена</a></div>
        <p class="small muted">История тарифа, класса, выслуги и назначения старшим машинистом — в «Расчёте зарплаты» → «Мои данные» (те же поля, без дублей).</p>
      </Card>
    </div>
  );
}
