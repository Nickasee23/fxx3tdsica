// Фоновая музыка: один источник на весь сайт, громкость по умолчанию 5 %, выбор (вкл/выкл и громкость) запоминается на устройстве.
// При заходе и после окончания трека выбирается случайный из плейлиста, без повтора того же подряд (последний — в lk.music.last). Пауза при учебном видео. Плавная смена трека.
// iPhone/iPad: у <audio> громкость только кнопками устройства (volume «только чтение») — для своих файлов громкость
// регулируется через Web Audio (GainNode); если трек с другого домена — показываем подсказку про кнопки громкости.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui.jsx';
import { activeHoliday } from './holiday-core.js';
import { areaOf, pickPlaylist, embedOf, isAudioTrack, srcOf, pickNextIndex } from './music-core.js';

const KEY = 'lk.music';
const prefs = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(KEY, JSON.stringify({ ...prefs(), ...p })); } catch {} };
let audio = null, list = [], idx = 0, fadeT = null, byVideo = false, blocked = false;
let actx = null, gainNode = null;
const VOL_OK = (() => { try { const t = new Audio(); t.volume = 0.5; return Math.abs(t.volume - 0.5) < 0.01; } catch { return true; } })();
const sameOrigin = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch { return false; } };
const listeners = new Set();
const emit = () => listeners.forEach((f) => f());
const el = () => {
  if (audio) return audio;
  audio = new Audio(); audio.preload = 'none'; audio.setAttribute('playsinline', '');
  audio.addEventListener('ended', () => next());
  audio.addEventListener('error', () => { if (!audio.src) return; console.warn('music: источник недоступен', audio.src); if (list.length > 1) next(); else emit(); });
  ['play', 'pause'].forEach((e) => audio.addEventListener(e, emit));
  // учебное видео — музыка на паузе, после остановки видео — продолжение
  document.addEventListener('play', (e) => { if (e.target !== audio && e.target instanceof HTMLMediaElement && !audio.paused) { byVideo = true; audio.pause(); } }, true);
  const resume = (e) => { if (e.target !== audio && e.target instanceof HTMLMediaElement && byVideo) { byVideo = false; if (prefs().on !== false) play(); } };
  document.addEventListener('pause', resume, true); document.addEventListener('ended', resume, true);
  return audio;
};
/** Громкость через Web Audio там, где у <audio> её менять нельзя (iOS); только для файлов своего сайта (иначе браузер даст тишину) */
function ensureGain() {
  if (VOL_OK || gainNode) return !!gainNode;
  if (!list.length || !list.every((t) => sameOrigin(srcOf(t)))) return false;
  try { const AC = window.AudioContext || window.webkitAudioContext; actx = new AC(); const src = actx.createMediaElementSource(el()); gainNode = actx.createGain(); src.connect(gainNode); gainNode.connect(actx.destination); return true; } catch { return false; }
}
export const canSetVolume = () => VOL_OK || !!gainNode || (list.length > 0 && list.every((t) => sameOrigin(srcOf(t))));
const getVol = () => (gainNode ? gainNode.gain.value : el().volume);
const setVol = (v) => { v = Math.max(0, Math.min(1, v)); if (gainNode) gainNode.gain.value = v; else el().volume = v; };
const targetVol = (def) => Math.max(0, Math.min(1, prefs().vol ?? def ?? 0.05));
function fadeTo(v, ms, done) {
  clearInterval(fadeT); const from = getVol(), steps = Math.max(1, Math.round(ms / 40)); let i = 0;
  fadeT = setInterval(() => { i++; setVol(from + ((v - from) * i) / steps); if (i >= steps) { clearInterval(fadeT); done?.(); } }, 40);
}
async function play() {
  const a = el(); if (!a.src) return;
  ensureGain();
  try { if (actx && actx.state === 'suspended') await actx.resume(); setVol(0); await a.play(); blocked = false; fadeTo(targetVol(window.__musicDef), 800); } catch { blocked = true; }
  emit();
}
function load(i, autoplay) {
  const a = el(); idx = (i + list.length) % list.length;
  const go = () => { const src = srcOf(list[idx]); a.src = src; savePrefs({ last: src }); if (autoplay) play(); else emit(); };
  if (!a.paused && a.src) fadeTo(0, 600, go); else go();
}
const next = () => list.length && load(pickNextIndex(list, (list[idx] && srcOf(list[idx])) || audio?.src || prefs().last), true);
/** Новый плейлист страницы: тот же трек продолжает звучать; иначе — плавная смена */
function setList(tracks) {
  const audioT = tracks.filter(isAudioTrack);
  const same = audio?.src && audioT.findIndex((t) => new URL(srcOf(t), location.href).href === audio.src);
  list = audioT;
  if (!list.length) { if (audio && !audio.paused) fadeTo(0, 600, () => audio.pause()); emit(); return; }
  if (same != null && same >= 0) { idx = same; if (audio.paused && prefs().on !== false && !byVideo) play(); return; }
  load(pickNextIndex(list, prefs().last), prefs().on !== false);
}
// По умолчанию музыка включена. Браузеры запрещают автозапуск, поэтому звук стартует при первом жесте пользователя
// (pointerdown / keydown / touchstart; touchend и click — запасные: Chrome и iOS засчитывают жест только на них).
// Слушатели снимаются после первого успешного запуска. Если человек сам выключил музыку (prefs.on === false) — не включаем.
// Один поток: если на странице играет видео, музыку не запускаем (она возобновится после видео); свои дорожки не дублируются.
let armed = false;
const GESTURES = ['pointerdown', 'keydown', 'touchstart', 'touchend', 'click'];
function disarm() { if (!armed) return; armed = false; GESTURES.forEach((g) => window.removeEventListener(g, onGesture, true)); }
async function onGesture(e) {
  if (prefs().on === false) { disarm(); return; }
  if (!list.length) return; // плейлист ещё не загружен — ждём следующего жеста
  if (e.target?.closest?.('.music-dock')) return; // нажатие на сами кнопки музыки — решает кнопка
  const a = el();
  if (!a.paused) { disarm(); return; }
  if ([...document.querySelectorAll('video, audio')].some((m) => m !== a && !m.paused && !m.ended)) { byVideo = true; return; }
  if (!a.src) { a.src = srcOf(list[idx]); }
  await play();
  if (!a.paused) disarm();
}
export function armMusicAutostart() {
  if (armed || typeof window === 'undefined' || prefs().on === false) return;
  armed = true; GESTURES.forEach((g) => window.addEventListener(g, onGesture, { capture: true, passive: true }));
}
const PRESETS = [0, 5, 15, 30, 60, 100];

export function MusicDock({ settings, path, authed, user }) {
  const music = settings?.music;
  const [, force] = useState(0), [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => { const f = () => force((x) => x + 1); listeners.add(f); return () => listeners.delete(f); }, []);
  // закрытие по Escape и по нажатию вне окна
  useEffect(() => {
    if (!open) return;
    const key = (e) => e.key === 'Escape' && setOpen(false);
    const out = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', out);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', out); };
  }, [open]);
  const area = areaOf(path, authed);
  const hArea = area === 'admin' || area === 'home' ? 'other' : area;
  const th = activeHoliday(settings?.holidays, hArea, Date.now(), user);
  const keys = th ? [th.id, th.preset].filter(Boolean) : [];
  const pl = pickPlaylist(music, keys, area);
  window.__musicDef = (music?.volume_default ?? 5) / 100;
  const sig = pl.tracks.map((t) => srcOf(t) || t.url).join('|');
  useEffect(() => { setList(pl.tracks); if (pl.tracks.length) armMusicAutostart(); }, [sig]);
  const embeds = pl.tracks.filter((t) => t.kind === 'yandex' || t.kind === 'youtube');
  if (!pl.tracks.length) return null;
  const a = audio, on = prefs().on !== false, playing = !!(a && !a.paused);
  const vol = Math.round(targetVol(window.__musicDef) * 100);
  const volOk = canSetVolume();
  const setV = (pct) => { const v = pct / 100; savePrefs({ vol: v }); if (a && !a.paused) { clearInterval(fadeT); setVol(v); } force((x) => x + 1); };
  const turnOff = () => { savePrefs({ on: false }); disarm(); blocked = false; if (a && !a.paused) fadeTo(0, 400, () => a.pause()); force((x) => x + 1); };
  const turnOn = () => { savePrefs({ on: true }); if (list.length) { if (!a?.src) load(idx, true); else play(); } };
  return (
    <div class="music-dock" ref={box}>
      {blocked && on && list.length > 0 && !playing && <div class="music-pill-wrap"><button class="music-pill" onClick={() => play()}><Icon name="volume" size={16} /> Включить музыку</button><button class="music-pill-x" aria-label="Не включать музыку" title="Выключить музыку" onClick={turnOff}>✕</button></div>}
      <button class={`top-link music-btn ${playing ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} title={playing ? 'Музыка играет — громкость и выключение' : 'Музыка выключена'} aria-label="Музыка: громкость и выключение"><Icon name={playing ? 'volume' : 'pause'} size={22} /></button>
      {open && <div class="music-pop glass" role="dialog" aria-label="Музыка">
        <div class="music-pop-h"><b>Музыка</b><button class="icon-btn" aria-label="Закрыть" onClick={() => setOpen(false)}>✕</button></div>
        <div class="music-switch" role="group" aria-label="Музыка вкл/выкл">
          <button class={`btn ${playing ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={playing} onClick={turnOn} disabled={playing}>Включить</button>
          <button class={`btn ${!playing ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={!playing} onClick={turnOff} disabled={!playing && !on}>Выключить</button>
        </div>
        {volOk ? <>
          <label class="music-vol"><Icon name="volume" size={18} /><input type="range" min="0" max="100" step="1" value={vol} aria-label="Громкость" onInput={(e) => setV(Number(e.target.value))} /><span class="small music-vol-n">{vol}%</span></label>
          <div class="music-presets">{PRESETS.map((p) => <button key={p} class={`chip ${vol === p ? 'on' : ''}`} onClick={() => setV(p)}>{p ? `${p}%` : 'Без звука'}</button>)}</div>
        </> : <p class="small muted">На этом устройстве громкость этой дорожки меняется кнопками телефона. Музыку можно выключить кнопкой выше.</p>}
        {list[idx] && <div class="small muted music-now">Сейчас: {list[idx].title || 'без названия'}{list.length > 1 && <> · <button class="linklike" onClick={() => next()}>следующий трек</button></>}</div>}
        <div class="small muted">Выбор сохраняется на этом устройстве.</div>
        {embeds.length > 0 && <div class="small" style="margin-top:6px"><b>Официальный плеер</b> (запуск вручную):{embeds.map((t, i) => { const e = embedOf(t.url); return e ? <iframe key={i} src={e.src} title={t.title || 'Плеер'} width="100%" height={Math.min(e.h, 200)} frameBorder="0" allow="autoplay; encrypted-media" loading="lazy" onFocus={() => a && !a.paused && a.pause()} /> : null; })}</div>}
      </div>}
    </div>
  );
}
// Встроенный плеер получил фокус (нажатие внутри iframe) — наша дорожка ставится на паузу: одновременно звучит один источник
if (typeof window !== 'undefined') window.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME' && audio && !audio.paused) { audio.pause(); } }, 0); });
