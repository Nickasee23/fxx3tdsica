// ТЗ 06.12.2026: «Волонтёрство» (Футбол / Хоккей / Баскетбол), «Проект Тьма», пустые разделы метро,
// «О метрополитене» и «Охрана труда и первая помощь». Пустая страница = заголовок + возврат; плитка прав не даёт.
import { useMemo } from 'preact/hooks';
import { useApp, can } from '../app.jsx';
import { api } from '../api.js';
import { Tiles, Header, Card, Empty, Loading, ErrorBox, useAsync, navigate, Icon } from '../ui.jsx';
import { FeedbackButton } from '../lib/feedback.jsx';
import { STATIONS, expandSchedule } from '../lib/schedule-core.js';
import { METRO_EMPTY, tripRange } from '../lib/sections-core.js';
import { useTiles, useTile, openTile, usePageBody } from '../lib/registry.js';
import { Markdown } from '../ui.jsx';
export { METRO_EMPTY };

export function VolunteerHome() {
  const tiles = useTiles('volunteer'); // Футбол / Хоккей / Баскетбол и всё, что владелец добавил: единый реестр
  return (<div class="container">
    <Header title={useTile('home/football')?.title || 'Волонтёрство'} back="/" />
    <Tiles tiles={tiles} onOpen={openTile} />
  </div>);
}
/** Страница раздела: заголовок и текст из реестра (владелец пишет текст в админке «Плитки и разделы»); пока текста нет — «Раздел пока пуст» */
function EmptyPage({ tileId, title, back, empty = 'Раздел пока пуст.' }) {
  const t = useTile(tileId);
  const p = usePageBody(tileId);
  return (<div class="container"><Header title={t?.title || title} back={back} />
    {p === undefined ? <Loading /> : p?.body ? <Card><Markdown text={p.body} /></Card> : <Empty>{empty}</Empty>}</div>);
}
export const Hockey = () => <EmptyPage tileId="volunteer/hockey" title="Хоккей" back="/volunteer" />;
export const Basketball = () => <EmptyPage tileId="volunteer/basketball" title="Баскетбол" back="/volunteer" />;
// «Проект Тьма» пока виден только владельцу (главному администратору): плитка, маршрут и API (/api/dark) закрыты на сервере.
export function DarkProject() {
  const { user } = useApp();
  const r = useAsync(() => (user?.is_owner ? api('/api/dark') : Promise.resolve(null)), [user?.id]);
  if (!user?.is_owner) return <div class="container"><Header title="Страница не найдена" back="/" /><Empty>Такой страницы нет.</Empty></div>;
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Проект Тьма" back="/" /><ErrorBox error={r.error} /></div>;
  return <EmptyPage tileId="home/dark" title={r.data?.title || 'Проект Тьма'} back="/" />;
}

export function MetroEmptySection({ id }) {
  const t = METRO_EMPTY[id];
  if (!t) return <div class="container"><Header title="Раздел не найден" back="/metro" /></div>;
  return <EmptyPage tileId={`metro/section/${id}`} title={t} back="/metro" empty={id === 'soon' ? 'Скоро' : 'Раздел готовится'} />;
}

// ===== «О метрополитене» =====
export const ABOUT_DEFAULT = {
  title: 'Екатеринбургский метрополитен', lead: 'Одна линия: от «Проспекта Космонавтов» до «Ботанической».',
  length_km: 12.7, length_source: 'уточняется', stock: [{ series: '81-717 / 81-714', head: '81-717 (головной)', middle: '81-714 (промежуточный)', cars: 4, photo: '', caption: '' }],
  fleet: { trains: null, cars: null, date: '', source: '' },
};
const mmss = (s) => `${Math.floor(s / 60)} мин${s % 60 ? ` ${s % 60} с` : ''}`;
export function AboutMetro() {
  const r = useAsync(() => api('/api/metro/info/about'), []);
  const s = useAsync(() => api('/api/metro/schedule?enc=d1'), []);
  const aboutTile = useTile('metro/about');
  const a = { ...ABOUT_DEFAULT, ...(r.data?.value || {}) };
  const ranges = useMemo(() => tripRange(expandSchedule(s.data?.data)), [s.data]);
  if (r.loading) return <Loading />;
  return (<div class="container about-metro">
    <Header title={aboutTile?.title || 'О метрополитене'} back="/metro" right={<FeedbackButton kind="about" refId="about" compact context={{ place: 'Метрополитен → О метрополитене' }} />} />
    <Card>
      <h2>{a.title}</h2><p>{a.lead}</p>
      <div class="kpis">
        <div><b>{STATIONS.length}</b><span>станций</span></div>
        <div><b>{a.length_km ?? '—'}</b><span>км длина линии{a.length_source ? ` · источник: ${a.length_source}` : ''}</span></div>
      </div>
      <ol class="about-line">{STATIONS.map((x) => <li key={x.id}>{x.name}</li>)}</ol>
      <h3>Время в пути от конечной до конечной</h3>
      {ranges.length ? <ul>{ranges.map((x) => <li key={x.day + x.tr}>{x.tr === 'I' ? 'Пр. Космонавтов → Ботаническая' : 'Ботаническая → Пр. Космонавтов'} · {x.day === 'weekday' ? 'будни' : 'выходные'}: {x.min === x.max ? mmss(x.min) : `${mmss(x.min)} – ${mmss(x.max)}`}</li>)}</ul> : <p class="muted">Нет данных графика.</p>}
    </Card>
    <Card>
      <h2>Подвижной состав</h2>
      {(a.stock || []).map((x, i) => (<div class="stock" key={i}>
        {x.photo && <figure><img src={x.photo} alt={x.caption || x.series} loading="lazy" />{x.caption && <figcaption>{x.caption}</figcaption>}</figure>}
        <p><b>Серия:</b> {x.series || '—'}<br /><b>Головной вагон:</b> {x.head || '—'}<br /><b>Промежуточный вагон:</b> {x.middle || '—'}<br /><b>Вагонов в составе:</b> {x.cars ?? '—'}</p>
      </div>))}
      <p class="small">Всего составов: {a.fleet?.trains ?? '—'} · вагонов: {a.fleet?.cars ?? '—'}{a.fleet?.date ? ` · на ${a.fleet.date}` : ''}{a.fleet?.source ? ` · источник: ${a.fleet.source}` : ''}{a.fleet?.trains == null ? ' (число уточняется)' : ''}</p>
      <p class="small muted">Карточки редактирует администратор: Администрирование → Тексты и справочники → О метрополитене.</p>
    </Card>
  </div>);
}

// ===== «Охрана труда и первая помощь» =====
export const SAFETY_CATS = [['labor', 'Охрана труда', 'shield2'], ['electric', 'Электробезопасность', 'bulb'], ['firstaid', 'Первая помощь', 'heart']];
export function Safety({ cat }) {
  const r = useAsync(() => api('/api/metro/info/safety'), []);
  const stiles = useTiles('safety'), head = useTile('metro/safety');
  if (!cat) return (<div class="container"><Header title={head?.title || 'Охрана труда и первая помощь'} back="/metro" />
    <Tiles tiles={stiles} onOpen={openTile} /></div>);
  const c0 = SAFETY_CATS.find((x) => x[0] === cat), st = stiles.find((x) => x.key === cat);
  const c = c0 && [c0[0], st?.title || c0[1], c0[2]];
  if (!c) return <div class="container"><Header title="Раздел не найден" back="/metro/safety" /></div>;
  const items = (r.data?.value?.items || []).filter((x) => x.cat === cat);
  return (<div class="container"><Header title={c[1]} back="/metro/safety" />
    {r.loading ? <Loading /> : r.error ? <ErrorBox error={r.error} /> : items.length ? (
      <div class="list">{items.map((x, i) => (<Card key={i}><b>{x.title}</b><div class="small muted">{[x.edition, x.date].filter(Boolean).join(' · ')}</div>
        {x.url && <a href={x.url} target="_blank" rel="noopener">Открыть документ</a>} <FeedbackButton kind="safety" refId={`${cat}:${i}`} compact context={{ place: `Охрана труда → ${c[1]} → ${x.title}` }} /></Card>))}</div>
    ) : <Empty>Материалы пока не добавлены. Их добавляет администратор: Администрирование → Тексты и справочники → Охрана труда.</Empty>}
  </div>);
}
