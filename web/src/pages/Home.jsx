import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../app.jsx';
import { api } from '../api.js';
import { navigate, Card, Empty, Icon, iconTone, callName, fmtDate, useAsync } from '../ui.jsx';

// Главному администратору: заметное напоминание о людях, которые не помнят пароль
function OwnerResetNotice() {
  const r = useAsync(() => api('/api/admin/password-requests/count'), []);
  const n = r.data?.open || 0;
  return n ? <Card class="warn">Запросов на восстановление: <b>{n}</b>. <a href="#/admin/password-requests">Открыть заявки</a>.</Card> : null;
}
import { wallFor, VideoWall } from '../lib/look.jsx';

export const HOME_DEFAULT = {
  title: 'Личный кабинет', creator: 'Автор личного кабинета — Никита Зиновьев', city: 'Екатеринбург',
  links: [{ id: 'tg', label: 'Telegram', url: '', visible: true }, { id: 'vk', label: 'ВКонтакте', url: '', visible: true }],
  widgets: { pos: 'top', items: [{ id: 'clock', on: true }, { id: 'weather', on: true }, { id: 'news', on: false, url: '' }, { id: 'video', on: false, title: 'Екатеринбург' }] },
};
export const homeCfg = (settings) => { const h = settings.home || {}; return { ...HOME_DEFAULT, ...h, links: h.links?.length ? h.links : HOME_DEFAULT.links, widgets: { ...HOME_DEFAULT.widgets, ...(h.widgets || {}), items: h.widgets?.items?.length ? h.widgets.items : HOME_DEFAULT.widgets.items } }; };
const ekbNow = () => new Date();
const ekbYear = () => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Yekaterinburg', year: 'numeric' }).format(ekbNow());

function ClockW() {
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(i); }, []);
  const n = ekbNow();
  return (<div class="widget w-clock"><div class="w-label"><Icon name="clock" size={16} /> Екатеринбург</div>
    <div class="w-big">{new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Yekaterinburg', hour: '2-digit', minute: '2-digit' }).format(n)}</div>
    <div class="w-sub">{new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Yekaterinburg', weekday: 'long', day: 'numeric', month: 'long' }).format(n)}</div></div>);
}
function useExt(path) {
  const [d, setD] = useState(undefined);
  useEffect(() => { api(path).then(setD).catch(() => setD(null)); }, [path]);
  return d;
}
const ago = (iso) => (iso ? fmtDate(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
function WeatherW() {
  const r = useExt('/api/ext/weather');
  if (r === undefined) return <div class="widget w-weather"><div class="w-label"><Icon name="sun" size={16} /> Погода сегодня</div><div class="w-sub">Загрузка…</div></div>;
  const w = r?.data;
  if (!w) return null; // нет данных — блок скрывается, вход и разделы от него не зависят
  return (<div class="widget w-weather"><div class="w-label"><Icon name="sun" size={16} /> Погода сегодня</div>
    <div class="w-big">{Math.round(w.t)}°</div><div class="w-sub">{w.text} · ощущается как {Math.round(w.feels)}°</div>
    <div class="w-sub">Ветер {Math.round(w.wind)} м/с{w.precip ? ` · осадки ${w.precip} мм` : ' · без осадков'}</div>
    <div class="w-src">{r.stale ? 'Данные устарели · ' : ''}<a href={w.source_url} target="_blank" rel="noopener">{w.source}</a> · обновлено {ago(r.fetched_at)}</div></div>);
}
function NewsW() {
  const r = useExt('/api/ext/news');
  const items = r?.data?.items;
  if (!items?.length) return null;
  return (<div class="widget w-news"><div class="w-label"><Icon name="news" size={16} /> Новости</div>
    <ul>{items.slice(0, 4).map((x) => <li key={x.link}><a href={x.link} target="_blank" rel="noopener">{x.title}</a>{x.date && <span class="w-src"> · {fmtDate(x.date, { day: 'numeric', month: 'short' })}</span>}</li>)}</ul>
    <div class="w-src">{r.data.source}{r.stale ? ' · данные устарели' : ''} · обновлено {ago(r.fetched_at)}</div></div>);
}
function VideoW({ cfg }) {
  const url = cfg.url; // ссылка владельца или файл из медиатеки (media_id → url)
  const poster = cfg.poster_url;
  if (!url) return null;
  return (<div class="widget w-video"><div class="w-label"><Icon name="vid" size={16} /> {cfg.title || 'Екатеринбург'}</div>
    <video src={url} poster={poster} controls muted playsInline preload="none" /></div>);
}
const W = { clock: ClockW, weather: WeatherW, news: NewsW };
export function Widgets({ cfg, where }) {
  const items = cfg.widgets.items.filter((x) => x.on && W[x.id]);
  if (!items.length || (cfg.widgets.pos || 'top') !== where) return null;
  return <div class={`widgets widgets-${where}`}>{items.map((x) => { const C = W[x.id]; return <C key={x.id} cfg={x} />; })}</div>;
}

/** Одно актуальное действие (pdf4 «Главная»): повторить ошибки / место сбора / готовность позиции. Пустое — скрыто. */
function NextAction() {
  const [a, setA] = useState(null);
  useEffect(() => { api('/api/home/action').then((r) => setA(r.action)).catch(() => {}); }, []);
  if (!a) return null;
  return (<a class="next-action" href={'#' + a.link}><span class="na-icon toned" style={{ background: iconTone(a.icon || 'spark') }}><Icon name={a.icon || 'spark'} size={22} /></span><span class="na-text"><b>{a.title}</b>{a.sub && <span class="small">{a.sub}</span>}</span><span class="na-go">Открыть →</span></a>);
}

// Главная после входа (замечания 28.11, стр. 2): спокойный сплошной фон, приветствие по имени и крупные карточки только доступных
// разделов: одна — по центру, две — парой, три — равными колонками, на телефоне — друг под другом. Без фотографий.
const CARDS = {
  metro: { title: 'Метрополитен', icon: 'train', items: ['Инструкции', 'Тесты', 'Билеты'] },
  // ТЗ 06.12: футбол перенесён внутрь «Волонтёрства» (права раздела football те же)
  football: { title: 'Волонтёрство', icon: 'volunteer', items: ['Футбол', 'Хоккей', 'Баскетбол'], to: '/volunteer', fixedTitle: true },
  dark: { title: 'Проект Тьма', icon: 'flashlight', items: [], to: '/dark', fixedTitle: true, ownerOnly: true },
  admin: { title: 'Администрирование', icon: 'gear', items: ['Пользователи и доступ', 'Материалы и вопросы', 'Оформление'] },
};

export function Home() {
  const { user, settings } = useApp();
  const cfg = homeCfg(settings);
  const tiles = settings.tiles?.home || [];
  const [nodes, setNodes] = useState([]);
  useEffect(() => { api('/api/nodes/menu?parent=root').then((r) => setNodes(r.items)).catch(() => {}); }, []);
  const title = (id) => tiles.find((t) => t.id === id && t.title)?.title;
  const visible = (id) => tiles.find((t) => t.id === id)?.visible !== false;
  const ids = tiles.length ? [...tiles.map((t) => t.id), ...Object.keys(CARDS).filter((id) => !tiles.some((t) => t.id === id))] : Object.keys(CARDS);
  const order = ids.filter((id) => CARDS[id] && (CARDS[id].ownerOnly ? !!user.is_owner : (CARDS[id].open || user.sections.includes(id))) && visible(id));
  const links = cfg.links.filter((l) => l.visible !== false && /^https?:\/\//.test(l.url || ''));
  const video = cfg.widgets.items.find((x) => x.id === 'video' && x.on);
  const wall = wallFor(settings, 'home');
  return (
    <div class={`home ${wall ? 'has-wall' : ''}`}>
      {wall && <VideoWall wall={wall} />}
      <div class={`container home-wrap pos-${cfg.widgets.pos || 'top'}`}>
        <div class="home-head">
          <div class="home-brand">{settings.site?.title || cfg.title}</div>
          <div class="home-creator">{cfg.creator}</div>
          {links.length > 0 && <div class="home-links">{links.map((l) => <a key={l.id} class="soc" href={l.url} target="_blank" rel="noopener"><Icon name={l.id === 'vk' ? 'vk' : l.id === 'tg' ? 'telegram' : 'link'} size={18} /><span>{l.label}</span></a>)}</div>}
        </div>
        <h1 class="home-hello">Здравствуйте, {callName(user)}!</h1>
        {user.is_owner && <OwnerResetNotice />}
        {user.must_change_password && <Card class="warn">Вам выдан временный пароль. <a href="#/profile">Смените его в личном кабинете</a>.</Card>}
        <NextAction />
        <Widgets cfg={cfg} where="top" />
        <div class="home-main">
          <div class="home-main-cards">
            {order.length || nodes.length ? (
              <div class={`home-cards n${Math.min(order.length + nodes.length, 3)}`}>
                {order.map((id) => (
                  <button class="home-card" key={id} onClick={() => navigate(CARDS[id].to || '/' + id)}>
                    <span class="home-card-icon toned" style={{ background: iconTone(CARDS[id].icon) }}><Icon name={CARDS[id].icon} size={34} /></span>
                    <span class="home-card-title">{id === 'admin' || CARDS[id].fixedTitle ? CARDS[id].title : title(id) || CARDS[id].title}</span>
                    {CARDS[id].items.length > 0 && <ul>{CARDS[id].items.map((x) => <li key={x}>{x}</li>)}</ul>}
                    <span class="home-card-go">Открыть →</span>
                  </button>
                ))}
                {nodes.map((n) => (
                  <button class="home-card" key={n.id} onClick={() => navigate('/s/' + n.id)} style={n.accent ? { '--accent': n.accent } : null}>
                    <span class="home-card-icon toned" style={{ background: n.icon_bg || n.accent || iconTone(n.icon), color: n.icon_color || '#fff' }}>{n.image_url ? <img src={n.image_url} alt="" /> : <Icon name={n.icon || 'tb:folder'} size={String(n.icon || '').startsWith('train:') ? 54 : 34} />}</span>
                    <span class="home-card-title">{n.title}{n.status !== 'published' && <span class="badge badge-gray" style="margin-left:6px">черновик</span>}</span>
                    {(n.labels || []).length > 0 && <ul>{n.labels.map((x) => <li key={x.text}>{x.text}</li>)}</ul>}
                    <span class="home-card-go">Открыть →</span>
                  </button>
                ))}
              </div>
            ) : <Empty>Вам пока не открыт ни один раздел. Обратитесь к администратору.</Empty>}
          </div>
          <Widgets cfg={cfg} where="side" />
        </div>
        <Widgets cfg={cfg} where="bottom" />
        {video && <VideoW cfg={video} />}
        <div class="home-foot">{cfg.city || 'Екатеринбург'} · {ekbYear()}</div>
      </div>
    </div>
  );
}
