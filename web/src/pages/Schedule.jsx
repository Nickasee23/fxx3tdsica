// «Расписание» (ТЗ-2, стр. 8–10): «По станциям», «Ближайшие отправления», «Поезда на линии».
// Один набор данных версии на три экрана; один секундный таймер на страницу; опорное время сервера + монотонные часы.
import { useEffect, useState, useMemo } from 'preact/hooks';
import { api } from '../api.js';
import { useApp, can } from '../app.jsx';
import { Header, Card, Btn, Field, Loading, ErrorBox, toast, useAsync, navigate } from '../ui.jsx';
import { STATIONS, TRACKS, DAY_TYPES, CAPTION, expandSchedule, ekb, hms, countdown, dayTypeOf, listFor, nextDep, hourBlocks, NIGHT_WINDOW, isTerminal, tripAt, sourceNote, trainKind, addDay } from '../lib/schedule-core.js';
import { buildRuns, boardState } from '../lib/train-phase.js';
import { FeedbackButton } from '../lib/feedback.jsx';

// ---------- часы: опорное время сервера + performance.now(); один интервал на все подписки ----------
const clock = { base: null, subs: new Set(), timer: null };
const nowMs = () => (clock.base ? clock.base.server + (performance.now() - clock.base.perf) : Date.now());
async function syncTime() {
  try { const t0 = performance.now(); const r = await api('/api/metro/schedule/time', { raw: true }); const t1 = performance.now(); clock.base = { server: r.now + (t1 - t0) / 2, perf: t1 }; } catch { /* остаётся прежняя опора или часы устройства */ }
}
function tick() { clock.subs.forEach((f) => f()); }
function startTimer() {
  if (clock.timer || document.hidden) return;
  const align = () => { clock.timer = setTimeout(() => { tick(); align(); }, 1000 - (nowMs() % 1000) + 5); };
  align();
}
function stopTimer() { clearTimeout(clock.timer); clock.timer = null; }
function useNow() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((x) => x + 1);
    clock.subs.add(f);
    if (clock.subs.size === 1) {
      syncTime().then(f); startTimer();
      clock.onVis = () => { if (document.hidden) stopTimer(); else { syncTime().then(f); startTimer(); } };
      clock.onOnline = () => syncTime().then(f);
      document.addEventListener('visibilitychange', clock.onVis); window.addEventListener('online', clock.onOnline);
    }
    return () => { clock.subs.delete(f); if (!clock.subs.size) { stopTimer(); document.removeEventListener('visibilitychange', clock.onVis); window.removeEventListener('online', clock.onOnline); } };
  }, []);
  return nowMs();
}

// ---------- данные: версия по дате, последняя проверенная копия при ошибке ----------
const LS = 'lk.sched.v1';
function useSchedule() {
  const r = useAsync(async () => {
    try { const d = await api('/api/metro/schedule?enc=d1'); if (d?.version) localStorage.setItem(LS, JSON.stringify(d)); expandSchedule(d?.data); return { ...d, offline: false }; }
    catch (e) { const c = localStorage.getItem(LS); if (c) { const o = JSON.parse(c); expandSchedule(o?.data); return { ...o, offline: true, error: e.message }; } throw e; }
  }, []);
  return r;
}
const fmtD = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const stName = (id) => STATIONS.find((s) => s.id === id)?.name || id;
// ТЗ 06.12: один экран для всей линии; «Все станции» и «Расписание по станциям» — в этом же разделе. Старые ссылки (?tab=line|board) ведут сюда.
const TABS = [['live', 'Линия и табло'], ['board', 'Все станции'], ['stations', 'Расписание по станциям']];
const TAB_ALIAS = { line: 'live', board: 'board', stations: 'stations', live: 'live' };
const models = new WeakMap();
/** Модель рейсов по версии и типу дня — одна на весь раздел */
export function modelFor(data, day) { if (!data) return null; let m = models.get(data); if (!m) models.set(data, (m = {})); if (!(day in m)) m[day] = buildRuns(data, day); return m[day]; }
/** Эксплуатационные сутки: до 04:00 — рейсы прошлых суток; если они закончились — сегодняшние (время первого прибытия) */
export function opContext(data, assign, now) {
  const L = ekb(now);
  const today = { day: dayTypeOf(L.date, assign), sec: L.sec };
  if (L.sec < NIGHT_WINDOW) { const prev = { day: dayTypeOf(addDay(L.date, -1), assign), sec: L.sec + 86400 }; return { L, ctx: [prev, today] }; }
  return { L, ctx: [today] };
}
export function boardNow(data, assign, now, track, st) {
  const { ctx } = opContext(data, assign, now);
  let last = null;
  for (const c of ctx) { const b = boardState(modelFor(data, c.day), track, st, c.sec); last = { ...b, day: c.day, sec: c.sec }; if (b.phase !== 'finished' || c === ctx[ctx.length - 1]) return last; }
  return last;
}

export function SchedulePage() {
  const { query } = useApp();
  const s = useSchedule();
  const [tab, setTab] = useState(() => TAB_ALIAS[query?.tab] || TAB_ALIAS[localStorage.getItem('lk.sched.tab3')] || 'live');
  const [st, setSt] = useState(() => (STATIONS.some((x) => x.id === query?.st) ? query.st : localStorage.getItem('lk.sched.st') || 'dinamo'));
  const now = useNow();
  useEffect(() => { localStorage.setItem('lk.sched.tab3', tab); }, [tab]);
  useEffect(() => { localStorage.setItem('lk.sched.st', st); }, [st]);
  if (s.loading) return <Loading />;
  if (s.error && !s.data) return <div class="container"><Header title="Схема и расписание" back="/metro" /><ErrorBox error={s.error} /><Btn onClick={s.reload}>Повторить</Btn></div>;
  const d = s.data, data = d.data, assign = d.day_types || {};
  const { L } = opContext(data, assign, now);
  const todayType = dayTypeOf(L.date, assign);
  return (
    <div class="container wide sched">
      <Header title="Схема и расписание" back="/metro" />
      <div class="sched-head">
        <span class="sched-clock tnum" aria-live="off"><small>ПО ГРАФИКУ /</small> {hms(L.sec)}</span>
        <span>{fmtD(L.date)} · Екатеринбург</span>
        <span class="sched-daytype">{DAY_TYPES[todayType]}{assign[L.date] ? ' · назначено' : ''}</span>
      </div>
      <div class="sched-tabs" role="tablist">{TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {!d.version ? <Card><p>Нет данных.</p></Card> : <>
        {tab === 'live' && <LiveView data={data} assign={assign} now={now} config={d.config} st={st} setSt={setSt} version={d.version} />}
        {tab === 'board' && <Overview data={data} assign={assign} now={now} onPick={(id) => { setSt(id); setTab('live'); }} />}
        {tab === 'stations' && <ByStation data={data} assign={assign} now={now} todayType={todayType} st={st} setSt={setSt} />}
      </>}
      <p class="sched-caption">{CAPTION}</p>
      {d.version && <p class="small muted">Версия: {d.version.title} · действует с {fmtD(d.version.period_from)}{d.version.period_to ? ` по ${fmtD(d.version.period_to)}` : ''}{d.version.checked_at ? ` · сверено ${d.version.checked_at.slice(0, 10)}` : ''}{d.version.stale ? ' · срок действия истёк, показана последняя' : ''}</p>}
      {d.offline && <div class="warn small">Ошибка загрузки: {d.error} <Btn kind="ghost" onClick={s.reload}>Повторить</Btn></div>}
    </div>
  );
}

const PH_CLASS = { approach: '', first: '', arriving: 'arr', dwell: 'dw', departing: 'dep', finished: 'fin', nodata: 'fin' };
function BoardCard({ data, assign, now, track, st, version }) {
  const b = boardNow(data, assign, now, track, st);
  const r = b.run;
  return (<div class={`bcard ph-${PH_CLASS[b.phase] || ''}`} aria-live="polite">
    <div class="bcard-h">{track === 'I' ? 'I путь → к Ботанической' : 'II путь ← к Пр. Космонавтов'}</div>
    <div class="bcard-s tnum">{b.text}</div>
    {r && <div class="bcard-r">{r.p === 0 ? `Поезд № ${r.train} · без пассажиров` : `Маршрут № ${r.route ?? '—'} · ${r.train != null ? `Поезд № ${r.train}` : 'Номер уточняется'}`}{b.A != null && b.phase !== 'finished' ? <span class="muted"> · приб. {hms(b.A)} · отпр. {hms(b.D)}</span> : null}</div>}
    <FeedbackButton kind="schedule" refId={`${st}:${track}`} version={version?.id} compact fields={['Время прибытия', 'Время отправления', 'Маршрут', 'Номер поезда', 'Статус на табло', 'Другое']} label="Сообщить о неточности" context={{ place: `Метрополитен → Схема и расписание → ${stName(st)} · ${track} путь`, station: st, track, route: r?.route ?? null, train: r?.train ?? null, day: b.day, sec: b.sec, version: version?.id }} />
  </div>);
}
let liveMod = null;
function LiveView({ data, assign, now, config, st, setSt, version }) {
  const [M, setM] = useState(() => liveMod);
  useEffect(() => { if (!liveMod) import('./LineLive.jsx').then((m) => { liveMod = m.default; setM(() => m.default); }); }, []);
  const { ctx } = opContext(data, assign, now);
  // схема: сутки, у которых есть движение сейчас (ночью — прошлые, пока не закончились)
  const c = ctx.find((x) => { const m = modelFor(data, x.day); return m?.runs.some((r) => r.ev[0].A - 16 <= x.sec && x.sec < r.ev[r.ev.length - 1].D + 8 + 600); }) || ctx[ctx.length - 1];
  const model = modelFor(data, c.day);
  const goSel = () => document.querySelector('.ll-plat.on')?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  return (<div class="live">
    <div class="boards" role="region" aria-label={`Табло станции ${stName(st)}`}>
      <div class="boards-st"><b>{stName(st)}</b><select aria-label="Станция" value={st} onChange={(e) => setSt(e.target.value)}>{STATIONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><button class="link" onClick={goSel}>К платформе</button></div>
      <div class="boards-row"><BoardCard data={data} assign={assign} now={now} track="I" st={st} version={version} /><BoardCard data={data} assign={assign} now={now} track="II" st={st} version={version} /></div>
    </div>
    {M ? <M model={model} ops={data.days?.[c.day]?.ops} sec={c.sec} depotStart={config?.depot_start ?? 11} selected={st} onSelect={setSt} /> : <Loading />}
  </div>);
}
// ---------- Все станции: два отсчёта по каждой ----------
function Overview({ data, assign, now, onPick }) {
  return (<div class="table-scroll sched-board"><table class="table"><thead><tr><th>Станция</th><th>I → к Ботанической</th><th>II ← к Пр. Космонавтов</th></tr></thead>
    <tbody>{STATIONS.map((s) => <tr key={s.id}><th scope="row"><button class="link" onClick={() => onPick(s.id)}>{s.name}</button></th>{['I', 'II'].map((tr) => { const b = boardNow(data, assign, now, tr, s.id); const r = b.run; return <td key={tr} class={`ph-${PH_CLASS[b.phase] || ''}`}><div class="tnum">{b.text}</div>{r && b.phase !== 'finished' && <div class="small muted">{r.p === 0 ? `№ ${r.train} без пасс.` : `М${r.route ?? '?'} · № ${r.train ?? 'уточняется'}`}</div>}</td>; })}</tr>)}</tbody></table></div>);
}

// ---------- Экран 1 ----------
function ByStation({ data, assign, now, todayType, st, setSt }) {
  const [track, setTrack] = useState(() => localStorage.getItem('lk.sched.tr') || 'I');
  const [dt, setDt] = useState(null); // ручной выбор не сбрасывается таймером
  useEffect(() => { localStorage.setItem('lk.sched.tr', track); }, [track]);
  const day = dt || todayType;
  const list = listFor(data, day, track, st);
  const nx = nextDep(data, assign, now, track, st);
  const showNext = nx.status === 'next' && nx.dayType === day;
  const blocks = hourBlocks(list);
  const disputed = new Set((data.disputed || []).filter((x) => x.day === day && x.track === track && x.station === st).map((x) => x.sec));
  const curHour = showNext ? Math.floor(nx.sec / 3600) : null;
  const [open, setOpen] = useState(() => new Set()); // часы свёрнуты, пока не открыты
  useEffect(() => { setOpen(new Set()); }, [st, track, day]);
  const toggle = (h) => setOpen((o) => { const n = new Set(o); n.has(h) ? n.delete(h) : n.add(h); return n; });
  const note = sourceNote(data, day, track, st);
  return (
    <div class="sched-st">
      <nav class="sched-stlist" aria-label="Станции">{STATIONS.map((x) => <button key={x.id} class={x.id === st ? 'on' : ''} aria-current={x.id === st} onClick={() => setSt(x.id)}><i class="dot" />{x.name}</button>)}</nav>
      <div class="sched-times">
        <div class="seg">{['I', 'II'].map((k) => <button key={k} class={track === k ? 'on' : ''} onClick={() => setTrack(k)}>{TRACKS[k].title}</button>)}</div>
        <div class="seg">{Object.entries(DAY_TYPES).map(([k, t]) => <button key={k} class={day === k ? 'on' : ''} onClick={() => setDt(k)}>{t}{k === todayType ? ' · сегодня' : ''}</button>)}</div>
        <h3 class="sched-sttitle">{stName(st)} · {TRACKS[track].short}</h3>
        {isTerminal(track, st) ? <p class="sched-note">Конечная · пассажирских отправлений по этому пути нет</p>
          : !list ? <p class="sched-note">Нет подтверждённых данных для типа дня «{DAY_TYPES[day]}»</p>
          : <>
            {showNext && <div class="sched-next"><span>Ближайшее <b class="tnum">{hms(nx.sec)}</b>{nx.sec >= 86400 ? ' (+1 день)' : ''}{(() => { const t = tripAt(data, day, track, st, nx.sec); return t ? <span class="muted"> · № {t.n} · маршрут {t.r}</span> : null; })()} · через <b class="tnum">{countdown(nx.wait)}</b></span></div>}
            {note && <p class="small muted sched-src">{note}</p>}
            <div class="sched-acc-bar"><button class="link" onClick={() => setOpen(open.size ? new Set() : new Set(blocks.map((b) => b.hour)))}>{open.size ? 'Свернуть все' : 'Развернуть все'}</button></div>
            <div class="sched-hours">{blocks.map((b) => { const on = open.has(b.hour), cur = b.hour === curHour; return (<div key={b.hour} class={`sched-hour ${on ? 'open' : ''}`}>
              <button class="h" aria-expanded={on} aria-controls={'sh-' + b.hour} onClick={() => toggle(b.hour)}><span class="tnum hh">{String(b.hour % 24).padStart(2, '0')}:00{b.hour >= 24 ? <span class="plus1"> +1 день</span> : null}</span><span class="muted small">{b.items.length ? `${b.items.length} отпр.` : 'нет'}</span>{cur && <i class="cur" title="Ближайшее отправление в этом часе" />}<i class="chev" aria-hidden="true" /></button>
              {on && <div class="t" id={'sh-' + b.hour}>{b.items.length ? b.items.map((x) => { const tp = tripAt(data, day, track, st, x); return <span key={x} class={`tnum ${showNext && x === nx.sec ? 'next' : ''} ${disputed.has(x) ? 'disp' : ''}`} title={disputed.has(x) ? 'Требует сверки' : tp ? `№ ${tp.n} · маршрут ${tp.r}` : undefined}>{hms(x)}{disputed.has(x) ? <small> ?</small> : null}</span>; }) : <span class="muted">Отправлений нет</span>}</div>}</div>); })}</div>
          </>}
      </div>
    </div>
  );
}

// ---------- Админка: версии, отчёт сверки, публикация, тип дня ----------
export function AdminSchedule() {
  const { user } = useApp();
  const r = useAsync(() => api('/api/metro/admin/schedule'), []);
  const [dt, setDt] = useState({ date: '', day_type: 'weekend', note: '' });
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Расписание: версии" back="/admin" /><ErrorBox error={r.error} /></div>;
  const act = async (fn, msg) => { try { await fn(); toast(msg); r.reload(); } catch (e) { toast(e.message, 'err'); } };
  const imp = async (file) => { try { const j = JSON.parse(await file.text()); const res = await api('/api/metro/admin/schedule/import', { method: 'POST', body: j }); toast(res.duplicate ? 'Такие данные уже загружены — дубликат не создан' : 'Черновик загружен'); r.reload(); } catch (e) { toast(e.message, 'err'); } };
  return (<div class="container wide"><Header title="Расписание: версии и сверка" back="/admin" />
    <Card><p class="small muted">Черновик не виден пользователям до публикации. Публикация — одной операцией; при ошибке остаётся прежняя проверенная версия.</p>
      <label class="btn btn-secondary">Загрузить черновик (JSON: title, source, period_from, period_to, data, report)<input type="file" accept="application/json" hidden onChange={(e) => e.target.files[0] && imp(e.target.files[0])} /></label></Card>
    {r.data.items.map((v) => <Card key={v.id}><div class="row wrap" style="gap:8px"><b>#{v.id} {v.title}</b><span class="badge">{v.status}</span><span class="small muted">с {v.period_from}{v.period_to ? ` по ${v.period_to}` : ''} · {Math.round(v.size / 1024)} КБ · {v.checksum}</span>
      {v.status === 'draft' && !v.parent_id && <Btn onClick={() => act(() => api(`/api/metro/admin/schedule/${v.id}/publish`, { method: 'POST' }), 'Опубликовано')}>Опубликовать</Btn>}
      {v.status === 'draft' && v.parent_id && user.is_owner && <Btn onClick={() => navigate(`/admin/metro/schedule/edit/${v.id}`)}>Продолжить правку</Btn>}
      {v.status === 'archived' && user.is_owner && <Btn kind="secondary" onClick={() => confirm('Вернуть эту версию? Текущая опубликованная уйдёт в архив.') && act(() => api(`/api/metro/admin/schedule/${v.id}/publish`, { method: 'POST' }), 'Версия возвращена')}>Вернуть эту версию</Btn>}
      {v.status === 'published' && user.is_owner && <Btn kind="secondary" onClick={async () => { try { const d = await api(`/api/metro/admin/schedule/${v.id}/draft`, { method: 'POST' }); navigate(`/admin/metro/schedule/edit/${d.id}`); } catch (e) { toast(e.message, 'err'); } }}>Править отправления</Btn>}
      {v.status === 'published' && <Btn kind="ghost" onClick={() => confirm('Снять версию с публикации?') && act(() => api(`/api/metro/admin/schedule/${v.id}/archive`, { method: 'POST' }), 'В архиве')}>В архив</Btn>}</div>
      <div class="small">Источник: {v.source || '—'}</div>
      {v.report && <details class="small"><summary>Отчёт сверки: исходных {v.report.totals?.source}, совпало {v.report.totals?.matched}, спорных {v.report.totals?.disputed}, исключено {v.report.totals?.excluded}</summary>
        <div class="table-scroll"><table class="table small"><thead><tr><th>Тип дня</th><th>Путь</th><th>Станция</th><th>Исходных</th><th>Совпало</th><th>Исключено</th><th>Спорных</th></tr></thead><tbody>{(v.report.rows || []).map((x, i) => <tr key={i}><td>{DAY_TYPES[x.day]}</td><td>{x.track}</td><td>{stName(x.station)}</td><td>{x.source}</td><td>{x.matched}</td><td>{x.excluded}</td><td>{x.disputed}</td></tr>)}</tbody></table></div>
        {v.report.coverage && <ul>{Object.entries(v.report.coverage).map(([k, t]) => <li key={k}><b>{DAY_TYPES[k] || k}:</b> {t}</li>)}</ul>}
        {(v.report.notes || []).map((n) => <div key={n}>{n}</div>)}</details>}
    </Card>)}
    <Card><h3>Электродепо Калиновское и стоянка</h3><p class="small muted">Сколько поездов стоит в депо на начало дня и сколько секунд длится стоянка на станции (по умолчанию 30). Используется на экране «Поезда на линии».</p>
      <DepotCfg value={r.data.config?.depot_start ?? 11} dwell={r.data.config?.dwell ?? 30} onSaved={r.reload} /></Card>
    <Card><h3>Тип дня движения на дату</h3><p class="small muted">Подтверждённое назначение важнее правила «пн–пт будни, сб–вс выходные». Зарплатный праздник тип графика не меняет.</p>
      <div class="row wrap" style="gap:8px;align-items:flex-end"><Field label="Дата"><input type="date" value={dt.date} onInput={(e) => setDt({ ...dt, date: e.target.value })} /></Field>
        <Field label="Тип"><select value={dt.day_type} onChange={(e) => setDt({ ...dt, day_type: e.target.value })}><option value="weekday">Будни</option><option value="weekend">Выходные</option><option value="">Снять назначение</option></select></Field>
        <Field label="Основание"><input value={dt.note} onInput={(e) => setDt({ ...dt, note: e.target.value })} /></Field>
        <Btn disabled={!dt.date} onClick={() => act(() => api('/api/metro/admin/schedule/day-type', { method: 'PUT', body: dt }), 'Сохранено')}>Сохранить</Btn></div>
      <ul class="small">{r.data.day_types.map((x) => <li key={x.date}>{x.date}: {DAY_TYPES[x.day_type]}{x.note ? ` — ${x.note}` : ''}</li>)}</ul></Card>
  </div>);
}

function DepotCfg({ value, dwell, onSaved }) {
  const [n, setN] = useState(String(value)), [w, setW] = useState(String(dwell));
  return (<div class="row wrap" style="gap:8px;align-items:flex-end"><Field label="Поездов в депо на начало дня"><input type="number" min="0" max="200" value={n} onInput={(e) => setN(e.target.value)} style="width:90px" /></Field>
    <Field label="Стоянка на станции, с"><input type="number" min="10" max="120" value={w} onInput={(e) => setW(e.target.value)} style="width:90px" /></Field>
    <Btn onClick={async () => { try { await api('/api/metro/admin/schedule/config', { method: 'PUT', body: { depot_start: Number(n), dwell: Number(w) } }); toast('Сохранено'); onSaved(); } catch (e) { toast(e.message, 'err'); } }}>Сохранить</Btn></div>);
}
