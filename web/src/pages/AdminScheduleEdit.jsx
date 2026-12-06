// ТЗ 06.12 (п. 3): правка отправлений главным администратором. Черновик → проверка соседних станций → публикация.
// История правок хранится; откат — публикация предыдущей версии из списка версий.
import { useState, useMemo } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Loading, ErrorBox, useAsync, toast, navigate, Field } from '../ui.jsx';
import { STATIONS, DAY_TYPES } from '../lib/schedule-core.js';
const pad = (n) => String(n).padStart(2, '0');
const hms = (s) => { const x = ((s % 86400) + 86400) % 86400; return `${pad(Math.floor(x / 3600))}:${pad(Math.floor(x / 60) % 60)}:${pad(x % 60)}`; };
/** «12:15», «12:15:30», «15» (минуты в том же часе), «15:30» при base — в секунды операционных суток */
export function parseTime(txt, base) {
  const t = String(txt).trim(); if (!t) return null;
  let m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) { let h = Number(m[1]); const mi = Number(m[2]), s = Number(m[3] || 0); if (mi > 59 || s > 59 || h > 29) return NaN; if (h < 4) h += 24; return h * 3600 + mi * 60 + s; }
  m = t.match(/^(\d{1,2})$/); // только минуты в часе исходной отметки, секунды сохраняются
  if (m && base != null) { const mi = Number(m[1]); if (mi > 59) return NaN; return Math.floor(base / 3600) * 3600 + mi * 60 + (base % 60); }
  return NaN;
}
const ORDER = { I: STATIONS.filter((s) => s.id !== 'bot'), II: [...STATIONS].reverse().filter((s) => s.id !== 'kos') };
export function AdminScheduleEdit({ id }) {
  const { user } = useApp();
  const r = useAsync(() => api(`/api/metro/admin/schedule/${id}/edit`), [id]);
  const [day, setDay] = useState('weekday'), [track, setTrack] = useState('I'), [st, setSt] = useState('kos');
  const [cell, setCell] = useState(null), [txt, setTxt] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const list = r.data?.data?.days?.[day]?.[track]?.[st] || [];
  const hours = useMemo(() => { const g = {}; for (const x of list) (g[Math.floor(x / 3600)] ||= []).push(x); return Object.entries(g); }, [list]);
  if (!user.is_owner) return <div class="container"><Header title="Правка отправлений" back="/admin/metro/schedule" /><ErrorBox error={new Error('Только главный администратор')} /></div>;
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Правка отправлений" back="/admin/metro/schedule" /><ErrorBox error={r.error} /></div>;
  const v = r.data, draft = v.status === 'draft';
  const save = async (old, value) => {
    if (Number.isNaN(value)) { toast('Время: ЧЧ:ММ, ЧЧ:ММ:СС или только минуты', 'err'); return; }
    setBusy(true);
    try { const res = await api(`/api/metro/admin/schedule/${id}/cell`, { method: 'PUT', body: { day, track, station: st, old, value, note } }); toast(res.check.ok ? 'Сохранено · проверка пройдена' : `Сохранено · ошибок проверки: ${res.check.counts.errors}`, res.check.ok ? 'ok' : 'err'); setCell(null); setNote(''); r.reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const pick = (x) => { setCell(x); setTxt(hms(x)); };
  const chk = v.check;
  const mark = new Set([...chk.errors, ...chk.warnings].filter((e) => e.day === day && e.track === track && e.station === st).map((e) => e.sec));
  return (<div class="container wide sched-edit">
    <Header title={`Правка отправлений · #${v.id}`} back="/admin/metro/schedule" />
    <Card><b>{v.title}</b> <span class="badge">{draft ? 'черновик' : v.status}</span>
      <p class="small muted">Изменения видны пользователям только после публикации. Перед публикацией проверяется согласованность с соседними станциями: порядок времени и перегон (отправление − отправление предыдущей станции − стоянка). Номер поезда и маршрут при правке отправления с конечной сохраняются.</p>
      <div class={`sched-check ${chk.ok ? 'ok' : 'bad'}`}>{chk.ok ? '✓ Проверка пройдена' : `✗ Ошибок: ${chk.counts.errors}`}{chk.counts.warnings ? ` · предупреждений: ${chk.counts.warnings}` : ''}</div>
      {(chk.errors.length > 0 || chk.warnings.length > 0) && <details><summary class="small">Список</summary><ul class="small">{chk.errors.map((e, i) => <li key={'e' + i} class="err-text">{DAY_TYPES[e.day]}: {e.text}</li>)}{chk.warnings.map((e, i) => <li key={'w' + i}>{DAY_TYPES[e.day]}: {e.text}</li>)}</ul></details>}
      {draft && <div class="row wrap" style="gap:8px;margin-top:8px"><Btn disabled={!chk.ok || busy} onClick={async () => { if (!confirm('Опубликовать исправленную версию? Прежняя уйдёт в архив, к ней можно вернуться.')) return; try { await api(`/api/metro/admin/schedule/${id}/publish`, { method: 'POST' }); toast('Опубликовано'); navigate('/admin/metro/schedule'); } catch (e) { toast(e.message, 'err'); } }}>Опубликовать</Btn></div>}
    </Card>
    <Card>
      <div class="row wrap" style="gap:8px;align-items:flex-end">
        <Field label="Тип дня"><select value={day} onChange={(e) => setDay(e.target.value)}>{Object.entries(DAY_TYPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        <Field label="Путь"><select value={track} onChange={(e) => { const t = e.target.value; setTrack(t); if (!ORDER[t].some((s) => s.id === st)) setSt(ORDER[t][0].id); }}><option value="I">I · к Ботанической</option><option value="II">II · к Пр. Космонавтов</option></select></Field>
        <Field label="Станция"><select value={st} onChange={(e) => setSt(e.target.value)}>{ORDER[track].map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      </div>
      <p class="small muted">Нажмите на время, чтобы изменить. Можно ввести только минуты («15») — час и секунды сохранятся, или полное «12:15:30». После полуночи — «00:10».</p>
      <div class="sched-edit-grid">{hours.map(([h, xs]) => <div class="row wrap seg" key={h}><b class="seg-h">{pad(h % 24)}</b>{xs.map((x) => <button key={x} class={`cellbtn ${mark.has(x) ? 'warn' : ''} ${cell === x ? 'on' : ''}`} disabled={!draft} onClick={() => pick(x)} title={hms(x)}>{pad(Math.floor(x / 60) % 60)}<small>:{pad(x % 60)}</small></button>)}</div>)}</div>
      {draft && cell != null && <div class="row wrap" style="gap:8px;align-items:flex-end;margin-top:8px">
        <Field label={`Было ${hms(cell)} — стало`}><input value={txt} onInput={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save(cell, parseTime(txt, cell))} style="width:120px" autoFocus /></Field>
        <Field label="Основание (необязательно)"><input value={note} onInput={(e) => setNote(e.target.value)} placeholder="например: по ГПД" /></Field>
        <Btn disabled={busy} onClick={() => save(cell, parseTime(txt, cell))}>Сохранить</Btn>
        <Btn kind="ghost" disabled={busy} onClick={() => confirm(`Удалить отправление ${hms(cell)}?`) && save(cell, null)}>Удалить</Btn>
        <Btn kind="ghost" onClick={() => setCell(null)}>Отмена</Btn></div>}
      {draft && cell == null && <div class="row" style="gap:8px;margin-top:8px"><Btn kind="secondary" onClick={() => { const t = prompt('Новое отправление (ЧЧ:ММ:СС)'); if (t) save(null, parseTime(t, null)); }}>+ Добавить отправление</Btn></div>}
    </Card>
    <Card><h3>История правок</h3>{v.edits.length ? <ul class="small">{v.edits.map((e) => <li key={e.id}>{e.created_at.slice(0, 16).replace('T', ' ')} UTC · {e.author || '—'} · {DAY_TYPES[e.day]} · {e.track} · {STATIONS.find((s) => s.id === e.station)?.name}: {e.old_sec != null ? hms(e.old_sec) : '—'} → {e.new_sec != null ? hms(e.new_sec) : 'удалено'}{e.note ? ` (${e.note})` : ''}</li>)}</ul> : <p class="small muted">Правок пока нет.</p>}</Card>
  </div>);
}
