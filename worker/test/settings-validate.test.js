// Проверка настроек из админки и числа расчёта из настроек: пустые настройки = прежний расчёт до копейки.
import { describe, it, expect, afterEach } from 'vitest';
import { validateSetting } from '../src/settings-validate.js';
import { applyPayParams, payParamsDefaults, PAY_DEFAULTS, SENIORITY_SCALE, computeMonth, seniorityOn, classOn } from '../../web/src/lib/payroll.js';

describe('проверка настроек', () => {
  it('футер', () => {
    expect(validateSetting('footer', { text: 'Контакты', links: [{ label: 'Сайт', url: 'https://example.com' }] })).toBe(null);
    expect(validateSetting('footer', { text: 'x'.repeat(401) })).toBeTruthy();
    expect(validateSetting('footer', { links: [{ label: 'a', url: 'javascript:alert(1)' }] })).toBeTruthy();
  });
  it('охрана труда', () => {
    expect(validateSetting('metro_safety', { items: [{ cat: 'labor', title: 'Правила', url: 'https://x.example/a.pdf' }] })).toBe(null);
    expect(validateSetting('metro_safety', { items: [{ cat: 'zzz', title: 'Правила' }] })).toBeTruthy();
    expect(validateSetting('metro_safety', { items: [{ cat: 'labor', title: '' }] })).toBeTruthy();
  });
  it('повторение дня и общие правила', () => {
    expect(validateSetting('review', { period: 'day', questions: 5, role_codes: ['driver'] })).toBe(null);
    expect(validateSetting('review', { questions: 500 })).toBeTruthy();
    expect(validateSetting('forecast', [])).toBeTruthy();
    expect(validateSetting('forecast', { api_key: 'x' })).toMatch(/Секреты/);
    expect(validateSetting('forecast', { big: 'x'.repeat(200001) })).toMatch(/большое/);
  });
  it('лимиты ИИ', () => {
    expect(validateSetting('ai_limits', { hint_daily: 30, ocr_daily: 12 })).toBe(null);
    expect(validateSetting('ai_limits', { hint_daily: -1 })).toBeTruthy();
    expect(validateSetting('ai_limits', { ocr_daily: 5000 })).toBeTruthy();
  });
  it('параметры расчёта: границы', () => {
    expect(validateSetting('pay_params', payParamsDefaults())).toBe(null);
    expect(validateSetting('pay_params', { bonus_pct: 400 })).toBeTruthy();
    expect(validateSetting('pay_params', { seniority_pct: [1, 2] })).toBeTruthy();
  });
});
describe('параметры расчёта из настроек', () => {
  const snap = JSON.stringify([PAY_DEFAULTS, SENIORITY_SCALE]);
  afterEach(() => applyPayParams(null));
  it('пустая настройка или значения по умолчанию не меняют расчёт', () => {
    applyPayParams(null);
    expect(JSON.stringify([PAY_DEFAULTS, SENIORITY_SCALE])).toBe(snap);
    applyPayParams(payParamsDefaults());
    expect(JSON.stringify([PAY_DEFAULTS, SENIORITY_SCALE])).toBe(snap);
    applyPayParams({ bonus_pct: 999 }); // неверное — игнорируется целиком
    expect(PAY_DEFAULTS.bonus_pct).toBe(40);
  });
  it('новые числа действуют и возвращаются обратно', () => {
    applyPayParams({ ...payParamsDefaults(), bonus_pct: 45, class_pct: { 1: 15, 2: 10, 3: 6 }, seniority_pct: [26, 24, 23, 21, 19, 15, 12] });
    expect(PAY_DEFAULTS.bonus_pct).toBe(45); expect(classOn({ cls: 3 }, '2026-12-01').pct).toBe(6); expect(SENIORITY_SCALE[0].pct).toBe(26);
    applyPayParams(null);
    expect(PAY_DEFAULTS.bonus_pct).toBe(40); expect(classOn({ cls: 3 }, '2026-12-01').pct).toBe(5); expect(SENIORITY_SCALE[0].pct).toBe(25);
    expect(JSON.stringify([PAY_DEFAULTS, SENIORITY_SCALE])).toBe(snap);
  });
});
