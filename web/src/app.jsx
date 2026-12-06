import { createContext } from 'preact';
import { useEffect, useState, useContext } from 'preact/hooks';
import { api, setToken, getToken, setUnauthorizedHandler } from './api.js';
import { Icon, Toasts, navigate, Loading, ErrorBox, Avatar, useAsync } from './ui.jsx';
import { HolidayLayer } from './lib/holiday.jsx';
import { applyLook, applyFavicon } from './lib/look.jsx';
import { Login, Forgot, Reset } from './pages/Login.jsx';
import { Home } from './pages/Home.jsx';
import { SearchButton } from './lib/search.jsx';
import { MusicDock } from './lib/music.jsx';
import { legacyRedirect, routePath } from './lib/route-alias.js';
import { loadRegistry } from './lib/registry.js';
import { applyPayParams } from './lib/payroll.js';

export const Ctx = createContext(null);
// Название сайта — одна настройка (Админка → Сайт → Название и иконка: «Название сайта», settings.site.title). Здесь только запасное значение.
export const SITE_TITLE_DEFAULT = 'Личный кабинет';
export const useApp = () => useContext(Ctx);
export const can = (user, perm) => !!user && (user.perms.includes('*') || user.perms.includes(perm));

// Разделение сборки по маршрутам: вход и главная — в основном файле, остальные страницы (и вся админка) грузятся по требованию.
const chunks = {};
const lazy = (load, name) => function Lazy(props) {
  const key = load.toString();
  const [mod, setMod] = useState(chunks[key] || null), [err, setErr] = useState(null);
  useEffect(() => { if (!mod) load().then((m) => { chunks[key] = m; setMod(m); }, setErr); }, []);
  if (err) return <div class="container"><ErrorBox error={new Error('Не удалось загрузить страницу. Обновите страницу (возможно, сайт обновился).')} /></div>;
  if (!mod) return <Loading />;
  const C = mod[name];
  return <C {...props} />;
};
const metro = () => import('./pages/Metro.jsx');
const metro2 = () => import('./pages/MetroMore.jsx');
const prof = () => import('./pages/Profile.jsx');
const att = () => import('./pages/Attempt.jsx');
const fb = () => import('./pages/Football.jsx');
const rev = () => import('./pages/Review.jsx');
const core = () => import('./pages/AdminCore.jsx');
const am = () => import('./pages/AdminMetro.jsx');
const af = () => import('./pages/AdminFootball.jsx');
const ac = () => import('./pages/AdminContent.jsx');
const rep = () => import('./pages/Repeat.jsx');
const arep = () => import('./pages/AdminRepeat.jsx');
const ahol = () => import('./pages/AdminHolidays.jsx');
const asite = () => import('./pages/AdminSite.jsx');
const astr = () => import('./pages/AdminStructure.jsx');
const nodes = () => import('./pages/Nodes.jsx');
const mw = () => import('./pages/MetroWork.jsx');
const mpay = () => import('./pages/Payroll.jsx');
const mcab = () => import('./pages/MetroCabinet.jsx');
const sched = () => import('./pages/Schedule.jsx');
const isrch = () => import('./pages/InstrSearch.jsx');
const amusic = () => import('./pages/AdminMusic.jsx');
const amw = () => import('./pages/AdminMetroWork.jsx');
const atrn = () => import('./lib/training.jsx');
const mt = () => import('./pages/MetroTests.jsx');
const fbm = () => import('./pages/FootballMore.jsx');
const sect = () => import('./pages/Sections.jsx');
const sedit = () => import('./pages/AdminScheduleEdit.jsx');
const ahelp = () => import('./pages/AdminHelp.jsx');
const ares = () => import('./pages/AdminResets.jsx');
const areg = () => import('./pages/AdminRegistry.jsx');
const aset = () => import('./pages/AdminSettingsAll.jsx');
const cpage = () => import('./pages/CustomPage.jsx');
const L = (m, n) => { const C = lazy(m, n); C.load = m; return C; };

const ROUTES = [
  ['/', Home], ['/profile', L(prof, 'Profile')], ['/review', L(rev, 'ReviewPage')],
  ['/metro', L(metro, 'MetroHome')], ['/metro/repeat', L(rep, 'RepeatPage')], ['/metro/library', L(metro, 'Library')], ['/metro/doc/:id', L(metro, 'DocPage')], ['/metro/testing', L(metro, 'Testing')],
  ['/metro/tickets', L(metro2, 'Tickets')], ['/metro/ticket/:id', L(metro2, 'TicketPage')], ['/metro/ticket/:id/:mode', L(metro2, 'TicketPage')],
  ['/metro/videos', L(metro2, 'MetroVideos')], ['/metro/video/:id', L(metro2, 'VideoPage')], ['/metro/memos', L(metro2, 'Memos')], ['/metro/memo/:id', L(metro2, 'MemoPage')],
  ['/metro/shifts', L(mw, 'ShiftsPage')], ['/metro/pay', L(mpay, 'PayPage')], ['/metro/extra', L(mpay, 'ExtraPage')], ['/metro/cabinet', L(mcab, 'CabinetPage')], ['/metro/schedule', L(sched, 'SchedulePage')], ['/admin/metro/schedule', L(sched, 'AdminSchedule')], ['/admin/metro/schedule/edit/:id', L(sedit, 'AdminScheduleEdit')], ['/metro/find', L(isrch, 'InstrSearch')], ['/admin/metro/synonyms', L(isrch, 'AdminSynonyms')], ['/admin/music', L(amusic, 'AdminMusic')], ['/metro/pay-legacy', L(mw, 'PayPage')], ['/metro/explain', L(mw, 'ExplainList')], ['/metro/explain/:id', L(mw, 'ExplainPage')], ['/metro/changes', L(mw, 'ChangesPage')], ['/metro/changes/:id', L(mw, 'ChangesPage')],
  ['/metro/test/:id', L(mt, 'TestStart')], ['/admin/metro/tests', L(mt, 'AdminTests')], ['/admin/metro/test/:id', L(mt, 'AdminTestEditor')], ['/admin/feedback', L(mt, 'AdminFeedback')], ['/admin/help', L(ahelp, 'AdminHelp')],
  ['/attempt/:id', L(att, 'AttemptPage')],
  ['/volunteer', L(sect, 'VolunteerHome')], ['/volunteer/hockey', L(sect, 'Hockey')], ['/volunteer/basketball', L(sect, 'Basketball')], ['/dark', L(sect, 'DarkProject')],
  ['/metro/section/:id', L(sect, 'MetroEmptySection')], ['/metro/about', L(sect, 'AboutMetro')], ['/metro/safety', L(sect, 'Safety')], ['/metro/safety/:cat', L(sect, 'Safety')],
  ['/football', L(fb, 'FootballHome')], ['/football/loyalty', L(fbm, 'LoyaltyPage')], ['/football/matches', L(fbm, 'MatchesPage')], ['/football/leads', L(fbm, 'LeadsPage')], ['/football/match/:id', L(fb, 'MatchPage')], ['/football/match/:id/:tab', L(fb, 'MatchPage')],
  ['/football/match/:id/lesson/:item', L(fb, 'LessonPage')], ['/football/match/:id/video/:item', L(fb, 'FbVideoPage')],
  ['/admin', L(core, 'AdminHome')], ['/admin/users', L(core, 'AdminUsers')], ['/admin/password-requests', L(ares, 'AdminPasswordRequests')], ['/admin/roles', L(core, 'AdminRoles')], ['/admin/media', L(core, 'AdminMedia')], ['/admin/design', L(ac, 'AdminDesign')],
  ['/admin/metro', L(am, 'AdminMetro')], ['/admin/metro/doc/:id', L(am, 'AdminDoc')], ['/admin/questions/:section', L(am, 'AdminQuestions')], ['/admin/ai', L(ac, 'AdminAI')], ['/admin/results', L(am, 'AdminResults')],
  ['/admin/topics', L(ac, 'AdminTopics')], ['/admin/metro/repeat', L(arep, 'AdminRepeat')], ['/admin/metro/repeat/:id', L(arep, 'RepeatEditor')],
  ['/admin/holidays', L(ahol, 'AdminHolidays')], ['/admin/site', L(asite, 'AdminSite')], ['/admin/structure', L(astr, 'AdminStructure')], ['/admin/metro/shifts', L(amw, 'AdminShifts')], ['/admin/metro/pay', L(amw, 'AdminPay')], ['/admin/metro/training', L(atrn, 'AdminTraining')], ['/admin/metro/changes', L(amw, 'AdminChanges')], ['/s/:id', L(nodes, 'NodePage')], ['/holiday-demo', L(ahol, 'HolidayDemoTest')], ['/admin/memo/:id', L(ac, 'MemoEditor')],
  ['/admin/registry', L(areg, 'AdminRegistry')], ['/admin/settings-all', L(aset, 'AdminSettingsAll')], ['/p/:slug', L(cpage, 'CustomPage')],
  ['/admin/football', L(af, 'AdminFootball')], ['/admin/football/:tab', L(af, 'AdminFootball')],
];
const PUBLIC = [['/login', Login], ['/forgot', Forgot], ['/reset/:token', Reset]];

function match(routes, path) {
  for (const [pattern, C] of routes) {
    const pp = pattern.split('/'), xs = path.split('/');
    if (pp.length !== xs.length) continue;
    const params = {};
    if (pp.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = decodeURIComponent(xs[i])), true) : p === xs[i]))) return [C, params];
  }
  return null;
}

// ТЗ 06.12: футбол перенесён под «Волонтёрство». Старые адреса #/football/... заменяются на #/volunteer/football/... (те же записи и id).
const parseHash = () => {
  let h = location.hash.slice(1) || '/';
  const red = legacyRedirect(h);
  if (red) { h = red; try { history.replaceState(null, '', '#' + h); } catch {} }
  const [path, qs] = h.split('?');
  return { path: path.replace(/\/$/, '') || '/', query: Object.fromEntries(new URLSearchParams(qs || '')) };
};

// Ускорение первого экрана: файл нужной страницы и реестр плиток запрашиваются сразу, не дожидаясь ответа «кто я» (/api/auth/me).
// Сетевые запросы идут параллельно, а не друг за другом; если вход не выполнен — ответ просто не используется.
try { const first = match(ROUTES, parseHash().path); first?.[0].load?.().catch(() => {}); } catch { /* не критично */ }
const earlyRegistry = getToken() ? loadRegistry().catch(() => null) : null;

export function App() {
  const [route, setRoute] = useState(parseHash());
  const [user, setUser] = useState(undefined);
  const [rawSettings, setSettings] = useState(null);
  const [registry, setRegistry] = useState(null); // плитки и разделы (единый реестр), null — пока не загружен
  // черновик владельца для предпросмотра (?draft=1): виден только в этом браузере, пока не опубликован
  let settings = rawSettings;
  if (rawSettings && route.query.draft && user && can(user, 'admin.design')) { try { settings = { ...rawSettings, ...JSON.parse(localStorage.getItem('uc_draft') || '{}') }; } catch {} }
  if (rawSettings) applyPayParams(rawSettings.pay_params); // тариф и проценты из настроек владельца (пусто = как в коде)
  if (typeof window !== 'undefined') window.__ucSettings = settings; // надписи владельца для модулей без контекста

  const loadSettings = () => api('/api/settings').then(setSettings).catch(() => setSettings({ site: { title: SITE_TITLE_DEFAULT }, images: {}, image_urls: {}, tiles: {} }));
  useEffect(() => {
    let lastPath = parseHash().path;
    const on = () => { const r = parseHash(); setRoute(r); if (r.path !== lastPath && !location.hash.includes('#h-')) window.scrollTo(0, 0); lastPath = r.path; };
    addEventListener('hashchange', on);
    setUnauthorizedHandler(() => { setToken(null); setUser(null); navigate('/login'); });
    loadSettings();
    if (getToken()) api('/api/auth/me').then((r) => setUser(r.user)).catch(() => { setToken(null); setUser(null); });
    else setUser(null);
    return () => removeEventListener('hashchange', on);
  }, []);

  const reloadRegistry = () => loadRegistry().then(setRegistry).catch(() => {});
  useEffect(() => {
    if (!user) { setRegistry(null); return; }
    if (earlyRegistry && !window.__regEarlyUsed) { window.__regEarlyUsed = 1; earlyRegistry.then((t) => (t ? setRegistry(t) : reloadRegistry())); } else reloadRegistry();
  }, [user?.id]);
  useEffect(() => { if (settings) applyLook(user?.prefs || {}, settings.site || {}); }, [user?.prefs, settings]);
  useEffect(() => { if (settings) applyFavicon(settings); }, [settings?.favicon]);
  // Заголовок вкладки браузера — из той же настройки названия
  useEffect(() => { const t = settings?.site?.title || SITE_TITLE_DEFAULT; document.title = t; window.__siteTitle = t; }, [settings?.site?.title]);
  if (user === undefined || !rawSettings) return <Loading />;
  const ctx = { user, setUser, settings, setSettings, reloadSettings: () => { reloadRegistry(); return loadSettings(); }, registry, reloadRegistry, query: route.query, logout: async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} setToken(null); setUser(null); navigate('/login'); } };

  const pub = match(PUBLIC, route.path);
  if (!user) {
    const [C, params] = pub || [Login, {}];
    return <Ctx.Provider value={ctx}><HolidayLayer settings={settings} path={route.path} authed={false} /><div class="music-float"><MusicDock settings={settings} path={route.path} authed={false} /></div><C {...params} /><Toasts /></Ctx.Provider>;
  }
  // ?preview=1 — владелец смотрит страницу входа (например, в предпросмотре праздничной темы), не выходя из учётной записи
  if (pub && (route.path !== '/login' || route.query.preview)) { const [C, params] = pub; return <Ctx.Provider value={ctx}><HolidayLayer settings={settings} path={route.path} authed={false} /><C {...params} preview={!!route.query.preview} /><Toasts /></Ctx.Provider>; }
  const rp = routePath(route.path); // внутренний путь страниц футбола
  const m = match(ROUTES, rp === '/login' ? '/' : rp);
  const [C, params] = m || [NotFound, {}];
  return (
    <Ctx.Provider value={ctx}>
      <HolidayLayer settings={settings} path={rp} authed user={user} />
      <TopBar />
      <main class="main"><C {...params} key={route.path} /></main>
      <SiteFooter footer={settings.footer} />
      <Toasts />
    </Ctx.Provider>
  );
}

// Только для главного администратора: число открытых запросов на сброс пароля (значок в шапке)
export function ResetBadge() {
  const r = useAsync(() => api('/api/admin/password-requests/count'), []);
  const n = r.data?.open || 0;
  if (!n) return null;
  return <a class="top-link" href="#/admin/password-requests" title="Запросы на восстановление"><Icon name="shield" size={22} /><span>Запросы: {n}</span></a>;
}

function TopBar() {
  const { user, settings, logout } = useApp();
  const reviewer = can(user, 'metro.review') || can(user, 'football.review') || can(user, 'football.scoped_review');
  return (
    <header class="topbar">
      <a class="brand" href="#/">{settings.image_urls?.logo && <img src={settings.image_urls.logo} alt="" />}{settings.site?.title || SITE_TITLE_DEFAULT}</a>
      <div class="grow" />
      <SearchButton />
      <MusicDock settings={settings} path={location.hash.slice(1).split('?')[0] || '/'} authed user={user} />
      {user.is_owner && <ResetBadge />}
      {reviewer && <a class="top-link" href="#/review" title="Проверка"><Icon name="review" size={22} /><span>Проверка</span></a>}
      <a class="top-link" href="#/profile" title="Личный кабинет"><Avatar user={user} size={28} /><span>{user.first_name || user.full_name.split(' ')[1] || user.full_name.split(' ')[0]}</span></a>
      <button class="top-link" onClick={logout} title="Выйти"><Icon name="logout" size={22} /></button>
    </header>
  );
}

// Футер из настроек (Администрирование → Тексты и справочники → Футер). Пусто — не показывается.
function SiteFooter({ footer }) {
  const links = (footer?.links || []).filter((l) => l.label && l.url);
  if (!footer?.text && !links.length) return null;
  return (<footer class="site-footer"><div class="container">{footer.text && <p>{footer.text}</p>}{links.length > 0 && <p>{links.map((l) => (/^https:/.test(l.url) ? <a key={l.label} href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a> : <a key={l.label} href={'#' + l.url}>{l.label}</a>))}</p>}</div></footer>);
}
const NotFound = () => <div class="container"><h1>Страница не найдена</h1><a href="#/">На главную</a></div>;
