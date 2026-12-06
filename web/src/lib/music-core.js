// Фоновая музыка (ТЗ стр. 3): выбор плейлиста по теме и странице, разбор ссылок Яндекс Музыки и YouTube. Чистые функции.
export const MUSIC_AREAS = [['all', 'Все страницы (фон темы)'], ['login', 'Вход'], ['home', 'Главная и прочие'], ['metro', 'Метро'], ['football', 'Футбол'], ['admin', 'Администрирование']];
export const areaOf = (path, authed) => (!authed || path === '/login' || path.startsWith('/forgot') ? 'login' : path.startsWith('/metro') ? 'metro' : (path.startsWith('/football') || path.startsWith('/volunteer')) ? 'football' : path.startsWith('/admin') ? 'admin' : 'home');
/** Плейлист: страница в активной теме → плейлист темы → общий фон (base). «Без музыки» на странице/теме отключает. */
export function pickPlaylist(music, themeKeys, area) {
  if (!music || music.off) return { tracks: [], reason: 'off' };
  const T = music.themes || {};
  for (const k of [...themeKeys, 'base']) {
    const t = T[k]; if (!t) continue;
    if ((t.off_areas || []).includes(area)) return { tracks: [], reason: 'page_off', theme: k };
    const page = t.pages?.[area]; if (page?.length) return { tracks: page, theme: k, level: 'page' };
    if (t.pages?.all?.length) return { tracks: t.pages.all, theme: k, level: 'theme' };
  }
  return { tracks: [], reason: 'empty' };
}
/** Встраиваемый официальный плеер: Яндекс Музыка (трек/альбом/плейлист) или YouTube */
export function embedOf(url) {
  const u = String(url || '').trim();
  let m;
  if ((m = /music\.yandex\.[a-z]+\/album\/(\d+)\/track\/(\d+)/.exec(u))) return { kind: 'yandex', src: `https://music.yandex.ru/iframe/track/${m[2]}/${m[1]}`, h: 180 };
  if ((m = /music\.yandex\.[a-z]+\/track\/(\d+)/.exec(u))) return { kind: 'yandex', src: `https://music.yandex.ru/iframe/track/${m[1]}`, h: 180 };
  if ((m = /music\.yandex\.[a-z]+\/album\/(\d+)/.exec(u))) return { kind: 'yandex', src: `https://music.yandex.ru/iframe/album/${m[1]}`, h: 450 };
  if ((m = /music\.yandex\.[a-z]+\/users\/([^/]+)\/playlists\/(\d+)/.exec(u))) return { kind: 'yandex', src: `https://music.yandex.ru/iframe/playlist/${m[1]}/${m[2]}`, h: 450 };
  if ((m = /music\.yandex\.[a-z]+\/iframe\/[^"'\s]+/.exec(u))) return { kind: 'yandex', src: 'https://' + m[0], h: 450 };
  if ((m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(u))) return { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${m[1]}`, h: 200 };
  return null;
}
// у загруженного файла сервер подставляет публичную ссылку в поле url (по media_id)
export const isAudioTrack = (t) => t && (t.kind === 'file' ? t.media_id && t.url : t.kind === 'url' && t.url);
export const srcOf = (t) => t.url;

/** Случайный индекс трека из плейлиста. Тот же источник, что lastSrc, не повторяется, если треков больше одного. */
export function pickNextIndex(tracks, lastSrc, getSrc = srcOf, rand = Math.random) {
  const n = tracks.length;
  if (!n) return -1;
  if (n === 1) return 0;
  const eq = (a, b) => {
    if (!a || !b) return false;
    if (a === b) return true;
    try {
      const base = (typeof location !== 'undefined' && location.href) ? location.href : 'https://x.invalid/';
      return new URL(a, base).href === new URL(b, base).href;
    } catch { return false; }
  };
  const pool = tracks.map((_, i) => i).filter((i) => !eq(getSrc(tracks[i]), lastSrc));
  const use = pool.length ? pool : tracks.map((_, i) => i);
  return use[Math.floor(rand() * use.length)];
}
