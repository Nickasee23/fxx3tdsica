import { useEffect, useState, useRef } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Badge, Icon } from '../ui.jsx';

const FMT_ICON = { text: 'book', photo: 'image', video: 'play' };
export const mins = (c) => (c.format === 'video' && c.video?.duration_sec ? `${Math.max(1, Math.round(c.video.duration_sec / 60))} мин видео` : `${c.read_min || 2} мин`);

/** Карточка-приглашение (до открытия: тема, формат и примерное время) */
export function RepeatTeaser() {
  const { user } = useApp();
  const [d, setD] = useState(null), [open, setOpen] = useState(false);
  const metro = (user.sections || []).includes('metro');
  const ref = useRef(null);
  useEffect(() => { if (metro) api('/api/metro/review').then(setD).catch(() => setD(null)); }, []);
  // Пока ответ грузится, держим место под карточкой (высота запомнена с прошлого раза) — плитки ниже не «прыгают»
  useEffect(() => { if (d) try { localStorage.setItem('lk.rtH', String(d.available ? Math.round(ref.current?.offsetHeight || 0) : 0)); } catch { /* ignore */ } }, [d]);
  if (!metro) return null;
  if (!d) { let h = 58; try { const v = localStorage.getItem('lk.rtH'); if (v !== null) h = Number(v) || 0; } catch { /* ignore */ } return h ? <div style={{ minHeight: (h + 18) + 'px' }} aria-hidden="true" /> : null; }
  if (!d.available) return null;
  if (d.empty) return (
    <div class="repeat-teaser glass" ref={ref}><div class="repeat-label">{d.label}</div><div class="repeat-title">{d.message}</div>
      {d.owner_reason && <div class="small muted">{d.owner_reason} <a href={`#${d.editor_link}`}>Открыть редактор</a></div>}</div>
  );
  const c = d.card, p = d.progress;
  // Спокойная компактная полоса (ТЗ 29.11, стр. 4): маленькая обложка, тема и «Открыть»; подробности — по нажатию
  return (
    <div class={`repeat-strip ${open ? 'open' : ''}`} ref={ref}>
      <button class="rs-main" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span class="rs-cover" style={c.cover_url ? { backgroundImage: `url(${c.cover_url})` } : null}>{!c.cover_url && <Icon name={FMT_ICON[c.format] || 'doc'} size={18} />}</span>
        <span class="rs-text"><span class="rs-label">{d.label}</span><span class="rs-title">{c.title}</span></span>
        {p.finished ? <Badge tone="green">{p.score}/{p.max_score}</Badge> : p.viewed ? <Badge tone="green">Повторено</Badge> : null}
      </button>
      <a class="btn btn-secondary rs-open" href="#/metro/repeat">Открыть</a>
      {open && <div class="rs-more">{c.topic} · {d.format_label} · {mins(c)}{d.has_quiz !== false && ' · есть добровольный мини-тест'}<div class="row" style="gap:8px;margin-top:6px"><a href="#/metro/repeat">Открыть тему дня</a><a href="#/metro/repeat?mode=mistakes">По моим ошибкам</a></div></div>}
    </div>
  );
}
