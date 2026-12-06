import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { Btn, Field, toast } from '../ui.jsx';
import { CUT_TYPES, absenceCuts, applyCut, periodsOf, periodLabel, quarterKey } from './absence-norm.js';

export function cutsFor(entries, cal, ym) {
  const all = absenceCuts(entries, cal);
  const month = all.byMonth[ym] || { hours: 0, days: 0, items: [], byType: {} };
  const q = all.byQuarter[quarterKey(ym)] || { hours: 0 };
  return { all, month, quarterHours: q.hours, periods: periodsOf(month.items) };
}

export function AbsenceNormNote({ officialMonth, officialQuarter, monthCut, quarterCut, tabel, quarterTabel, periods }) {
  const M = applyCut(officialMonth, monthCut), Q = officialQuarter != null ? applyCut(officialQuarter, quarterCut) : null;
  const leftM = M.final != null && tabel != null ? Math.round((M.final - tabel) * 1000) / 1000 : null;
  const leftQ = Q?.final != null && quarterTabel != null ? Math.round((Q.final - quarterTabel) * 1000) / 1000 : null;
  return (
    <div class="absence-norm small">
      {M.official != null && <div>Норма месяца: <b>{M.official} ч</b>{M.cut ? <> − вычет <b>{M.cut} ч</b> = <b>{M.final} ч</b></> : null}</div>}
      {Q && <div>Норма квартала: <b>{Q.official} ч</b>{Q.cut ? <> − вычет <b>{Q.cut} ч</b> = <b>{Q.final} ч</b></> : null}</div>}
      {periods?.length > 0 && <ul style="margin:4px 0">{periods.map((p, i) => <li key={i}>{periodLabel(p)}{p.days ? ` (${p.days} будн.)` : ''}</li>)}</ul>}
      {leftM != null && <div>Осталось отработать в месяце: <b>{leftM} ч</b></div>}
      {leftQ != null && <div>Осталось отработать в квартале: <b>{leftQ} ч</b></div>}
    </div>
  );
}

export function AbsenceEditor({ ym, uid, entries = [], onSaved, disabled }) {
  const [type, setType] = useState('sick'), [title, setTitle] = useState(''), [from, setFrom] = useState(ym + '-01'), [to, setTo] = useState(ym + '-01'), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api('/api/metro/work/shifts/range' + (uid ? '?user_id=' + uid : ''), { method: 'PUT', body: { from, to: to || from, type, title } });
      toast(`Отмечено дней: ${r.saved.length}${r.same.length ? ` · без изменений: ${r.same.length}` : ''}${r.kept.length ? ` · смены оставлены: ${r.kept.length}` : ''}`);
      onSaved?.(r);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <fieldset class="lockset" disabled={disabled} style="margin-top:8px">
      <div class="row wrap" style="gap:8px;align-items:flex-end">
        <Field label="Вид отсутствия"><select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(CUT_TYPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        {type === 'other' && <Field label="Название"><input value={title} maxLength={80} onInput={(e) => setTitle(e.target.value)} /></Field>}
        <Field label="С даты"><input type="date" value={from} onInput={(e) => setFrom(e.target.value)} /></Field>
        <Field label="По дату"><input type="date" value={to} min={from} onInput={(e) => setTo(e.target.value)} /></Field>
        <Btn kind="secondary" disabled={busy || (type === 'other' && !title.trim())} onClick={save}>Отметить период</Btn>
      </div>
      <p class="small muted" style="margin:6px 0 0">За каждый будний день из нормы месяца и квартала вычитается 8 часов (в предпраздничный сокращённый — 7). Выходные и праздники норму не меняют. Оклад и надбавки за эти дни не начисляются; отпуск и больничный по среднему по-прежнему вводятся вручную.</p>
    </fieldset>
  );
}
