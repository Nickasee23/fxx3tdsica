// ТЗ 06.12: футбол перенесён под «Волонтёрство». Старый адрес → новый (те же записи и id); внутренний путь страниц — прежний.
export const FB_PREFIX = '/volunteer';
/** '#/football/match/5?pos=2' → '/volunteer/football/match/5?pos=2'; иначе null */
export const legacyRedirect = (h) => (/^\/football(\/|\?|$)/.test(h) ? FB_PREFIX + h : null);
/** Путь для таблицы маршрутов: /volunteer/football/... → /football/... */
export const routePath = (path) => (path.startsWith(FB_PREFIX + '/football') ? path.slice(FB_PREFIX.length) : path);
