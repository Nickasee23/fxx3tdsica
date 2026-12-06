// Метро: «Расчёт смен» (личный календарь), «Расчёт зарплаты» (с формулами и сверкой с листком), «Разъяснения смен»,
// «Что изменилось в инструкциях». Расчёт — общий модуль lib/shifts-core.js и lib/pay-core.js (те же, что в тестах воркера).
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api.js';
import { useApp, can } from '../app.jsx';
import { Header, Card, Btn, Field, Loading, ErrorBox, Empty, Icon, Badge, Modal, toast, navigate, useAsync, fmtDate, SampleBadge } from '../ui.jsx';
import { calcShift, monthTotals, variantsFor, tplMatches, fmtH, fmtHM, fmtHM0, clock, daysInMonth, dow, checkOps, toMin, DAY_LABEL, typeOf, fmtTabel, tabelOfEntry, parseTabel } from '../lib/shifts-core.js';
import { computePay, codeMatch, VARS, EVENING_RULE } from '../lib/pay-core.js';
import { holidaySet, withHolidayModes } from '../lib/workcal.js';
import { FeedbackButton } from '../lib/feedback.jsx';
import { tx } from '../lib/texts.js';
import { cutsFor } from '../lib/absence.jsx';
import { AbsenceNormNote } from '../lib/absence.jsx';
import { baranki, barankiWord, removedByOp, ordinal, barankaNotes } from '../lib/sheets-core.js';
import { layoutNotice, layoutsOf } from '../lib/layouts.js';

export function LayoutNotice({ settings, date }) {
  const n = layoutNotice(settings, date || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yekaterinburg' }).format(new Date()));
  return n ? <div class={`layout-notice ${n.tone}`} role="note"><Icon name="info" size={18} /><span>{n.text}</span></div> : null;
}

const ekbToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yekaterinburg' }).format(new Date());
const shiftMonth = (ym, d) => { const [y, m] = ym.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + d, 1)); return x.toISOString().slice(0, 7); };
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const monthName = (ym) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const CAT = { day: 'Дневная', evening: 'Вечерняя', night: 'Ночная', cross: 'Переходящая', split: 'Разделённая' };
const h2 = (min) => Math.round((min / 60) * 100) / 100;

function UserPick({ uid, setUid, users }) {
  if (!users?.data?.items?.length) return null;
  return <select value={uid || ''} onChange={(e) => setUid(Number(e.target.value) || null)} aria-label="Машинист"><option value="">Мои данные</option>{users.data.items.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>;
}
export function useMonthData(ym, uid) {
  const { settings: appSettings } = useApp();
  const q = uid ? `&user_id=${uid}` : '';
  const m = useAsync(() => api(`/api/metro/work/shifts/month?m=${ym}${q}`), [ym, uid]);
  const tp = useAsync(() => api(`/api/metro/work/shifts/templates${uid ? '?user_id=' + uid : ''}`), [uid]);
  const tr = useAsync(() => api('/api/metro/work/shifts/transitions').catch(() => ({ items: [] })), []);
  const totals = useMemo(() => {
    if (!m.data) return null;
    const y = Number(ym.slice(0, 4));
    const hol = withHolidayModes(holidaySet(m.data.calendar, [y - 1, y, y + 1]), layoutsOf(appSettings).holidays);
    const opts = { night: m.data.night, evening: m.data.evening || EVENING_RULE, holidays: hol, fullSpan: true, splitAuto: true, splitMatch: (d) => { const x = codeMatch(m.data.code_map, d); return x && x.metric === 'paid_all'; } };
    return { ...monthTotals(ym, m.data.entries, opts), hol, opts };
  }, [m.data, ym, appSettings?.layouts]);
  return { m, tp, tr, totals };
}

// ===================== Расчёт смен =====================
export function ShiftsPage() {
  const { settings, query, user } = useApp();
  const [ym, setYm] = useState(query.m || ekbToday().slice(0, 7)), [uid, setUid] = useState(null), [pick, setPick] = useState(null), [rowOpen, setRowOpen] = useState(null);
  const { m, tp, tr, totals } = useMonthData(ym, uid);
  const cal = useAsync(() => api(`/api/metro/work/calendar/${ym.slice(0, 4)}`).catch(() => null), [ym]);
  const users = useAsync(() => (can(user, 'pay.view') ? api('/api/metro/admin/work/pay/users').catch(() => ({ items: [] })) : Promise.resolve({ items: [] })), []);
  if (m.error) return <div class="container"><Header title={tx(settings, 'shifts.title')} back="/metro" /><ErrorBox error={m.error} /></div>;
  if (!m.data || !tp.data || !totals) return <Loading />;
  const entries = Object.fromEntries(m.data.entries.map((e) => [e.date, e]));
  const n = daysInMonth(ym), first = (dow(ym + '-01') + 6) % 7, today = ekbToday();
  const cells = [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  const rows = [
    ['shifts', 'Смен', totals.shifts, null], ['tabel', 'Часы в табель', `${fmtTabel(totals.tabel)}${totals.tabelLegacy || totals.tabelMissing ? ' · есть предварительные' : ''}`, 'tabel'], ['layout', 'Продолжительность по раскладке', fmtHM(totals.layoutMin), 'paid'], ['work', 'Рабочие часы', fmtH(totals.work), 'work'], ['paid', 'Оплачиваемые часы', fmtH(totals.paid), 'paid'],
    ['evening', `Вечерние часы (${(m.data.evening || EVENING_RULE).start}–${(m.data.evening || EVENING_RULE).end})`, fmtHM0(totals.evening), 'evening'], ['night', 'Ночные часы (22:00–06:00)', fmtH(totals.night), 'night'],
    ['pairs', 'Разрывные пары (3хх + 1хх) / «ночь без ночи»', `${totals.pairs} / ${totals.nightNoNight}`, 'pairs'],
    ['split', 'Смен с разрывом', `${totals.split} · разрывы ${fmtH(totals.gapMin)}`, 'gap'], ['splitBase', 'База разрывной доплаты (по таблице кодов)', fmtH(totals.splitBase), 'split'],
    ['holiday', 'Часы в праздничные даты', fmtH(totals.holiday), 'holiday'], ['dayoffWork', 'Работа в собственный выходной', fmtH(totals.dayoffWork), 'dayoff'],
  ];
  return (
    <div class="container shifts-page">
      <Header title={tx(settings, 'shifts.title')} back="/metro" right={<UserPick uid={uid} setUid={setUid} users={users} />} />
      <div class="month-nav"><button class="icon-btn" aria-label="Предыдущий месяц" onClick={() => setYm(shiftMonth(ym, -1))}>‹</button><b>{monthName(ym)}</b><button class="icon-btn" aria-label="Следующий месяц" onClick={() => setYm(shiftMonth(ym, 1))}>›</button><div class="grow" /><a class="btn btn-secondary" href={`#/metro/pay?m=${ym}`}><Icon name="cash" size={18} /> Зарплата</a></div>
      <LayoutNotice settings={settings} date={ym + '-01' > today ? ym + '-01' : today} />
      <div class="cal" role="grid" aria-label={monthName(ym)}>
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => <div class="cal-h" key={d}>{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={'e' + i} class="cal-e" />;
          const e = entries[d], hol = totals.hol.has(d), we = [0, 6].includes(dow(d));
          return (<button key={d} class={`cal-d ${e ? 'k-' + e.kind : 'k-empty'} ${hol ? 'hol' : ''} ${we ? 'we' : ''} ${d === today ? 'today' : ''}`} onClick={() => setPick(d)} aria-label={`${d}: ${e ? (e.kind === 'dayoff' ? (e.data?.title || 'выходной') : e.data.code) : 'не заполнено'}${hol ? ', праздничный день' : ''}`}>
            <span class="cal-n">{Number(d.slice(8))}</span>
            {e?.kind === 'shift' && (() => { const ty = typeOf(e.data.code); return <span class="cal-code" style={{ background: ty.bg, color: ty.color }} title={ty.label}>{e.data.code}</span>; })()}{e?.kind === 'shift' && <span class="cal-t">{e.data.segments?.[0]?.start}</span>}
            {e?.kind === 'dayoff' && <span class="cal-code off" title={e.data?.title || 'Выходной'}>{ABS_SHORT[e.data?.absence] || (e.data?.absence === 'other' ? String(e.data.title || 'отс').slice(0, 5) : 'вых')}</span>}{hol && <span class="cal-hol" title={totals.hol.names?.get(d) || 'Праздничный день'}>праздник</span>}{e?.data?.changed && <span class="cal-mark" title="Изменено фактически">✎</span>}
          </button>);
        })}
      </div>
      <div class="cal-legend small muted"><span><i class="lg" style="background:#fef3c7;border-color:#d97706" /> утренняя</span><span><i class="lg" style="background:#dcfce7;border-color:#15803d" /> дневная</span><span><i class="lg" style="background:#dbeafe;border-color:#1d4ed8" /> ночная</span><span><i class="lg k-dayoff" /> выходной по графику</span><span><i class="lg k-empty" /> не заполнено</span><span><i class="lg hol" /> праздничный день</span><span>отп — отпуск · учеб — учебный · б/с — без содержания · бол — больничный</span></div>
      <Card>
        <div class="row"><h3 style="margin:0" class="grow">Итог за {monthName(ym)}</h3>{totals.preliminary && <Badge tone="orange">Предварительный</Badge>}</div>
        {totals.preliminary && <p class="small muted">{tx(settings, 'shifts.prelim')}: заполнено {totals.filled} из {totals.days}. Пустая дата отличается от подтверждённого выходного.</p>}
        {cal.data && (() => { const c = cutsFor(m.data.entries, cal.data, ym); return <AbsenceNormNote officialMonth={cal.data.months?.[Number(ym.slice(5))-1]?.norm} officialQuarter={cal.data.quarters?.[Math.ceil(Number(ym.slice(5))/3)-1]} monthCut={c.month.hours} quarterCut={c.quarterHours} tabel={totals.tabel} periods={c.periods} />; })()}
        <div class="tot-list">{rows.map(([k, t, v, f]) => <div key={k}><button class="tot-row" onClick={() => setRowOpen(rowOpen === k ? null : k)} aria-expanded={rowOpen === k}><span class="grow">{t}</span><b>{v}</b></button>
          {rowOpen === k && <div class="tot-detail">{totals.rows.filter((r) => (f === 'pairs' ? !!r.kindLabel : f === 'tabel' ? true : f === 'gap' ? r.r.gaps.length : f === 'split' ? m.data.code_map && codeMatch(m.data.code_map, entries[r.date]?.data) : f && f !== 'paid' && f !== 'work' ? r.month[f] || (f === 'dayoff' && entries[r.date]?.kind === 'dayoff') : true)).map((r) => <button key={r.date} class="tot-date" onClick={() => setPick(r.date)}><span>{fmtDate(r.date + 'T12:00:00+05:00', { day: 'numeric', month: 'short', weekday: 'short' })} · <b>{r.code}</b>{r.kindLabel && <span class={`badge ${r.pair ? 'badge-blue' : 'badge-gray'}`} style="margin-left:6px">{r.kindLabel}</span>}</span><span class="small muted">{r.r.segs.map((s) => `${clock(s.start)}–${clock(s.end)}`).join(', ')} · в табель {r.tabel.milli != null ? fmtTabel(r.tabel.milli / 1000) : r.tabel.legacy ? 'по прежнему расчёту' : 'предварительно'} · в этом месяце {fmtHM(r.month.work)}{r.month.night ? ` · ночь ${fmtHM(r.month.night)}` : ''}</span></button>)}{!totals.rows.length && <span class="muted small">Нет смен</span>}</div>}
        </div>)}</div>
        {totals.issues.length > 0 && <details class="small"><summary>Замечания по сменам ({totals.issues.length})</summary><ul>{totals.issues.map((x) => <li key={x}>{x}</li>)}</ul></details>}
      </Card>
      {pick && <DayModal date={pick} entry={entries[pick]} entries={entries} transitions={tr.data?.items || []} templates={tp.data.items} totals={totals} uid={uid} onClose={() => setPick(null)} onSaved={() => { setPick(null); m.reload(); }} />}
    </div>
  );
}

const ABS_SHORT = { vacation: 'отп', study: 'учеб', unpaid: 'б/с', sick: 'бол' };
const ABS_KINDS = [['dayoff', 'Выходной'], ['vacation', 'Ежегодный отпуск'], ['study', 'Учебный отпуск / сессия'], ['unpaid', 'Отпуск без сохранения зарплаты'], ['sick', 'Больничный'], ['other', 'Другое отсутствие']];
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Отсутствие или выходной на дату или диапазон: число дней, уже назначенные смены, замена только выбранных дат (ТЗ-2, стр. 4) */
function AbsenceBox({ date, entry, entries, uid, onSaved }) {
  const [type, setType] = useState(entry?.kind === 'dayoff' ? entry.data?.absence || 'dayoff' : 'dayoff'), [title, setTitle] = useState(entry?.data?.absence === 'other' ? entry.data.title || '' : ''), [to, setTo] = useState(date), [repl, setRepl] = useState({}), [busy, setBusy] = useState(false), [res, setRes] = useState(null);
  const last = to && to >= date ? to : date;
  const n = Math.round((Date.parse(last) - Date.parse(date)) / 864e5) + 1;
  const dates = n > 0 && n <= 93 ? Array.from({ length: n }, (_, i) => addDays(date, i)) : [];
  const busyD = dates.filter((d) => entries?.[d]?.kind === 'shift');
  const prevE = entries?.[addDays(date, -1)];
  const prevCross = prevE?.kind === 'shift' && (prevE.data?.segments || []).some((s) => toMin(s.end) != null && toMin(s.end) <= toMin(s.start));
  const save = async () => {
    setBusy(true);
    try {
      const r = await api('/api/metro/work/shifts/range' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: { from: date, to: last, type, title, replace: Object.keys(repl).filter((k) => repl[k]) } });
      setRes(r); toast(`Сохранено дней: ${r.saved.length}${r.same.length ? ` · без изменений: ${r.same.length}` : ''}${r.kept.length ? ` · смены оставлены: ${r.kept.length}` : ''}`); onSaved();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (<details class="absence-box" open={entry?.kind === 'dayoff'}><summary>Выходной или отсутствие (один день или период)</summary>
    <div class="row wrap" style="gap:8px;align-items:flex-end">
      <Field label="Вид"><select value={type} onChange={(e) => setType(e.target.value)}>{ABS_KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
      {type === 'other' && <Field label="Название"><input value={title} maxLength={80} onInput={(e) => setTitle(e.target.value)} placeholder="Например, донорский день" /></Field>}
      <Field label="По дату (включительно)"><input type="date" value={to} min={date} onInput={(e) => setTo(e.target.value)} /></Field>
    </div>
    <div class="small">{n > 93 ? <span class="warn-text">Не больше 93 дней за раз</span> : <>Дней: <b>{n}</b>{busyD.length ? ` · уже назначены смены: ${busyD.length}` : ''}</>}</div>
    {busyD.length > 0 && <div class="small warn">Смены на этих датах останутся, если не отметить замену:{busyD.map((d) => <label key={d} class="row" style="gap:6px"><input type="checkbox" checked={!!repl[d]} onChange={(e) => setRepl({ ...repl, [d]: e.target.checked })} /> {d.slice(8)}.{d.slice(5, 7)} — {entries[d].data.code} → заменить</label>)}</div>}
    {prevCross && <div class="small warn">Накануне ({addDays(date, -1).slice(8)}.{addDays(date, -1).slice(5, 7)}) смена {prevE.data.code} переходит через полночь на эту дату — проверьте, не пересекается ли она с отсутствием.</div>}
    {type !== 'dayoff' && <div class="small muted">Рабочих, вечерних и сверхурочных часов отсутствие не даёт. За каждый будний день из нормы месяца и квартала вычитается 8 часов (в сокращённый предпраздничный — 7); выходные и праздники норму не меняют.{type === 'unpaid' ? ' Без сохранения зарплаты — без оплаты.' : type === 'vacation' || type === 'sick' || type === 'study' ? ' Фактическую сумму (отпускные, больничный) внесите в «Расчёт зарплаты» → «Прочие начисления»; уже перечисленные отпускные — в «Межрасчётные выплаты».' : ''}</div>}
    {res && res.kept.length > 0 && <div class="small muted">Вне показанного месяца оставлены смены: {res.kept.join(', ')}</div>}
    <Btn kind="secondary" disabled={busy || n > 93 || (type === 'other' && !title.trim())} onClick={save}>Сохранить{n > 1 ? ` (${n} дн.)` : ''}</Btn>
  </details>);
}
/** Ручная отметка праздника — только главный администратор (проверка и на сервере) */
function HolidayOwnerBox({ date, hol, onSaved }) {
  const man = hol.manual?.get(date), [name, setName] = useState(man?.name || ''), [reason, setReason] = useState(''), [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); try { await fn(); toast('Календарь праздников обновлён'); onSaved(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (<details class="small"><summary>Праздник на эту дату (главный администратор)</summary>
    {man && <div>Ручная отметка: <b>{man.on ? `праздник «${man.name}»` : 'праздник снят'}</b> · {man.by}{man.at ? `, ${man.at.slice(0, 10)}` : ''}{man.reason ? ` · основание: ${man.reason}` : ''}</div>}
    <div class="row wrap" style="gap:6px;margin-top:4px"><input placeholder="Название праздника" value={name} onInput={(e) => setName(e.target.value)} /><input placeholder="Основание (обязательно)" value={reason} onInput={(e) => setReason(e.target.value)} style="flex:1" /></div>
    <div class="row wrap" style="gap:6px;margin-top:4px">
      <Btn kind="secondary" disabled={busy || !name.trim() || !reason.trim()} onClick={() => run(() => api('/api/metro/work/holidays/override', { method: 'PUT', body: { date, is_holiday: true, name, reason } }))}>Отметить праздником</Btn>
      {hol.has(date) && !man && <Btn kind="ghost" disabled={busy || !reason.trim()} onClick={() => run(() => api('/api/metro/work/holidays/override', { method: 'PUT', body: { date, is_holiday: false, name: '', reason } }))}>Снять праздник источника</Btn>}
      {man && <Btn kind="ghost" disabled={busy} onClick={() => run(() => api(`/api/metro/work/holidays/override/${date}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE' }))}>Убрать ручную отметку (вернуть источник)</Btn>}
    </div>
    <div class="muted">Праздник не меняет норму часов и тип графика движения метро.</div>
  </details>);
}
const nextDay = (d) => new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const TypeChip = ({ code }) => { const t = typeOf(code); return <span class="type-chip" style={{ background: t.bg, color: t.color, borderColor: t.color }}>{t.label}</span>; };
function DayModal({ date, entry, entries, transitions, templates, totals, uid, onClose, onSaved }) {
  const { user } = useApp();
  const [q, setQ] = useState(''), [sel, setSel] = useState(entry?.template_id || null), [chg, setChg] = useState(entry?.data?.changed ? { segments: entry.data.segments, breaks: entry.data.breaks, note: entry.data.change_note } : null), [busy, setBusy] = useState(false);
  const qn = q.trim().toLowerCase();
  const list = templates.filter((t) => (!qn || String(t.code).toLowerCase().includes(qn) || String(t.name || '').toLowerCase().includes(qn)));
  const fits = list.filter((t) => variantsFor([t], t.code, date, totals.hol).length);
  const others = list.filter((t) => !fits.includes(t)).slice(0, 20);
  const t = templates.find((x) => x.id === sel);
  const prev = t ? calcShift(date, chg ? { ...t, segments: chg.segments, breaks: chg.breaks } : t, totals.opts) : null;
  const sameCode = t ? variantsFor(templates, t.code, date, totals.hol) : [];
  const [tabelMan, setTabelMan] = useState(entry?.data?.tabel_manual ?? '');
  // переход «ночная → утренняя»: предложение по утверждённой таблице; предпочтение пользователя запоминается на устройстве
  const nd = nextDay(date), nextE = entries?.[nd];
  const mornings = t && typeOf(t.code).key === 'night' ? transitions.filter((x) => x.night_code === t.code && tplMatches({ days: x.days, valid_from: x.valid_from, valid_to: x.valid_to }, date, totals.hol) && tplMatches({ days: x.next_days }, nd, totals.hol)).map((x) => variantsFor(templates, x.morning_code, nd, totals.hol)[0] || templates.find((y) => y.code === x.morning_code)).filter(Boolean) : [];
  const [withM, setWithM] = useState(() => localStorage.getItem('lk.transition') !== 'off');
  const [replaceNext, setReplaceNext] = useState(false);
  const autoMorning = nextE?.data?.origin?.type === 'transition' && nextE.data.origin.night_date === date;
  const save = async (body) => {
    setBusy(true);
    try {
      await api('/api/metro/work/shifts/entry' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: { date, ...body } });
      toast(body.with_morning ? 'Сохранены ночная и утренняя смены' : 'Сохранено'); onSaved();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const confirmShift = () => {
    if (tabelMan !== '' && !parseTabel(tabelMan).ok) { toast(parseTabel(tabelMan).error, 'err'); return; }
    const body = { kind: 'shift', template_id: t.id, changed: chg, ...(tabelMan !== '' ? { tabel_manual: tabelMan } : {}) };
    const mt = mornings[0];
    if (mt && withM && !(nextE && !replaceNext && nextE.template_id !== mt.id)) body.with_morning = { template_id: mt.id, replace: replaceNext };
    if (autoMorning && t.id !== entry?.template_id && !body.with_morning) body.morning_action = 'remove';
    if (mornings.length) localStorage.setItem('lk.transition', withM ? 'on' : 'off');
    save(body);
  };
  const Item = ({ x }) => { const r = calcShift(date, x, totals.opts); return <button class={`list-item ${sel === x.id ? 'on' : ''}`} onClick={() => { setSel(x.id); setChg(null); }}><span class="grow"><b>{x.code}</b> <TypeChip code={x.code} /> {x.name && <span class="muted">· {x.name}</span>}<br /><span class="small muted">{r.segs.map((s) => `${clock(s.start)}–${clock(s.end)}`).join(' + ')} · оплач. {fmtH(r.paid)} · {(x.days || []).map((d) => DAY_LABEL[d] || d).join(', ')}{x.valid_to ? ` · до ${x.valid_to}` : ''}</span></span></button>; };
  return (
    <Modal title={fmtDate(date + 'T12:00:00+05:00', { weekday: 'long', day: 'numeric', month: 'long' })} onClose={onClose} wide>
      {totals.hol.has(date) && <div class="hol-day"><b>Праздничный день</b> · {totals.hol.names?.get(date) || ''}{totals.hol.manual?.get(date) ? ' (отметка главного администратора)' : ''} <span class="small muted">· раскладка смен {totals.hol.mode(date) === 'weekday' ? 'рабочего' : 'выходного'} дня</span>
        {entry?.kind === 'shift' && (() => { const r = calcShift(date, entry.data, totals.opts); const h = r.pieces.filter((p) => p.date === date).reduce((s, p) => s + p.holiday, 0); return <div class="small">Работа в праздник: <b>{fmtHM0(h)}</b> в пределах этой даты</div>; })()}</div>}
      {user?.is_owner && <HolidayOwnerBox date={date} hol={totals.hol} onSaved={onSaved} />}
      <AbsenceBox date={date} entry={entry} entries={entries} uid={uid} onSaved={onSaved} />
      <div class="row wrap" style="gap:8px;margin:6px 0">{entry && <Btn kind="ghost" disabled={busy} onClick={() => save({ kind: 'clear', ...(autoMorning && confirm(`Снять и утреннюю смену ${nextE.data.code}, добавленную вместе с этой ночной?`) ? { morning_action: 'remove' } : {}) })}>Очистить дату</Btn>}</div>
      <input type="search" placeholder="Код или название смены" value={q} onInput={(e) => setQ(e.target.value)} style="width:100%" autoFocus />
      <div class="list" style="max-height:36vh;overflow:auto;margin-top:6px">{fits.map((x) => <Item key={x.id} x={x} />)}
        {others.length > 0 && <div class="small muted" style="padding:6px">Не подходят к этой дате по дням применения или сроку:</div>}{others.map((x) => <Item key={x.id} x={x} />)}
        {!list.length && <Empty>Смена не найдена. Справочник ведёт администратор.</Empty>}</div>
      {t && prev && <Card class="shift-prev">
        {sameCode.length > 1 && <div class="warn small">У кода {t.code} на эту дату несколько вариантов: {sameCode.map((v) => `${(v.days || []).map((d) => DAY_LABEL[d] || d).join('/')} (${v.segments.map((s) => s.start + '–' + s.end).join(' + ')})`).join('; ')}. Выберите нужный.</div>}
        <div><b>{t.code}</b> <TypeChip code={t.code} />{t.basis ? <span class="small muted"> · основание: {t.basis}</span> : null}</div>
        <div class="small">Отрезки: {prev.segs.map((s) => `${clock(s.start)}–${clock(s.end)}${s.end > 1440 ? ' (след. день)' : ''}`).join(' + ')}{prev.breaks.length ? ` · перерывы: ${prev.breaks.map((b) => `${clock(b.start)}–${clock(b.end)} ${b.paid ? 'оплач.' : 'неоплач.'}`).join(', ')}` : ''}</div>
        <div class="small">Работа {fmtH(prev.work)} · оплачиваемое {fmtH(prev.paid)} · вечерние {fmtHM0(prev.evening)} · ночью {fmtH(prev.night)} · до полуночи {fmtH(prev.beforeMid)}, после — {fmtH(prev.afterMid)}</div>
        <div class="tabel-box"><span>Продолжительность по раскладке: <b>{fmtHM(prev.paid)}</b></span><span>Часы в табель: <b>{t.tabel_hours != null ? fmtTabel(Number(t.tabel_hours)) : 'не заданы — предварительно'}</b></span></div>
        <Field label="Уточнить часы в табель на эту дату" hint="Исходное значение справочника сохраняется"><input type="text" inputMode="decimal" placeholder={t.tabel_hours != null ? String(t.tabel_hours).replace('.', ',') : 'например 3,6'} value={tabelMan} class={tabelMan !== '' && !parseTabel(tabelMan).ok ? 'invalid' : ''} onInput={(e) => setTabelMan(e.target.value)} /></Field>
        {mornings.length > 0 && <div class="transition-box">
          <label class="row" style="gap:8px"><input type="checkbox" checked={withM} onChange={(e) => setWithM(e.target.checked)} /> Добавить утреннюю смену {mornings[0].code} на {fmtDate(nd + 'T12:00:00+05:00', { weekday: 'long', day: 'numeric', month: 'long' })}</label>
          {withM && nextE && nextE.template_id !== mornings[0].id && <div class="small warn">Этот день уже занят: {nextE.kind === 'dayoff' ? 'выходной' : nextE.data.code}. <label class="row" style="gap:6px"><input type="checkbox" checked={replaceNext} onChange={(e) => setReplaceNext(e.target.checked)} /> Заменить на {mornings[0].code}</label>{!replaceNext && <span> Назначенная смена останется.</span>}</div>}
        </div>}
        {autoMorning && t.id !== entry?.template_id && !(mornings.length && withM) && <div class="small warn">Утренняя смена {nextE.data.code} была добавлена вместе с прежней ночной — при сохранении она будет снята.</div>}
        {prev.issues.map((x) => <div class="small warn-text" key={x}>{x}</div>)}
        <details open={!!chg}><summary>Изменилось фактически (начало, окончание, перерыв)</summary>
          {(chg || { segments: t.segments, breaks: t.breaks }).segments.map((s, i) => <div class="row" key={i} style="gap:6px">Отрезок {i + 1}: <input type="time" value={s.start} onInput={(e) => { const c = chg || { segments: t.segments, breaks: t.breaks }; setChg({ ...c, segments: c.segments.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) }); }} />–<input type="time" value={s.end} onInput={(e) => { const c = chg || { segments: t.segments, breaks: t.breaks }; setChg({ ...c, segments: c.segments.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) }); }} /></div>)}
          {(chg || { breaks: t.breaks }).breaks.map((b, i) => <div class="row" key={'b' + i} style="gap:6px">Перерыв: <input type="time" value={b.start} onInput={(e) => { const c = chg || { segments: t.segments, breaks: t.breaks }; setChg({ ...c, breaks: c.breaks.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) }); }} />–<input type="time" value={b.end} onInput={(e) => { const c = chg || { segments: t.segments, breaks: t.breaks }; setChg({ ...c, breaks: c.breaks.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) }); }} /></div>)}
          {chg && <><input placeholder="Причина изменения" value={chg.note || ''} onInput={(e) => setChg({ ...chg, note: e.target.value })} style="width:100%" /><Btn kind="ghost" onClick={() => setChg(null)}>Вернуть время шаблона</Btn></>}
        </details>
        <div class="row wrap" style="gap:8px;margin-top:8px"><Btn disabled={busy} onClick={confirmShift}>Подтвердить</Btn><a class="btn btn-ghost" href={`#/metro/explain?code=${encodeURIComponent(t.code)}&date=${date}`}>Разъяснение смены</a></div>
      </Card>}
    </Modal>
  );
}

// ===================== Расчёт зарплаты =====================
export function PayPage() {
  const { settings, query, user } = useApp();
  const [ym, setYm] = useState(query.m || ekbToday().slice(0, 7)), [uid, setUid] = useState(null), [open, setOpen] = useState(null), [edit, setEdit] = useState(false), [slip, setSlip] = useState(null), [prof, setProf] = useState(null);
  const { m, totals } = useMonthData(ym, uid);
  const p = useAsync(() => api(`/api/metro/work/pay/month?m=${ym}${uid ? '&user_id=' + uid : ''}`), [ym, uid]);
  const users = useAsync(() => (can(user, 'pay.view') ? api('/api/metro/admin/work/pay/users').catch(() => ({ items: [] })) : Promise.resolve({ items: [] })), []);
  useEffect(() => { setSlip(null); setProf(null); }, [ym, uid]);
  if (m.error || p.error) return <div class="container"><Header title={tx(settings, 'pay.title')} back="/metro" /><ErrorBox error={m.error || p.error} /></div>;
  if (!totals || !p.data) return <Loading />;
  const P = prof ?? p.data.profile, S = slip ?? p.data.slip, rules = p.data.rules;
  const years = P.seniority_start ? (Date.now() - Date.parse(P.seniority_start)) / (365.25 * 864e5) + (Number(P.periods_years) || 0) : null;
  const rate = P.rate_method === 'salary_norm' && P.salary && P.norm_hours ? P.salary / P.norm_hours : P.rate_hour;
  const vars = { salary: P.salary ?? null, rate_hour: rate ?? null, norm_hours: P.norm_hours ?? null, hours_work: h2(totals.work), hours_paid: h2(totals.paid), hours_night: h2(totals.night), hours_evening: h2(totals.evening), hours_holiday: h2(totals.holiday), hours_dayoff: h2(totals.dayoffWork),
    shifts: totals.shifts, split_shifts: totals.split, gap_hours: h2(totals.gapMin), split_base_hours: h2(totals.splitBase), seniority_years: years != null ? Math.floor(years * 100) / 100 : null,
    night_pct: P.night_pct ?? rules.night?.pct ?? 20, evening_pct: P.evening_pct ?? rules.evening?.pct ?? EVENING_RULE.pct, split_pct: P.split_pct ?? null, harm_pct: P.harm_pct ?? null, bonus_pct: P.bonus_pct ?? null, class_pct: P.class_pct ?? null, seniority_base: P.seniority_base ?? null };
  const lines = (rules.lines || []).map((l) => (l.key === 'evening' && rules.evening ? { ...l, status: 'confirmed' } : l));
  const res = computePay(lines, vars, ym);
  const money = (x) => (x == null ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(x) + ' ₽');
  const saveSlip = async () => { try { await api('/api/metro/work/pay/slip' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: { month: ym, lines: S } }); toast('Листок сохранён'); p.reload(); setSlip(null); } catch (e) { toast(e.message, 'err'); } };
  const saveProf = async () => { try { await api('/api/metro/work/pay/profile' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: P }); toast('Исходные данные сохранены'); setEdit(false); p.reload(); setProf(null); } catch (e) { toast(e.message, 'err'); } };
  const VOL = { base: ['hours_paid', 'rate_hour'], night: ['hours_night', 'night_pct'], evening: ['hours_evening', 'evening_pct'], split: ['split_base_hours', 'split_pct'], holiday: ['hours_holiday', 'rate_hour'], class: ['seniority_base', 'class_pct'], seniority: ['seniority_years', null], harm: [null, 'harm_pct'], bonus: [null, 'bonus_pct'] };
  const shiftsFor = (k) => totals.rows.filter((r) => (k === 'night' ? r.month.night : k === 'holiday' ? r.month.holiday : k === 'evening' ? r.month.evening : k === 'split' ? codeMatch(m.data.code_map, r.r && m.data.entries.find((e) => e.date === r.date)?.data) : true));
  const slipTotal = Object.values(S).reduce((s, v) => s + (Number(v) || 0), 0);
  return (
    <div class="container wide pay-page">
      <Header title={tx(settings, 'pay.title')} back="/metro" right={<UserPick uid={uid} setUid={setUid} users={users} />} />
      <div class="month-nav"><button class="icon-btn" aria-label="Предыдущий месяц" onClick={() => setYm(shiftMonth(ym, -1))}>‹</button><b>{monthName(ym)}</b><button class="icon-btn" aria-label="Следующий месяц" onClick={() => setYm(shiftMonth(ym, 1))}>›</button><div class="grow" /><a class="btn btn-secondary" href={`#/metro/shifts?m=${ym}`}><Icon name="calendar" size={18} /> Смены</a></div>
      <Card>
        <div class="row wrap"><h3 class="grow" style="margin:0">Исходные значения</h3><Btn kind="secondary" onClick={() => setEdit(!edit)}>{edit ? 'Свернуть' : 'Мои данные'}</Btn></div>
        <div class="kv small"><span>Часовая ставка: <b>{rate ? money(rate) : 'не задана'}</b></span><span>Оклад: <b>{P.salary ? money(P.salary) : '—'}</b></span><span>Норма: <b>{P.norm_hours || '—'} ч</b></span><span>Стаж: <b>{years != null ? `${Math.floor(years)} г. ${Math.floor((years % 1) * 12)} мес.` : 'не указан'}</b></span><span>Оплачиваемые: <b>{fmtH(totals.paid)}</b></span><span>Ночные: <b>{fmtH(totals.night)}</b></span></div>
        {edit && <div class="pay-prof">
          <Field label="Способ часовой ставки"><select value={P.rate_method || 'fixed'} onChange={(e) => setProf({ ...P, rate_method: e.target.value })}><option value="fixed">Часовая тарифная ставка</option><option value="salary_norm">Оклад ÷ норма часов месяца</option></select></Field>
          {[['rate_hour', 'Часовая ставка, ₽'], ['salary', 'Оклад, ₽'], ['norm_hours', 'Норма часов месяца'], ['class_pct', 'Старшинство (класс), %'], ['seniority_base', 'База старшинства, ₽'], ['harm_pct', 'Вредность, %'], ['bonus_pct', 'Премия, %'], ['evening_pct', 'Вечерняя доплата, %'], ['split_pct', 'Разрывная доплата, %'], ['night_pct', 'Ночная доплата, % (не ниже 20)']].map(([k, t]) => <Field key={k} label={t}><input type="number" step="0.01" value={P[k] ?? ''} onInput={(e) => setProf({ ...P, [k]: e.target.value === '' ? null : Number(e.target.value) })} /></Field>)}
          <Field label="Дата начала учитываемого стажа" hint="Хранится отдельно от даты регистрации на сайте"><input type="date" value={P.seniority_start || ''} onInput={(e) => setProf({ ...P, seniority_start: e.target.value })} /></Field>
          <Field label="Подтверждённые прежние периоды, лет"><input type="number" step="0.1" value={P.periods_years ?? ''} onInput={(e) => setProf({ ...P, periods_years: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          <Btn onClick={saveProf}>Сохранить исходные данные</Btn>
        </div>}
      </Card>
      <Card class="pay-table-card">
        <div class="table-scroll"><table class="table pay-table">
          <thead><tr><th>Начисление</th><th>База / объём</th><th>Ставка</th><th>Рассчитано сайтом</th><th>По листку</th><th>Разница</th></tr></thead>
          <tbody>{res.rows.map((r) => { const [vk, rk] = VOL[r.key] || []; const sv = S[r.key]; const diff = sv != null && r.amount != null ? Math.round((sv - r.amount) * 100) / 100 : null; return [
            <tr key={r.key} class={open === r.key ? 'open' : ''} onClick={() => setOpen(open === r.key ? null : r.key)}>
              <td><b>{r.title}</b>{r.status === 'draft' && <Badge tone="gray">черновик</Badge>}</td>
              <td>{vk ? `${VARS[vk] || vk}: ${vars[vk] ?? '—'}` : '—'}</td><td>{rk ? `${vars[rk] ?? '—'}${/pct/.test(rk) ? ' %' : ' ₽'}` : '—'}</td>
              <td>{r.error ? <span class="warn-text small">{r.error}</span> : money(r.amount)}</td>
              <td onClick={(e) => e.stopPropagation()}><input class="slip-in" type="number" step="0.01" placeholder="Не введено" value={sv ?? ''} aria-label={`По листку: ${r.title}`} onInput={(e) => setSlip({ ...S, [r.key]: e.target.value === '' ? null : Number(e.target.value) })} /></td>
              <td>{diff == null ? '—' : <span class={diff ? 'warn-text' : ''}>{diff > 0 ? '+' : ''}{money(diff)}</span>}</td>
            </tr>,
            open === r.key && <tr key={r.key + 'd'} class="detail"><td colSpan={6}>
              <div class="small"><b>Формула:</b> <code>{r.formula}</code></div>
              <div class="small"><b>Значения:</b> {r.refs.map((x) => `${VARS[x] || x} = ${vars[x] ?? res.rows.find((y) => y.key === x)?.amount ?? '—'}`).join('; ') || '—'}</div>
              {r.source && <div class="small"><b>Источник:</b> {r.source}</div>}
              {diff != null && diff !== 0 && <div class="small warn-text">По листку − по сайту: {diff > 0 ? '+' : ''}{money(diff)}</div>}
              <div class="small"><b>Смены:</b> {shiftsFor(r.key).map((x) => <a key={x.date} href={`#/metro/shifts?m=${ym}`} class="chip">{x.date.slice(8)}.{x.date.slice(5, 7)} {x.code} · {fmtHM(r.key === 'night' ? x.month.night : r.key === 'holiday' ? x.month.holiday : x.month.work)}</a>)}</div>
            </td></tr>]; })}</tbody>
          <tfoot><tr><td colSpan={3}><b>{tx(settings, 'pay.total')}</b></td><td><b>{money(res.total)}</b></td><td><b>{slipTotal ? money(slipTotal) : '—'}</b></td><td>{slipTotal ? money(Math.round((slipTotal - res.total) * 100) / 100) : '—'}</td></tr></tfoot>
        </table></div>
        {(res.incomplete || totals.preliminary || !rate) && <div class="warn small" style="margin-top:8px">{totals.preliminary && <div>Месяц заполнен не полностью — итог предварительный.</div>}{!rate && <div>Не задана часовая ставка — откройте «Мои данные».</div>}{res.incomplete && <div>Часть строк требует настройки правила (причина указана в строке).</div>}</div>}
        <div class="row wrap" style="gap:8px;margin-top:10px"><Btn disabled={!slip} onClick={saveSlip}>Сохранить листок</Btn><span class="small muted">Введённый листок сохраняется и остаётся для сверки после исправления формулы.</span></div>
      </Card>
    </div>
  );
}

// ===================== Разъяснения смен =====================
export function ExplainList() {
  const { settings, query } = useApp();
  const r = useAsync(() => api('/api/metro/work/explanations'), []);
  const pr = useAsync(() => api('/api/metro/work/pairs'), []);
  const [q, setQ] = useState(query.code || ''), [f, setF] = useState(''), [dk, setDk] = useState(''), [showOld, setShowOld] = useState(false), [days, setDays] = useState('mon-fri'), [openPair, setOpenPair] = useState(null);
  useEffect(() => { // переход из календаря сразу к разъяснению назначенной смены
    if (query.code && r.data) { const hit = r.data.items.filter((e) => e.code === query.code && (!query.date || ((!e.valid_from || e.valid_from <= query.date) && (!e.valid_to || e.valid_to >= query.date)))); if (hit.length === 1) navigate('/metro/explain/' + hit[0].id); }
  }, [r.data]);
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title={tx(settings, 'expl.title')} back="/metro" /><ErrorBox error={r.error} /></div>;
  const qn = q.trim().toLowerCase();
  const night = (e) => { const a = toMin(e.start), b = toMin(e.end); return a != null && b != null && (b < a || a >= 1080); };
  const today = ekbToday();
  const actual = (e) => (!e.valid_from || e.valid_from <= today) && (!e.valid_to || e.valid_to >= today);
  const dayKind = (e) => (/выход/i.test(e.variant || '') ? 'we' : /будн|рабоч/i.test(e.variant || '') ? 'wd' : '');
  const list = r.data.items.filter((e) => (!qn || e.code.toLowerCase().includes(qn) || String(e.title || '').toLowerCase().includes(qn)) && (!f || (f === 'night' ? night(e) : !night(e))) && (!dk || dayKind(e) === dk) && (showOld || actual(e) || e.is_sample));
  const oldCount = r.data.items.filter((e) => !actual(e) && !e.is_sample).length;
  const allPairs = pr.data?.items || [], realPairs = allPairs.filter((p) => !p.is_sample);
  const pairSrc = realPairs.length ? realPairs : allPairs;
  const daysEff = realPairs.length || days !== 'mon-fri' ? days : 'fri-sat';
  const pairs = pairSrc.filter((p) => p.days === daysEff);
  return (
    <div class="container">
      <Header title={tx(settings, 'expl.title')} back="/metro" />
      <div class="row wrap" style="gap:8px"><input type="search" placeholder="Код или название смены" value={q} onInput={(e) => setQ(e.target.value)} style="flex:1;min-width:200px" />
        <div class="seg">{[['', 'Все'], ['day', 'Дневные'], ['night', 'Ночные']].map(([k, t]) => <button key={k} class={f === k ? 'on' : ''} onClick={() => setF(k)}>{t}</button>)}</div>
        <div class="seg">{[['', 'Любой день'], ['wd', 'Будни'], ['we', 'Выходные']].map(([k, t]) => <button key={k} class={dk === k ? 'on' : ''} onClick={() => setDk(k)}>{t}</button>)}</div></div>
      <LayoutNotice settings={settings} />
      {oldCount > 0 && <label class="row small" style="gap:6px"><input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Показать раскладки других периодов ({oldCount})</label>}
      <div class="list" style="margin-top:10px">{list.map((e) => { const a = toMin(e.start), b = toMin(e.end); const dur = a != null && b != null ? ((b - a + 1440) % 1440) : null; return (
        <a key={e.id} class="list-item" href={`#/metro/explain/${e.id}`}><span class="grow"><b>{e.code}</b> <SampleBadge show={e.is_sample} />{e.status === 'unclear' && <Badge tone="orange">На уточнении</Badge>}{e.status === 'draft' && <Badge tone="gray">черновик</Badge>}<br />
          <span class="small muted">{e.start || '—'}–{e.end || '—'}{dur != null ? ` · ${fmtH(dur)}` : ''}{e.variant ? ` · ${e.variant}` : ''}{e.valid_from ? ` · с ${e.valid_from}` : ''}{e.valid_to ? ` по ${e.valid_to}` : ''}</span></span><Icon name="back" size={16} /></a>); })}
        {!list.length && <Empty>{tx(settings, 'expl.empty')}</Empty>}</div>
      <Card><h3>Переходы разделённого рабочего дня {realPairs.length ? null : <Badge tone="orange">Пример</Badge>}</h3>
        {realPairs.length ? <p class="small muted">Таблицы переходов из раскладок: ночная 3хх и утренняя 1хх на следующий день — разрывная пара, идёт целиком как одна смена: часы пары = сумма часов двух смен (больше или меньше 12 ч — как по таблице). Если утром не 1хх — «ночь без ночи».</p>
          : <p class="small muted">Демонстрационные данные из приложения к ТЗ (IMG_4139). В действующий календарь, табель и расчёт не вносятся.</p>}
        <div class="seg">{[...(realPairs.length ? [['mon-fri', 'Пн → Пт']] : []), ['fri-sat', 'Пт → Сб'], ['sat-sun', 'Сб → Вс'], ['sun-mon', 'Вс → Пн']].map(([k, t]) => <button key={k} class={daysEff === k ? 'on' : ''} onClick={() => setDays(k)}>{t}</button>)}</div>
        <div class="list" style="margin-top:8px">{pairs.map((p) => <div key={p.id}><button class="list-item" onClick={() => setOpenPair(openPair === p.id ? null : p.id)} aria-expanded={openPair === p.id}><span class="grow"><b>{p.code1}</b> → <b>{p.code2}</b>{p.status === 'unclear' && <Badge tone="orange">На уточнении</Badge>}<br /><span class="small muted">разрыв {p.gap} ч · всего {p.total} ч</span></span></button>
          {openPair === p.id && <div class="pair-detail small"><div><b>I часть {p.code1}:</b> {p.start1}–{p.end1} ({p.place1}) · {p.hours1} ч</div><div><b>Разрыв:</b> с {p.end1} до {p.start2} · {p.gap} ч (по листу)</div><div><b>II часть {p.code2}:</b> {p.start2}–{p.end2} ({p.place2}) · {p.hours2} ч</div><div class="muted">Σ напечатано: {p.total} ч. Минуты хранятся отдельно от округлённых итогов листа.</div></div>}</div>)}</div>
      </Card>
    </div>
  );
}
const OP_ICON = { work: 'train', sub: 'repeat', turn: 'route', move: 'walk', gd: 'home', pz: 'book', tech: 'coffee', lunch: 'coffee', special: 'coffee', medical: 'checkcircle', other: 'info' };
export function ExplainPage({ id }) {
  const { settings, user } = useApp();
  const r = useAsync(() => api('/api/metro/work/explanations/' + id), [id]);
  const sh = useAsync(() => api('/api/metro/work/sheets').catch(() => ({ items: [] })), []);
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title={tx(settings, 'expl.title')} back="/metro/explain" /><ErrorBox error={r.error} /></div>;
  const e = r.data, chk = checkOps(e.ops);
  const groups = {}; for (const o of chk.rows) if (o.group) (groups[o.group] ||= []).push(o);
  const dt = /выход/i.test(e.variant || '') ? 'weekend' : /будн|рабоч/i.test(e.variant || '') ? 'weekday' : null;
  const bar = baranki(sh.data?.items || [], e.code, dt), rb = removedByOp(chk.rows, bar.removed);
  // «Подробнее о передаче ↓»: прокрутить к пояснению, раскрыть его и перевести фокус
  const goTransfer = (id) => { const el = document.getElementById(id); if (!el) return; el.open = true; el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); el.querySelector('summary')?.focus(); };
  const tid = (x) => 'transfer-' + String(x.trip || x.route + x.time).replace(/[^\w-]/g, '_');
  return (
    <div class="container narrow">
      <Header title={`Смена ${e.code}`} back="/metro/explain" />
      <LayoutNotice settings={settings} />
      <Card class="expl-head">
        <div class="row wrap" style="gap:6px"><b class="big">{e.code}</b><SampleBadge show={e.is_sample} />{e.status === 'unclear' && <Badge tone="orange">На уточнении</Badge>}{e.variant && <Badge tone="blue">{e.variant}</Badge>}</div>
        {e.title && <div>{e.title}</div>}
        <div class="kv"><span>Начало <b>{chk.first != null ? clock(chk.first) : '—'}</b></span><span>Окончание <b>{chk.last != null ? clock(chk.last) : '—'}{chk.last >= 1440 ? ' (след. день)' : ''}</b></span><span>По графику <b>{fmtH(chk.span)}</b></span>{e.template && <span>Оплачиваемое по справочнику <b>{fmtH(calcShift('2026-01-05', e.template).paid)}</b></span>}</div>
        {e.meta?.printed_end && <div class="small warn-text">{e.meta.printed_note || `На листе: сдача ${e.meta.printed_end}, итог ${e.meta.printed_total || '—'}`}</div>}
      </Card>
      <div class="ops">{chk.rows.map((o) => o.group_head ? <div key={o.i} class="op-group"><b>{o.label}</b>{groups[o.label] && <span class="small muted"> · справочно {fmtH(groups[o.label].reduce((s, x) => s + (x.min || 0), 0))}</span>}</div> : (
        <div key={o.i} class={`op op-${o.type || 'other'} ${o.group ? 'in-group' : ''} ${o.unclear ? 'unclear' : ''}`}>
          <div class="op-top"><Icon name={OP_ICON[o.type] || 'info'} size={18} /><b class="op-time">{o.start}–{o.end}</b>{o.nextDay && <span class="badge badge-blue">следующий день</span>}{o.baranki > 0 && <span class="badge badge-orange">{barankiWord(o.baranki)}</span>}<span class="op-min">{o.min != null ? `${o.min} мин` : ''}</span></div>
          <div class="op-label">{o.label}</div>
          {(o.baranki > 0 || rb.map.has(o.i)) && <div class="op-laps">{Array.from({ length: Math.max(Number(o.baranki) || 0, ...(rb.map.get(o.i) || []).map((x) => x.n)) }, (_, j) => j + 1).map((n) => { return <div key={n} class="op-lap"><span>{ordinal(n)} «баранка»</span></div>; })}</div>}
          {(o.from || o.to || o.path_in || o.path_out) && <div class="small">{o.from || o.path_in ? `Сесть: ${o.from || '—'}${o.path_in ? `, путь ${o.path_in}` : ''}. ` : ''}{o.to || o.path_out ? `Выйти: ${o.to || '—'}${o.path_out ? `, путь ${o.path_out}` : ''}.` : ''}</div>}
          {o.note && <div class="small muted">Примечание: {o.note}</div>}
          {o.unclear && <div class="small warn-text">Поле на уточнении: {o.unclear}</div>}
          <FeedbackButton compact kind="shift_op" refId={`${e.id}:${o.i}`} version={e.updated_at} context={{ code: e.code, row: o.i + 1, label: o.label }} />
        </div>))}</div>
      <BarankaNote e={e} bar={bar} rb={rb} owner={!!user?.is_owner} />
      {e.text && <Card><b>Пояснение владельца</b><p style="white-space:pre-line">{e.text}</p></Card>}
      {e.meta?.notes && <Card><b>Примечание к разъяснению</b><p style="white-space:pre-line">{e.meta.notes}</p></Card>}
      {e.meta?.legend && <Card><b>Обозначения</b><table class="table small"><tbody>{e.meta.legend.map(([k, v]) => <tr key={k}><td><b>{k}</b></td><td>{v}</td></tr>)}</tbody></table></Card>}
      {e.photo_url && <Card><b>Фото исходного графика</b><img src={e.photo_url} alt="Исходный график" class="nb-img keep-colors" /></Card>}
      {e.meta?.source && <p class="small muted">Источник: {e.meta.source}</p>}
      <FeedbackButton kind="shift" refId={e.id} version={e.updated_at} context={{ code: e.code }} />
    </div>
  );
}

// ===================== Изменения инструкций =====================
export function ChangesPage({ id }) {
  const { settings } = useApp();
  const r = useAsync(() => api('/api/metro/work/changes'), []);
  if (r.loading) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} />;
  const list = id ? r.data.items.filter((x) => x.id === Number(id)) : r.data.items;
  return (
    <div class="container narrow">
      <Header title={tx(settings, 'changes.title')} back={id ? '/metro/changes' : '/metro'} />
      {list.map((x) => <Card key={x.id}>
        <div class="row wrap" style="gap:6px"><b>{x.doc_code}</b><span class="muted">{x.doc_title}</span>{x.status !== 'published' && <Badge tone="gray">черновик</Badge>}</div>
        <div class="small muted">Редакция {x.edition || '—'} · действует с {x.effective_date || '—'}{x.clause ? ` · пункт ${x.clause}` : ''}</div>
        <div class="diff-grid"><div class="diff-old"><div class="small muted">Было{x.old_page ? ` (стр. ${x.old_page})` : ''}</div>{x.old_text || '—'}</div><div class="diff-new"><div class="small muted">Стало{x.new_page ? ` (стр. ${x.new_page})` : ''}</div>{x.new_text}</div></div>
        <div class="row wrap" style="gap:8px"><a class="btn btn-secondary" href={`#/metro/doc/${x.doc_id}${x.new_page ? '?page=' + x.new_page : ''}`}>Открыть документ</a>{x.link && <a class="btn btn-ghost" href={x.link} target="_blank" rel="noopener">Источник</a>}{x.question_id && <a class="btn btn-ghost" href={`#/metro/testing?question=${x.question_id}`}>Проверочный вопрос</a>}</div>
      </Card>)}
      {!list.length && <Empty>Опубликованных изменений пока нет</Empty>}
    </div>
  );
}

// ТЗ 06.12, стр. 11: «Примечание» под раскладкой (скрыто, если пусто). Главный администратор создаёт, меняет и убирает записи.
// Примечание не меняет часов и начислений.
const NOTE_COLS = [['code', 'Явка (чья работа)'], ['version', 'Версия явки'], ['n', '№ баранки'], ['time', 'Время ЧЧ:ММ'], ['taker', 'Кто забирает (явка/назначение)'], ['trip', 'Поездка (id)'], ['route', 'Маршрут'], ['track', 'Путь'], ['dates', 'Даты или дни'], ['comment', 'Комментарий'], ['legacy_text', 'Исходный текст для сверки']];
function BarankaNote({ e, bar, rb, owner }) {
  const r = useAsync(() => api('/api/metro/info/barank_notes').catch(() => ({ value: null })), []);
  const [edit, setEdit] = useState(null), [busy, setBusy] = useState(false);
  const all = r.data?.value?.items || [];
  const nOf = (x) => [...rb.map.values()].flat().find((y) => y.trip === x.trip)?.n;
  const notes = barankaNotes(e.code, bar, all, nOf);
  if (!notes.length && !owner) return null;
  const save = async (items) => { setBusy(true); try { await api('/api/metro/info/barank_notes', { method: 'PUT', body: { items } }); toast('Примечание сохранено'); setEdit(null); r.reload(); } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); } };
  const startNew = (from) => setEdit({ id: '', code: e.code, n: from ? nOf(from) || '' : '', time: from?.time || '', taker: from?.by || '', trip: from?.trip || '', route: from?.route || '', track: from?.track || '' });
  return (<Card class="baranka-note"><b>Примечание</b>
    {notes.length ? <ul class="small">{notes.map((x) => <li key={x.id}>{x.text}{x.conflict ? ' · требует сверки' : ''}{x.check ? ' · исходный текст, требует сверки администратором' : ''}{owner && <> {x.admin ? <><button class="link-btn" onClick={() => setEdit({ ...x.item })}>изменить</button> <button class="link-btn" disabled={busy} onClick={() => confirm('Убрать запись?') && save(all.filter((y) => y.id !== x.id))}>убрать</button></> : <button class="link-btn" onClick={() => startNew(bar.removed.find((y) => 'r:' + y.trip === x.id))}>уточнить</button>}</>}</li>)}</ul> : <p class="small muted">Примечаний нет — блок скрыт у пользователей.</p>}
    {owner && !edit && <Btn kind="ghost" onClick={() => startNew(null)}>Добавить запись</Btn>}
    {owner && edit && <div class="pay-prof small">{NOTE_COLS.map(([k, t]) => <Field key={k} label={t}><input value={edit[k] ?? ''} onInput={(ev) => setEdit({ ...edit, [k]: ev.target.value })} /></Field>)}
      <div class="row" style="gap:8px"><Btn disabled={busy} onClick={() => save(edit.id ? all.map((y) => (y.id === edit.id ? edit : y)) : [...all, edit])}>Сохранить</Btn><Btn kind="secondary" onClick={() => setEdit(null)}>Отмена</Btn></div></div>}
    <p class="small muted">Примечание не меняет часов и начислений.</p>
  </Card>);
}
