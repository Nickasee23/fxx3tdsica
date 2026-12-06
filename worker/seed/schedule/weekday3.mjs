// Будни (v3): минуты — станционные таблицы сайта (скриншоты Никиты 06.12.2026, расшифровка weekday_site_2026-12-06.json).
// Секунды: справочник «станция + путь» (карточка М6 — она по выходному графику). Где минута сайта с ним не совместима,
// секунда сдвигается до ближайшей допустимой внутри минуты сайта (минуты не меняются) — пометка в отчёте.
import { readFileSync } from 'node:fs';
import { STATIONS, OFFSETS } from '../../../web/src/lib/schedule-core.js';
export const WEEKDAY_FIXES = [
  { track: 'II', station: 'dinamo', from: 12 * 60 + 5, to: 12 * 60 + 15, why: 'Динамо II: на сайте «12:05» между 12:07 и 12:22 — опечатка, по соседним станциям 12:15' },
];
// Подтверждено владельцем (06.12.2026): значение верно, пометка «требует сверки» снимается
export const WEEKDAY_ACCEPTED = [
  { track: 'I', station: 'uralskaya', min: 18 * 60 + 15, why: 'Уральская, путь I, будни 18:15 — подтверждено (Ник, 06.12.2026)' },
];
export const WEEKDAY_NOTES = [
  'Уральская I «18:15» (будни) — подтверждено, пометка снята.',
  'Уралмаш II «17:50» — так напечатано на сайте; минута совместима с соседними станциями, оставлена.',
];
export function weekdayDay() {
  const site = JSON.parse(readFileSync(new URL('./weekday_site_2026-12-06.json', import.meta.url), 'utf8'));
  const flags = [], adj = [];
  const day = { I: {}, II: {} };
  for (const f of WEEKDAY_FIXES) { const a = site[f.track][f.station]; const i = a.indexOf(f.from); if (i >= 0) { a[i] = f.to; a.sort((x, y) => x - y); flags.push({ track: f.track, station: f.station, sec: f.to * 60, why: f.why, kind: 'fixed' }); } }
  for (const tr of ['I', 'II']) {
    const origin = tr === 'I' ? 'kos' : 'bot';
    const base = site[tr][origin];
    for (const st of Object.keys(site[tr])) {
      day[tr][st] = site[tr][st].map((m, k) => {
        if (st === origin) return m * 60;
        const ideal = base[k] * 60 + OFFSETS[tr][st];
        const lo = m * 60, hi = m * 60 + 59, v = Math.min(hi, Math.max(lo, ideal));
        if (v !== ideal) adj.push({ track: tr, station: st, sec: v, shift: v - ideal });
        const okd = WEEKDAY_ACCEPTED.some((a) => a.track === tr && a.station === st && a.min === m);
        if (Math.abs(v - ideal) > 30 && !okd) flags.push({ track: tr, station: st, sec: v, why: `минута сайта на ${Math.round((v - ideal) / 6) / 10} мин расходится с перегонными временами — требует сверки`, kind: 'conflict' });
        return v;
      });
    }
  }
  return { day, flags, adj };
}
