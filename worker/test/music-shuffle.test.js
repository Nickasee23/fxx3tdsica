import { describe, it, expect } from 'vitest';
import { pickNextIndex, srcOf } from '../../web/src/lib/music-core.js';

const T = (...urls) => urls.map((url) => ({ kind: 'url', url }));

describe('случайный трек из плейлиста', () => {
  it('пустой список — −1, один трек — всегда 0', () => {
    expect(pickNextIndex([], 'a')).toBe(-1);
    expect(pickNextIndex(T('/m/a.mp3'), '/m/a.mp3')).toBe(0);
  });
  it('не повторяет прошлый трек, если есть из чего выбрать', () => {
    const tracks = T('/m/a.mp3', '/m/b.mp3', '/m/c.mp3');
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
      const n = pickNextIndex(tracks, '/m/a.mp3');
      expect(srcOf(tracks[n])).not.toBe('/m/a.mp3');
      seen.add(n);
    }
    expect(seen.has(1) && seen.has(2)).toBe(true);
  });
  it('сравнивает относительный и абсолютный адрес как один трек', () => {
    const tracks = T('/m/a.mp3', '/m/b.mp3');
    const n = pickNextIndex(tracks, 'https://x.invalid/m/a.mp3', srcOf, () => 0);
    expect(srcOf(tracks[n])).toBe('/m/b.mp3');
  });
  it('если прошлого трека нет в списке — можно выбрать любой, в том числе первый', () => {
    const tracks = T('/m/a.mp3', '/m/b.mp3');
    expect(pickNextIndex(tracks, '/m/z.mp3', srcOf, () => 0)).toBe(0);
    expect(pickNextIndex(tracks, '/m/z.mp3', srcOf, () => 0.99)).toBe(1);
  });
});
