// Отметки обучения: кабинет (галочка и дата), напоминания на главной, перечень в админке.
import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { Header, Card, Btn, Field, Loading, ErrorBox, toast, useAsync } from '../ui.jsx';
import { PERIODS, currentMark } from './training.js';

export function CabinetTraining({ uid }) {
  const q = uid ? `?user_id=${uid}` : '';
  const r = useAsync(() => api('/api/metro/work/training' + q), [uid]);
  const [busy, setBusy] = useState(false);
  if (r.loading) return <Card><Loading /></Card>;
  if (r.error) return <Card><ErrorBox error={r.error} /></Card>;
  const today = r.data.today, marks = r.data.marks || [], items = r.data.items || [];
  const save = async (item, done, date) => {
    setBusy(true);
    try { await api('/api/metro/work/training' + q, { method: 'PUT', body: { item_id: item.id, done, date } }); r.reload?.(); }
    catch (e) { toast(e.message || 'Не удалось сохранить'); }
    finally { setBusy(false); }
  };
  const groups = [['quarter', 'Раз в квартал'], ['month', 'Каждый месяц'], ['year', 'Раз в год']];
  return (
    <Card>
      <h3 style="margin-top:0">Обучение и отметки</h3>
      <p class="small muted">Галочку и дату ставите сами. Совещание проводят каждый месяц, но посетить его нужно хотя бы раз в квартал. Аварийные игры — раз в квартал, техучёба — каждый месяц, упражнения — раз в календарный год.</p>
      {groups.map(([period, label]) => {
        const list = items.filter((x) => x.period === period);
        if (!list.length) return null;
        return (
          <div key={period} style="margin-top:12px">
            <div class="small muted" style="margin-bottom:6px">{label}</div>
            {list.map((it) => {
              const m = currentMark(it, marks, today);
              return (
                <div class="row wrap" key={it.id} style="gap:8px;align-items:center;margin:6px 0">
                  <label class="row" style="gap:8px;flex:1;min-width:200px">
                    <input type="checkbox" disabled={busy} checked={!!m} onChange={(e) => save(it, e.target.checked, m?.date || today)} />
                    <span>{it.title}</span>
                  </label>
                  <input type="date" disabled={busy} value={m?.date || ''} onChange={(e) => { const d = e.target.value; if (d) save(it, true, d); }} />
                  <span class="small muted">{m ? `отмечено ${m.date.split('-').reverse().join('.')}` : 'не отмечено за этот период'}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </Card>
  );
}

export function TrainingReminders() {
  const r = useAsync(() => api('/api/metro/work/training/reminders').catch(() => ({ reminders: [] })), []);
  const list = r.data?.reminders || [];
  if (!list.length) return null;
  return (
    <Card class="note">
      <div style="font-weight:600;margin-bottom:4px">Напоминание об обучении</div>
      <ul style="margin:0;padding-left:18px">{list.map((x) => <li key={x.id || x.text}>{x.text}</li>)}</ul>
      <p class="small" style="margin:8px 0 0"><a href="#/metro/cabinet">Отметить в личном кабинете</a></p>
    </Card>
  );
}

export function AdminTraining() {
  const r = useAsync(() => api('/api/metro/admin/work/training'), []);
  const [ed, setEd] = useState({ title: '', period: 'year' });
  const [busy, setBusy] = useState(false);
  const patch = async (id, body) => {
    setBusy(true);
    try { await api('/api/metro/admin/work/training/' + id, { method: 'PUT', body }); r.reload?.(); }
    catch (e) { toast(e.message || 'Не удалось сохранить'); }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (!ed.title.trim()) return toast('Укажите название');
    setBusy(true);
    try { await api('/api/metro/admin/work/training', { method: 'POST', body: ed }); setEd({ title: '', period: ed.period }); r.reload?.(); toast('Добавлено'); }
    catch (e) { toast(e.message || 'Не удалось добавить'); }
    finally { setBusy(false); }
  };
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Обучение: перечень отметок" back="/admin" /><ErrorBox error={r.error} /></div>;
  return (
    <div class="container">
      <Header title="Обучение: перечень отметок" back="/admin" />
      <Card>
        <p class="small muted">Этот список видят машинисты в личном кабинете. Можно добавить пункт, переименовать, сменить период или скрыть. Скрытый пункт пропадает из кабинета, старые отметки сохраняются.</p>
        <table class="table">
          <thead><tr><th>Название</th><th>Период</th><th></th></tr></thead>
          <tbody>
            {(r.data.items || []).map((it) => (
              <tr key={it.id} style={it.hidden ? 'opacity:.5' : ''}>
                <td><input defaultValue={it.title} key={it.id + ':' + it.title} onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== it.title) patch(it.id, { title: t }); }} /></td>
                <td>
                  <select value={it.period} disabled={busy} onChange={(e) => patch(it.id, { period: e.target.value })}>
                    {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td>{it.hidden
                  ? <Btn kind="ghost" disabled={busy} onClick={() => patch(it.id, { hidden: 0 })}>Показать</Btn>
                  : <Btn kind="ghost" disabled={busy} onClick={() => patch(it.id, { hidden: 1 })}>Скрыть</Btn>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div class="row wrap" style="gap:8px;margin-top:12px;align-items:flex-end">
          <Field label="Новый пункт"><input value={ed.title} onInput={(e) => setEd({ ...ed, title: e.target.value })} placeholder="Название" /></Field>
          <Field label="Период">
            <select value={ed.period} onChange={(e) => setEd({ ...ed, period: e.target.value })}>
              {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Btn disabled={busy} onClick={add}>Добавить</Btn>
        </div>
      </Card>
    </div>
  );
}
