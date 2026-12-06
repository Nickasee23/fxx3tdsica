// ТЗ 06.12: перенос футбола под «Волонтёрство» — старые ссылки ведут на соответствующие страницы.
import { describe, it, expect } from 'vitest';
import { legacyRedirect, routePath } from '../../web/src/lib/route-alias.js';
import { METRO_EMPTY, tripRange } from '../../web/src/lib/sections-core.js';
describe('меню', () => {
  it('старые адреса футбола → /volunteer/football с теми же id и параметрами', () => {
    expect(legacyRedirect('/football')).toBe('/volunteer/football');
    expect(legacyRedirect('/football/match/12/lessons?pos=3')).toBe('/volunteer/football/match/12/lessons?pos=3');
    expect(legacyRedirect('/footballx')).toBe(null);
    expect(legacyRedirect('/admin/football')).toBe(null);
    expect(routePath('/volunteer/football/match/12')).toBe('/football/match/12');
    expect(routePath('/volunteer/hockey')).toBe('/volunteer/hockey');
  });
  it('пустые разделы метро', () => {
    expect(Object.values(METRO_EMPTY)).toEqual(['Нарядчик', 'Профсоюз', 'Старший машинист', 'Машинист-инструктор', 'Контакты и общение', 'Интерактивная игра', 'Скоро']);
  });
});
