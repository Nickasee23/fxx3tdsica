// ТЗ 06.12: чистые функции разделов (для тестов воркера)
export const METRO_EMPTY = { dispatcher: 'Нарядчик', union: 'Профсоюз', senior: 'Старший машинист', instructor: 'Машинист-инструктор', contacts: 'Контакты и общение', interactive: 'Интерактивная игра', soon: 'Скоро' };
/** Время поездки конечная → конечная по опубликованному графику: диапазон по направлению и типу дня */
export function tripRange(data) {
  const out = [];
  for (const [day, d] of Object.entries(data?.days || {})) {
    for (const tr of ['I', 'II']) {
      const first = tr === 'I' ? d.I?.kos : d.II?.bot;
      const last = tr === 'I' ? d.I?.chk : d.II?.uralmash;
      if (!first?.length || !last?.length) continue;
      const tail = data.arrive?.[tr]?.sec ?? (tr === 'I' ? 140 : 120);
      const durs = [];
      for (const t of first) { const nx = last.find((x) => x > t && x - t < 40 * 60); if (nx) durs.push(nx + tail - t); }
      if (durs.length) out.push({ day, tr, min: Math.min(...durs), max: Math.max(...durs) });
    }
  }
  return out;
}
