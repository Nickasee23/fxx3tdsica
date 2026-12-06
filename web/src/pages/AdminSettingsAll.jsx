// Администрирование → Тексты и справочники: то, что раньше нельзя было поменять из админки.
// Вкладки: где что редактируется (карта), футер, «О метрополитене», «Охрана труда», параметры расчёта (проценты и тариф), расширенные настройки.
// Рискованные настройки проверяются на сервере; у каждой есть история (10 версий) и откат.
import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Field, Loading, ErrorBox, Empty, ImagePicker, toast, useAsync, fmtDate, navigate } from '../ui.jsx';
import { PAY_PARAM_LIMITS, payParamsDefaults, SENIORITY_SCALE } from '../lib/payroll.js';

const TABS = [['map', 'Где что менять'], ['footer', 'Футер'], ['about', 'О метрополитене'], ['safety', 'Охрана труда'], ['pay', 'Параметры расчёта'], ['ai', 'ИИ-подсказки'], ['adv', 'Расширенные']];

export function AdminSettingsAll() {
  const { query } = useApp();
  const [tab, setTab] = useState(query.tab || 'map');
  return (
    <div class="container wide">
      <Header title="Тексты и справочники" back="/admin" />
      <div class="tabs scroll">{TABS.map(([k, t]) => <button key={k} class={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === 'map' && <EditMap go={setTab} />}
      {tab === 'footer' && <FooterEditor />}
      {tab === 'about' && <AboutEditor />}
      {tab === 'safety' && <SafetyEditor />}
      {tab === 'pay' && <PayParams />}
      {tab === 'ai' && <AiLimits />}
      {tab === 'adv' && <Advanced />}
    </div>
  );
}

// Единая карта: всё содержимое сайта и где оно меняется
const MAP = [
  ['Плитки, разделы, подписи, картинки, порядок, доступ', '/admin/registry'],
  ['Страницы разделов без содержимого (Хоккей, Баскетбол, 5 пустых разделов метро, «Проект Тьма»): текст страницы', '/admin/registry'],
  ['Название сайта, надписи входа, главная, виджеты, значок вкладки, видеообои', '/admin/site'],
  ['Заголовки страниц и все надписи (кнопки, подсказки, пустые состояния)', '/admin/site?tab=texts'],
  ['Футер сайта', 'tab:footer'], ['«О метрополитене»: линия, подвижной состав, фото', 'tab:about'], ['«Охрана труда и первая помощь»: материалы', 'tab:safety'],
  ['Тема, шрифт, цвета, фоны, блоки метро, фотобиблиотека', '/admin/design'], ['Праздничные темы', '/admin/holidays'], ['Музыка', '/admin/music'],
  ['Структура сайта: свои разделы и страницы с блоками (текст, файлы, видео, тесты)', '/admin/structure'], ['Файлы, фото, видео', '/admin/media'],
  ['Пользователи, роли и права доступа', '/admin/users'], ['Роли и права', '/admin/roles'],
  ['Инструкции, документы, темы и связи', '/admin/metro'], ['Тесты и вопросы', '/admin/metro/tests'], ['Повторение дня', '/admin/metro/repeat'],
  ['Смены, раскладки, переходы, разъяснения, «баранки»', '/admin/metro/shifts'], ['Правила зарплаты, табель', '/admin/metro/pay'], ['Параметры расчёта: тариф, проценты, шкала выслуги', 'tab:pay'],
  ['Праздничные и рабочие дни, нормы часов', '/admin/holidays'], ['Расписание: версии, правка отправлений, тип дня, депо', '/admin/metro/schedule'],
  ['Футбол: матчи, позиции, команды, лояльность, справочник', '/admin/football'], ['ИИ-помощник', '/admin/ai'], ['Поиск инструкций: синонимы', '/admin/metro/synonyms'],
  ['Лимиты ИИ-подсказок в сутки', 'tab:ai'], ['Прочие настройки (прогноз, повторение, вкладки футбола)', 'tab:adv'],
];
function EditMap({ go }) {
  return (<Card><p class="small muted">Здесь собрано, где что редактируется. Нажмите, чтобы открыть нужный редактор.</p>
    <div class="list">{MAP.map(([t, to]) => <button key={t} class="btn btn-ghost" style="justify-content:flex-start;text-align:left;white-space:normal" onClick={() => (to.startsWith('tab:') ? go(to.slice(4)) : navigate(to))}>{t} →</button>)}</div>
    <p class="small muted" style="margin-top:12px">Пока не меняется из админки: станции линии и схема (данные расписания, ими занимается отдельная работа), формулы расчёта зарплаты (только числа — во вкладке «Параметры расчёта»), пароли и ключи доступа (по соображениям безопасности).</p></Card>);
}

/** Общий загрузчик настройки: значение, сохранение, история с откатом */
function useSetting(key, def) {
  const { reloadSettings } = useApp();
  const r = useAsync(() => api('/api/admin/settings'), []);
  const [v, setV] = useState(null), [busy, setBusy] = useState(false);
  const cur = v ?? r.data?.[key] ?? def;
  const save = async () => { setBusy(true); try { await api(`/api/admin/settings/${key}`, { method: 'PUT', body: strip(cur) }); setV(null); await reloadSettings(); r.reload(); toast('Сохранено'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return { r, cur, set: setV, dirty: v !== null, save, busy, reload: r.reload, reloadSettings };
}
const strip = (o) => JSON.parse(JSON.stringify(o, (k, x) => (/_url$/.test(k) && k !== 'url' ? undefined : x)));
const SaveBar = ({ s }) => <div class="row" style="gap:8px;margin-top:10px"><Btn disabled={!s.dirty || s.busy} onClick={s.save}>{s.busy ? 'Сохраняю…' : 'Сохранить и опубликовать'}</Btn>{s.dirty && <span class="small muted">Есть несохранённые изменения</span>}</div>;

function History({ keyName, onRestored }) {
  const h = useAsync(() => api(`/api/admin/settings/${keyName}/history`), [keyName]);
  const { reloadSettings } = useApp();
  if (h.loading) return null;
  return (<details style="margin-top:10px"><summary class="small">История версий ({h.data?.items?.length || 0})</summary>
    {(h.data?.items || []).map((x) => <div class="row" key={x.id} style="gap:8px;padding:4px 0"><span class="grow small">{fmtDate(x.saved_at)} · {x.saved_by_name || '—'} · {Math.round(x.size / 102.4) / 10} КБ</span>
      <Btn kind="secondary" onClick={async () => { if (!confirm('Вернуть эту версию настройки?')) return; try { await api(`/api/admin/settings/${keyName}/restore/${x.id}`, { method: 'POST' }); await reloadSettings(); h.reload(); onRestored?.(); toast('Версия возвращена'); } catch (e) { toast(e.message, 'err'); } }}>Вернуть</Btn></div>)}
    {!h.data?.items?.length && <p class="small muted">Прежних версий пока нет.</p>}</details>);
}

function FooterEditor() {
  const s = useSetting('footer', { text: '', links: [] }), F = { text: '', links: [], ...s.cur };
  if (s.r.loading) return <Loading />;
  if (s.r.error) return <ErrorBox error={s.r.error} />;
  const upd = (p) => s.set({ ...F, ...p });
  return (<Card><p class="small muted">Строка внизу каждой страницы после входа (например, контакты или примечание). Пустой текст и нет ссылок — футер не показывается.</p>
    <Field label="Текст футера (до 400 знаков)"><textarea rows={3} maxLength={400} value={F.text} onInput={(e) => upd({ text: e.target.value })} /></Field>
    {F.links.map((l, i) => <div class="row wrap" key={i} style="gap:6px"><input placeholder="Подпись" value={l.label || ''} maxLength={40} onInput={(e) => upd({ links: F.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} /><input class="grow" placeholder="https://… или /metro/library" value={l.url || ''} onInput={(e) => upd({ links: F.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} /><button class="icon-btn" aria-label="Убрать" onClick={() => upd({ links: F.links.filter((_, j) => j !== i) })}>✕</button></div>)}
    {F.links.length < 6 && <Btn kind="ghost" onClick={() => upd({ links: [...F.links, { label: '', url: '' }] })}>+ Ссылка</Btn>}
    <SaveBar s={s} /><History keyName="footer" onRestored={s.reload} /></Card>);
}

function AboutEditor() {
  const s = useSetting('metro_about', {}), A = { title: 'Екатеринбургский метрополитен', lead: 'Одна линия: от «Проспекта Космонавтов» до «Ботанической».', length_km: 12.7, length_source: 'уточняется', stock: [], fleet: {}, ...s.cur };
  if (s.r.loading) return <Loading />;
  if (s.r.error) return <ErrorBox error={s.r.error} />;
  const upd = (p) => s.set({ ...A, ...p }), updS = (i, p) => upd({ stock: A.stock.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (<Card><p class="small muted">Страница «О метрополитене» (Метрополитен → «О метрополитене»). Станции и время в пути берутся из расписания автоматически.</p>
    <Field label="Заголовок"><input value={A.title} maxLength={200} onInput={(e) => upd({ title: e.target.value })} /></Field>
    <Field label="Вводный текст"><textarea rows={2} maxLength={1000} value={A.lead} onInput={(e) => upd({ lead: e.target.value })} /></Field>
    <div class="row wrap" style="gap:8px"><Field label="Длина линии, км"><input type="number" step="0.1" value={A.length_km ?? ''} onInput={(e) => upd({ length_km: e.target.value === '' ? null : Number(e.target.value) })} /></Field><Field label="Источник длины"><input value={A.length_source || ''} onInput={(e) => upd({ length_source: e.target.value })} /></Field></div>
    <h3>Подвижной состав</h3>
    {A.stock.map((x, i) => <div class="tile-edit" key={i}>
      <div class="row wrap" style="gap:8px"><Field label="Серия"><input value={x.series || ''} onInput={(e) => updS(i, { series: e.target.value })} /></Field><Field label="Головной вагон"><input value={x.head || ''} onInput={(e) => updS(i, { head: e.target.value })} /></Field><Field label="Промежуточный вагон"><input value={x.middle || ''} onInput={(e) => updS(i, { middle: e.target.value })} /></Field><Field label="Вагонов в составе"><input type="number" value={x.cars ?? ''} onInput={(e) => updS(i, { cars: e.target.value === '' ? null : Number(e.target.value) })} /></Field></div>
      <Field label="Подпись к фото"><input value={x.caption || ''} onInput={(e) => updS(i, { caption: e.target.value })} /></Field>
      <ImagePicker section="tiles" label="Фото серии (сжимается при загрузке)" value={x.photo_media_id || null} onChange={(id) => updS(i, { photo_media_id: id })} />
      <Btn kind="ghost" onClick={() => upd({ stock: A.stock.filter((_, j) => j !== i) })}>Убрать серию</Btn></div>)}
    {A.stock.length < 12 && <Btn kind="ghost" onClick={() => upd({ stock: [...A.stock, { series: '', head: '', middle: '', cars: null }] })}>+ Серия</Btn>}
    <h3>Парк</h3>
    <div class="row wrap" style="gap:8px">{[['trains', 'Всего составов', 'number'], ['cars', 'Всего вагонов', 'number'], ['date', 'На дату', 'text'], ['source', 'Источник', 'text']].map(([k, t, ty]) => <Field key={k} label={t}><input type={ty} value={A.fleet?.[k] ?? ''} onInput={(e) => upd({ fleet: { ...A.fleet, [k]: ty === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value } })} /></Field>)}</div>
    <SaveBar s={s} /><History keyName="metro_about" onRestored={s.reload} /></Card>);
}

const CATS = [['labor', 'Охрана труда'], ['electric', 'Электробезопасность'], ['firstaid', 'Первая помощь']];
function SafetyEditor() {
  const s = useSetting('metro_safety', { items: [] }), items = s.cur.items || [];
  if (s.r.loading) return <Loading />;
  if (s.r.error) return <ErrorBox error={s.r.error} />;
  const upd = (list) => s.set({ ...s.cur, items: list }), updI = (i, p) => upd(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (<Card><p class="small muted">Материалы раздела «Охрана труда и первая помощь»: название, редакция, дата, ссылка на документ. Роли — коды через запятую (пусто — всем).</p>
    {items.map((x, i) => <div class="tile-edit" key={i}><div class="row wrap" style="gap:6px">
      <select value={x.cat} onChange={(e) => updI(i, { cat: e.target.value })}>{CATS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <input class="grow" placeholder="Название документа" value={x.title || ''} maxLength={200} onInput={(e) => updI(i, { title: e.target.value })} />
      <input placeholder="Редакция" style="width:120px" value={x.edition || ''} onInput={(e) => updI(i, { edition: e.target.value })} />
      <input placeholder="Дата" style="width:120px" value={x.date || ''} onInput={(e) => updI(i, { date: e.target.value })} /></div>
      <div class="row wrap" style="gap:6px"><input class="grow" placeholder="Ссылка https://… на документ" value={x.url || ''} onInput={(e) => updI(i, { url: e.target.value })} /><input placeholder="Роли (коды через запятую)" value={(x.roles || []).join(',')} onInput={(e) => updI(i, { roles: e.target.value.split(',').map((r) => r.trim()).filter(Boolean) })} /><button class="icon-btn" aria-label="Удалить" onClick={() => upd(items.filter((_, j) => j !== i))}>✕</button></div></div>)}
    {!items.length && <Empty>Материалов пока нет.</Empty>}
    <Btn kind="ghost" onClick={() => upd([...items, { cat: 'labor', title: '', edition: '', date: '', url: '' }])}>+ Материал</Btn>
    <SaveBar s={s} /><History keyName="metro_safety" onRestored={s.reload} /></Card>);
}

const PAY_LABELS = { tariff: 'Тариф (оклад) по умолчанию, ₽', k: 'Множитель 1,12 (в указанных видах)', night_pct: 'Ночные, %', evening_pct: 'Вечерние, %', split_pct: 'Разделённая смена, %', harm_pct: 'Вредность, %', bonus_pct: 'Премия, %', district_pct: 'Районный коэффициент, %', ndfl_pct: 'НДФЛ, %', ndfl_high_pct: 'НДФЛ свыше порога, %', union_pct: 'Профсоюзный взнос, %' };
function PayParams() {
  const { user } = useApp();
  const s = useSetting('pay_params', {}), P = { ...payParamsDefaults(), ...s.cur, class_pct: { ...payParamsDefaults().class_pct, ...(s.cur.class_pct || {}) } };
  if (s.r.loading) return <Loading />;
  if (s.r.error) return <ErrorBox error={s.r.error} />;
  if (!user.is_owner) return <Card><p>Параметры расчёта зарплаты меняет только главный администратор.</p></Card>;
  const upd = (p) => s.set({ ...P, ...p }), def = payParamsDefaults();
  return (<Card><p class="small muted">Только числа. Формулы расчёта не меняются: пока значения такие же, как по умолчанию, расчёт до копейки прежний. Новые значения действуют на открытые месяцы; закрытые месяцы хранятся по правилам на момент закрытия. Тариф конкретного человека задаётся в его профиле расчёта.</p>
    <div class="row wrap" style="gap:8px">{Object.keys(PAY_PARAM_LIMITS).map((k) => <Field key={k} label={PAY_LABELS[k] || k} hint={`${PAY_PARAM_LIMITS[k][0]}–${PAY_PARAM_LIMITS[k][1]} · по умолчанию ${def[k]}`}><input type="number" step="any" value={P[k]} onInput={(e) => upd({ [k]: e.target.value === '' ? def[k] : Number(e.target.value) })} /></Field>)}</div>
    <h3>Класс квалификации, %</h3>
    <div class="row wrap" style="gap:8px">{[3, 2, 1].map((c) => <Field key={c} label={`${c} класс`} hint={`по умолчанию ${def.class_pct[c]}`}><input type="number" step="any" value={P.class_pct[c]} onInput={(e) => upd({ class_pct: { ...P.class_pct, [c]: e.target.value === '' ? def.class_pct[c] : Number(e.target.value) } })} /></Field>)}</div>
    <h3>Шкала выслуги, %</h3>
    <div class="row wrap" style="gap:8px">{SENIORITY_SCALE.map((row, i) => <Field key={row.from} label={row.label} hint={`по умолчанию ${def.seniority_pct[i]}`}><input type="number" step="any" value={P.seniority_pct[i]} onInput={(e) => upd({ seniority_pct: P.seniority_pct.map((x, j) => (j === i ? (e.target.value === '' ? def.seniority_pct[i] : Number(e.target.value)) : x)) })} /></Field>)}</div>
    <div class="row" style="gap:8px;margin-top:8px"><Btn kind="ghost" onClick={() => s.set(def)}>Подставить значения по умолчанию</Btn></div>
    <SaveBar s={s} /><History keyName="pay_params" onRestored={s.reload} /></Card>);
}

function AiLimits() {
  const s = useSetting('ai_limits', {}), L = { hint_daily: 30, ocr_daily: 12, ...s.cur };
  if (s.r.loading) return <Loading />;
  if (s.r.error) return <ErrorBox error={s.r.error} />;
  const upd = (k, v) => s.set({ ...L, [k]: Math.max(0, Math.min(1000, Math.round(Number(v) || 0))) });
  return (<Card><p class="small muted">Сколько раз в сутки один человек может обратиться к ИИ. Нужно, чтобы не выйти за бесплатный лимит Cloudflare Workers AI. 0 — отключить. Какая модель используется, задаётся в коде воркера (переменная AI_MODEL), а не здесь.</p>
    <div class="row wrap" style="gap:8px"><Field label="Подсказки к сверке расчётного листка, в сутки" hint="по умолчанию 30"><input type="number" min="0" max="1000" value={L.hint_daily} onInput={(e) => upd('hint_daily', e.target.value)} /></Field>
      <Field label="Распознавание фото листка, в сутки" hint="по умолчанию 12"><input type="number" min="0" max="1000" value={L.ocr_daily} onInput={(e) => upd('ocr_daily', e.target.value)} /></Field></div>
    <p class="small muted">Помощник по текстам (Администрирование → ИИ-помощник) настраивается на его странице.</p>
    <SaveBar s={s} /><History keyName="ai_limits" onRestored={s.reload} /></Card>);
}

const ADV = [['review', 'Повторение дня: период, число вопросов, роли'], ['forecast', 'Футбол: прогноз (команда, лига, режим)'], ['fb_tabs', 'Футбол: вкладки'], ['search', 'Поиск: настройки'], ['nav', 'Навигация'], ['shift_types', 'Типы смен']];
function Advanced() {
  const [key, setKey] = useState('review');
  const r = useAsync(() => api('/api/admin/settings'), []);
  const [text, setText] = useState(null), [busy, setBusy] = useState(false);
  const { reloadSettings } = useApp();
  if (r.loading) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} />;
  const cur = JSON.stringify(r.data?.[key] ?? {}, null, 2), val = text ?? cur;
  let parsed = null, perr = null; try { parsed = JSON.parse(val); } catch (e) { perr = 'Не похоже на корректные данные: ' + e.message; }
  return (<Card><p class="small muted">Для редких настроек без отдельной страницы. Сервер проверяет значение; перед сохранением прежняя версия попадает в историю. Секреты (ключи, пароли) здесь хранить нельзя.</p>
    <Field label="Настройка"><select value={key} onChange={(e) => { setKey(e.target.value); setText(null); }}>{ADV.map(([k, t]) => <option key={k} value={k}>{t} ({k})</option>)}</select></Field>
    <textarea class="mono" rows={14} value={val} onInput={(e) => setText(e.target.value)} style="width:100%" spellcheck={false} />
    {perr && <p class="small warn-text">{perr}</p>}
    <div class="row" style="gap:8px;margin-top:8px"><Btn disabled={busy || text === null || !!perr} onClick={async () => { setBusy(true); try { await api(`/api/admin/settings/${key}`, { method: 'PUT', body: parsed }); setText(null); await reloadSettings(); r.reload(); toast('Сохранено'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } }}>Сохранить</Btn>{text !== null && <Btn kind="ghost" onClick={() => setText(null)}>Отменить правку</Btn>}</div>
    <History keyName={key} onRestored={() => { setText(null); r.reload(); }} /></Card>);
}
