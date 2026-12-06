import { useState, useMemo, useEffect } from 'preact/hooks';
import { InstrFindBox } from './InstrSearch.jsx';
import { api, mediaUrl } from '../api.js';
import { useApp, can } from '../app.jsx';
import { NodeTiles } from './Nodes.jsx';
import { DocChangesStrip } from './DocChanges.jsx';
import { RepeatTeaser } from './RepeatTeaser.jsx';
import { TestCatalog } from '../lib/testcatalog.jsx';
import { FeedbackButton } from '../lib/feedback.jsx';
import { HolidayScene } from '../lib/holiday.jsx';
import { Tiles, navigate, Header, Card, Btn, Field, useAsync, Loading, ErrorBox, Empty, Markdown, Badge, StatusBadge, VideoPlayer, Icon, toast, Toc, ActiveFilters, DIFF, SectionBg } from '../ui.jsx';

// ===== Главная метро: крупные стеклянные плитки + блоки владельца (видео, аудио, факт) =====
// Новые плитки t22 добавляются к сохранённым владельцем (их порядок, подписи и видимость меняются в «Оформлении»)
export const METRO_NEW_TILES = [
  { id: 'shifts', title: 'Расчёт смен', icon: 'calendar', caption: 'Сколько и когда я работал' },
  { id: 'pay', title: 'Расчёт зарплаты', icon: 'cash', caption: 'Из чего сложилась сумма' },
  { id: 'explain', title: 'Разъяснения смен', icon: 'route', caption: 'План рабочего дня по коду' },
  { id: 'schedule', title: 'Схема и расписание', icon: 'train', caption: 'Поезда на линии и табло станций' },
  // ТЗ 06.12.2026: рабочие и пустые разделы (у каждого свой адрес; плитка сама по себе прав на данные коллег не даёт)
  { id: 'cabinet', title: 'Личный кабинет машиниста', icon: 'user', caption: 'Мои данные, статистика, квартал' },
  { id: 'extra', title: 'Дополнительная смена', icon: 'calendar', caption: 'Сколько добавит выход в выходной' },
  { id: 'about', title: 'О метрополитене', icon: 'info', caption: 'Линия, станции, подвижной состав' },
  { id: 'safety', title: 'Охрана труда и первая помощь', icon: 'shield2', caption: 'Материалы по категориям' },
  { id: 'section/dispatcher', title: 'Нарядчик', icon: 'list' },
  { id: 'section/union', title: 'Профсоюз', icon: 'users' },
  { id: 'section/senior', title: 'Старший машинист', icon: 'star' },
  { id: 'section/instructor', title: 'Машинист-инструктор', icon: 'book' },
  { id: 'section/contacts', title: 'Контакты и общение', icon: 'chat' },
];
export const metroTiles = (settings, user) => {
  const saved = settings.tiles?.metro || [];
  return [...saved, ...METRO_NEW_TILES.filter((t) => !saved.some((s) => s.id === t.id))];
};
export function MetroHome() {
  const { settings, user } = useApp();
  const site = settings.site || {};
  const blocks = (settings.metro_blocks || []).filter((b) => b.enabled !== false);
  return (
    <div class="section-page metro-home">
      <SectionBg url={settings.image_urls?.metro_bg} mobileUrl={settings.image_urls?.metro_bg_mobile} />
      <div class="container">
        <Header title="Метрополитен" back="/" />
        <HolidayScene settings={settings} section="metro" />
        <InstrFindBox />
        <RepeatTeaser />
        <Tiles tiles={metroTiles(settings, user)} layout={site.tile_layout || 'grid'} size={site.tile_size || 'l'} onOpen={(t) => navigate('/metro/' + t.id)} />
        <NodeTiles parent="metro" layout={site.tile_layout || 'grid'} size={site.tile_size || 'l'} />
        <DocChangesStrip />
        {blocks.length > 0 && <div class="blocks">{blocks.map((b) => <MetroBlock key={b.id} b={b} />)}</div>}
      </div>
    </div>
  );
}
export function MetroBlock({ b }) {
  const icon = { video: 'play', audio: 'volume', fact: 'bulb' }[b.kind] || 'info';
  return (
    <div class="block glass">
      <div class="block-head"><Icon name={icon} size={20} /><span class="block-topic">{b.topic || { video: 'Видео', audio: 'Аудио', fact: 'Факт' }[b.kind]}</span></div>
      {b.kind === 'video' && (b.media_url ? <video class="video" src={b.media_url} controls preload="none" playsInline /> : b.url ? <VideoPlayer video={{ external_url: b.url }} /> : null)}
      {b.kind === 'audio' && (b.media_url || b.url) && <audio class="block-audio" src={b.media_url || b.url} controls preload="none" />}
      {b.caption && <div class="block-caption">{b.caption}</div>}
      {b.text && <Markdown text={b.text} />}
      {b.source && <div class="block-src">Источник: {b.source}</div>}
    </div>
  );
}

// ===== Библиотека: ровная колонка кодов, на узком экране — карточка (код над названием); фильтры и «Сбросить» =====
const TYPES = [['lecture', 'Лекция'], ['summary', 'Конспект'], ['questions', 'Есть вопросы'], ['original', 'Есть оригинал']];
export function Library() {
  const { query } = useApp();
  const [q, setQ] = useState(query.q || ''), [topic, setTopic] = useState(query.topic || ''), [sub, setSub] = useState(query.sub || ''), [type, setType] = useState(query.type || ''), [eq, setEq] = useState(query.eq || '');
  const r = useAsync(() => api('/api/metro/documents'), []);
  const tree = r.data?.tree || [];
  const roots = tree.filter((t) => !t.parent_id), subs = tree.filter((t) => topic && t.parent_id === Number(topic));
  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (r.data?.items || []).filter((d) => {
      if (s && !`${d.code} ${d.title} ${d.topic || ''}`.toLowerCase().includes(s)) return false;
      if (sub) { if (!d.topic_ids.includes(Number(sub))) return false; }
      else if (topic) { const ids = [Number(topic), ...tree.filter((t) => t.parent_id === Number(topic)).map((t) => t.id)]; if (!d.topic_ids.some((x) => ids.includes(x)) && d.topic !== tree.find((t) => t.id === Number(topic))?.title) return false; }
      if (eq && d.equipment !== eq) return false;
      if (type === 'lecture' && !String(d.materials || '').includes('lecture')) return false;
      if (type === 'summary' && !String(d.materials || '').includes('summary')) return false;
      if (type === 'questions' && !d.question_count) return false;
      if (type === 'original' && !d.original_media_id) return false;
      return true;
    });
  }, [r.data, q, topic, sub, type, eq]);
  const reset = () => { setQ(''); setTopic(''); setSub(''); setType(''); setEq(''); };
  const tTitle = (id) => tree.find((t) => t.id === Number(id))?.title;
  const legacyTopics = !roots.length ? (r.data?.topics || []) : [];
  return (
    <div class="container wide">
      <Header title="Библиотека инструкций" back="/metro" />
      <div class="filters">
        <div class="search"><Icon name="search" size={18} /><input placeholder="Поиск по названию или обозначению" value={q} onInput={(e) => setQ(e.target.value)} /></div>
        {roots.length > 0 ? <select value={topic} onChange={(e) => { setTopic(e.target.value); setSub(''); }} aria-label="Тема"><option value="">Все темы</option>{roots.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
          : <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Тема"><option value="">Все темы</option>{legacyTopics.map((t) => <option key={t}>{t}</option>)}</select>}
        {subs.length > 0 && <select value={sub} onChange={(e) => setSub(e.target.value)} aria-label="Подтема"><option value="">Все подтемы</option>{subs.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Тип материала"><option value="">Любой тип</option>{TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        {(r.data?.equipment || []).length > 0 && <select value={eq} onChange={(e) => setEq(e.target.value)} aria-label="Оборудование"><option value="">Любое оборудование</option>{r.data.equipment.map((x) => <option key={x}>{x}</option>)}</select>}
      </div>
      <ActiveFilters onReset={reset} items={[
        { label: 'Поиск', value: q, clear: () => setQ('') }, { label: 'Тема', value: topic, text: tTitle(topic) || topic, clear: () => { setTopic(''); setSub(''); } },
        { label: 'Подтема', value: sub, text: tTitle(sub), clear: () => setSub('') }, { label: 'Тип', value: type, text: TYPES.find((x) => x[0] === type)?.[1], clear: () => setType('') }, { label: 'Оборудование', value: eq, clear: () => setEq('') }]} />
      {r.loading && !r.data ? <Loading /> : <ErrorBox error={r.error} />}
      {r.data && <p class="muted small">Найдено: {items.length}</p>}
      <div class="doc-table" role="list">
        {items.map((d) => (
          <a class="doc-row" role="listitem" href={`#/metro/doc/${d.id}`} key={d.id}>
            <span class="doc-code">{d.code}</span>
            <span class="doc-main"><b>{d.title}</b><span class="muted small">{[d.topic, d.equipment, d.edition].filter(Boolean).join(' · ')}</span></span>
            <span class="doc-meta">{String(d.materials || '').includes('lecture') && <Badge tone="blue">лекция</Badge>}{String(d.materials || '').includes('summary') && <Badge tone="gray">конспект</Badge>}<span class="muted small nowrap">{d.question_count} вопр.</span></span>
          </a>
        ))}
        {r.data && !items.length && <Empty>Документы не найдены. <button class="btn btn-ghost" onClick={reset}>Сбросить фильтры</button></Empty>}
      </div>
    </div>
  );
}

const KIND_RU = { document: 'Документ', video: 'Видео', memo: 'Памятка', ticket: 'Билет', lesson: 'Урок' };
const relHref = (r) => ({ document: `#/metro/doc/${r.item_id}`, video: `#/metro/video/${r.item_id}`, memo: `#/metro/memo/${r.item_id}`, ticket: `#/metro/ticket/${r.item_id}` }[r.kind] || '#/metro');

export function DocPage({ id }) {
  const { user, query } = useApp();
  const r = useAsync(() => api(`/api/metro/documents/${id}`), [id]);
  const [tab, setTab] = useState(query.tab || 'lecture');
  // переход к пункту лекции (?h=якорь): заголовок остаётся виден под верхней панелью (scroll-margin-top в стилях)
  useEffect(() => { if (r.data && query.h) setTimeout(() => document.getElementById(query.h.startsWith('h-') ? query.h : `h-${query.h}`)?.scrollIntoView({ block: 'start' }), 60); }, [r.data]);
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Документ" back="/metro/library" /><ErrorBox error={r.error} /></div>;
  const { document: d, lecture, summary, videos, memos, groups, question_count, relations = [] } = r.data;
  const start = async (kind, extra = {}) => { try { const a = await api('/api/tests/start', { method: 'POST', body: { kind, ...extra } }); navigate(`/attempt/${a.attempt_id}`); } catch (e) { toast(e.message, 'err'); } };
  const open = async (dl) => { try { const u = await mediaUrl(d.original_media_id); window.open(dl ? u + (u.includes('?') ? '&' : '?') + 'download=1' : u, '_blank'); } catch (e) { toast(e.message, 'err'); } };
  const text = tab === 'lecture' ? lecture?.content : summary?.content;
  const n = Math.min(20, question_count);
  return (
    <div class="container">
      <Header title={d.code} back="/metro/library" right={can(user, 'metro.edit') && <a class="btn btn-ghost" href={`#/admin/metro/doc/${d.id}`}>Редактировать</a>} />
      <Card>
        <h2 class="doc-title">{d.title}</h2>
        <p class="muted">{[d.topic, d.equipment, d.edition].filter(Boolean).join(' · ')} {d.status !== 'published' && <StatusBadge status={d.status} />}</p>
        {d.source_note && <p class="small muted">{d.source_note}</p>}
        <div class="row wrap">
          {d.original_media_id ? <><Btn kind="secondary" onClick={() => open(false)}>Оригинал (просмотр)</Btn><Btn kind="ghost" onClick={() => open(true)}><Icon name="download" size={18} /> Скачать оригинал</Btn></> : <Badge>Оригинал ещё не загружен</Badge>}
          <Btn onClick={() => start('doc', { doc_id: d.id, count: 20 })} disabled={!question_count}>Короткий тест ({n} вопр. · {n} мин)</Btn>
        </div>
      </Card>
      <div class="tabs">{[['lecture', 'Лекция'], ['summary', 'Конспект']].map(([k, t]) => <button key={k} class={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {text && <Toc md={text} />}
      <Card class="reading">{text ? <Markdown text={text} /> : <Empty>{tab === 'lecture' ? 'Лекция готовится' : 'Конспект готовится'}</Empty>}
        <FeedbackButton kind="lecture" refId={d.id} version={d.edition || null} context={{ title: `${d.code} ${d.title}`, tab }} /></Card>
      <TestCatalog docId={d.id} title="Тесты по документу" />
      {(videos.length > 0 || memos.length > 0 || groups.length > 0 || relations.length > 0) && <h3>Связанные материалы</h3>}
      <div class="related">
        {relations.map((x) => <a class="rel" key={`r${x.id}`} href={relHref(x)}><span class="badge badge-blue">{KIND_RU[x.kind]}</span> {x.title}</a>)}
        {memos.map((m) => <a class="rel" key={`m${m.id}`} href={`#/metro/memo/${m.id}`}><span class="badge badge-gray">Памятка</span> {m.title}</a>)}
        {videos.map((v) => <a class="rel" key={`v${v.id}`} href={`#/metro/video/${v.id}`}><span class="badge badge-gray">Видео</span> {v.title}</a>)}
        {groups.map((g) => <button class="rel" key={`g${g.id}`} onClick={() => start('group', { group_id: g.id, count: 30 })}><span class="badge badge-green">Тест</span> Групповой тест: {g.title}</button>)}
      </div>
    </div>
  );
}

export function Testing() {
  const docs = useAsync(() => api('/api/metro/documents'), []);
  const groups = useAsync(() => api('/api/metro/groups'), []);
  const [sel, setSel] = useState([]), [count, setCount] = useState(20), [diff, setDiff] = useState(''), [q, setQ] = useState('');
  const start = async (body) => { try { const a = await api('/api/tests/start', { method: 'POST', body: { count, difficulty: diff || undefined, ...body } }); navigate(`/attempt/${a.attempt_id}`); } catch (e) { toast(e.message, 'err'); } };
  const list = (docs.data?.items || []).filter((d) => !q || `${d.code} ${d.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div class="container">
      <Header title="Тестирование по материалам" back="/metro" />
      <Card>
        <p class="muted">Время на попытку: <b>сколько вопросов — столько минут</b> (например, 20 вопросов — 20 минут). Оставшееся время видно во время теста; ответы сохраняются автоматически и переживают перезагрузку страницы. Когда время выходит, сохранённые ответы засчитываются и попытка завершается.</p>
        <div class="row wrap">
          <Field label="Число вопросов"><input type="number" min="1" max="300" value={count} onInput={(e) => setCount(e.target.value)} style="width:110px" /></Field>
          <Field label="Сложность"><select value={diff} onChange={(e) => setDiff(e.target.value)}><option value="">Любая</option>{Object.entries(DIFF).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
          <div class="duration"><Icon name="clock" size={18} /> {Number(count) || 0} мин</div>
        </div>
        <Btn onClick={() => start({ kind: 'all' })}>Итоговый тест по всем материалам</Btn>
      </Card>
      <TestCatalog title="Готовые тесты" />
      {groups.data?.items.length > 0 && <><h3>Группы документов</h3><div class="row wrap">{groups.data.items.map((g) => <Btn kind="secondary" key={g.id} onClick={() => start({ kind: 'group', group_id: g.id })}>{g.title}</Btn>)}</div></>}
      <h3>Выбрать документы</h3>
      <div class="search"><Icon name="search" size={18} /><input placeholder="Найти документ" value={q} onInput={(e) => setQ(e.target.value)} /></div>
      {docs.loading ? <Loading /> : <ErrorBox error={docs.error} />}
      <div class="doc-table">
        {list.map((d) => (
          <label class="doc-row" key={d.id}>
            <span class="doc-code"><input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} /> {d.code}</span>
            <span class="doc-main">{d.title}</span>
            <span class="doc-meta"><span class="muted small nowrap">{d.question_count} вопр.</span><Btn kind="ghost" disabled={!d.question_count} onClick={(e) => { e.preventDefault(); start({ kind: 'doc', doc_id: d.id }); }}>Тест</Btn></span>
          </label>
        ))}
      </div>
      <div class="sticky-actions"><Btn disabled={!sel.length} onClick={() => start({ kind: 'docs', doc_ids: sel })}>Тест по выбранным ({sel.length}) · {Number(count) || 0} мин</Btn></div>
    </div>
  );
}
