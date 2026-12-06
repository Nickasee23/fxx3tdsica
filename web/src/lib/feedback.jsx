// «Сообщить о неточности» (pdf4 п. 8; ТЗ 06.12 стр. 10): участник вводит только суть; страница, название места, версия
// материала, номер строки и контекст (для схемы — станция, путь, маршрут, поезд, версия графика, местное время) прикладываются
// автоматически. Выбор поля, предпросмотр, статусы «Новое / В работе / Исправлено». Ошибка отправки не стирает текст.
// В адрес не попадают суммы (только путь страницы без параметров). Автоматически ничего в материале не меняется.
import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { Icon, Modal, Btn, toast } from '../ui.jsx';
export const FB_STATUS = { new: 'Новое', work: 'В работе', done: 'Исправлено', rejected: 'Отклонено' };
const DRAFT = 'lk.fb.draft';
export function FeedbackButton({ kind, refId, version, context, fields, label = 'Сообщить о неточности', compact }) {
  const key = `${DRAFT}:${kind}:${refId ?? ''}`;
  const [open, setOpen] = useState(false), [text, setText] = useState(() => sessionStorage.getItem(key) || ''), [busy, setBusy] = useState(false);
  const [field, setField] = useState(''), [step, setStep] = useState('edit'), [mine, setMine] = useState(null);
  const place = context?.place || document.title;
  const page = location.hash.slice(1).split('?')[0];
  const setT = (v) => { setText(v); try { sessionStorage.setItem(key, v); } catch {} };
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/feedback', { method: 'POST', body: { kind, ref: String(refId ?? ''), version: version ?? null, page, context: { ...(context || {}), place, field: field || null, w: innerWidth, local_time: new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Yekaterinburg' }) }, text } });
      toast('Спасибо! Сообщение передано редактору'); setOpen(false); setT(''); setStep('edit'); setField('');
    } catch (e) { toast(`${e.message}. Текст сохранён — попробуйте ещё раз`, 'err'); setStep('edit'); } finally { setBusy(false); }
  };
  const next = () => { if (text.trim().length < 3) { toast('Опишите суть замечания', 'err'); return; } setStep('preview'); };
  const loadMine = async () => { try { setMine((await api('/api/feedback/mine')).items || []); } catch (e) { toast(e.message, 'err'); } };
  return (<>
    <button type="button" class={compact ? 'fb-btn compact' : 'fb-btn'} onClick={() => setOpen(true)} title={label} aria-label={label}><Icon name="msg" size={16} />{!compact && <span>{label}</span>}</button>
    {open && <Modal title={label} onClose={() => setOpen(false)}>
      <p class="small"><b>Место:</b> {place}</p>
      {step === 'edit' ? <>
        {fields && fields.length > 0 && <label class="small">Что неточно: <select value={field} onChange={(e) => setField(e.target.value)}><option value="">— выберите —</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>}
        <p class="small muted">Опишите суть: что не так и где. Страница, версия и номер строки приложатся сами.</p>
        <textarea rows={4} value={text} onInput={(e) => setT(e.target.value)} placeholder="Например: в карточке 35П последняя операция заканчивается в 00:23, а сдача указана в 00:22" />
        <div class="row wrap" style="justify-content:flex-end;gap:8px;margin-top:8px"><button type="button" class="link small" onClick={loadMine}>Мои сообщения</button><div class="grow" /><Btn kind="secondary" onClick={() => setOpen(false)}>Отмена</Btn><Btn onClick={next}>Далее</Btn></div>
      </> : <>
        <div class="card small"><div><b>Место:</b> {place}</div>{field && <div><b>Поле:</b> {field}</div>}{context && Object.entries(context).filter(([k, v]) => k !== 'place' && v != null && typeof v !== 'object').map(([k, v]) => <div key={k} class="muted">{k}: {String(v)}</div>)}<div style="margin-top:6px;white-space:pre-wrap">{text}</div></div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:8px"><Btn kind="secondary" onClick={() => setStep('edit')}>Изменить</Btn><Btn disabled={busy} onClick={send}>Отправить</Btn></div>
      </>}
      {mine && <div class="small" style="margin-top:8px"><b>Мои сообщения</b>{mine.length ? <ul>{mine.slice(0, 10).map((m) => <li key={m.id}>{FB_STATUS[m.status] || m.status} · {m.created_at.slice(0, 10)} · {m.text.slice(0, 80)}{m.resolution ? ` — ${m.resolution}` : ''}</li>)}</ul> : <p class="muted">Пока нет</p>}</div>}
    </Modal>}
  </>);
}
