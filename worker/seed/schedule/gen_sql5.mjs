// node gen_sql5.mjs > schedule_v5.sql — версия v5 (обороты на конечных по рейсам: прибытие + отправление того же маршрута), публикация и архивирование v3 одним пакетом
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { encodeSchedule } from '../../../web/src/lib/schedule-core.js';
const j = JSON.parse(execFileSync('node', [new URL('./build3.mjs', import.meta.url).pathname], { maxBuffer: 1 << 26 }).toString());
const from = '2026-12-01';
const text = JSON.stringify(encodeSchedule(j.data));
const checksum = createHash('sha256').update(text + '|' + from + '|').digest('hex').slice(0, 24);
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const title = 'Будни и выходные: таблицы сайта (все станции) + маршруты и депо по ГПД · v5';
const source = 'Таблицы станций metro-ektb.ru: выходные 05.12.2026, будни — скриншоты 06.12.2026; ГПД вариант № 6 (выходной IMG_4321–4342, будни IMG_4343–4362)';
const now = new Date().toISOString();
console.log(`INSERT OR IGNORE INTO schedule_versions (title, source, period_from, period_to, status, data, report, checksum, created_at, checked_at, published_at) VALUES (${q(title)}, ${q(source)}, ${q(from)}, NULL, 'published', ${q(text)}, ${q(JSON.stringify(j.report))}, ${q(checksum)}, ${q(now)}, ${q(now)}, ${q(now)});`);
console.log(`UPDATE schedule_versions SET status='archived' WHERE checksum='ed66da388c836407c9e10ba3' AND EXISTS (SELECT 1 FROM schedule_versions WHERE checksum=${q(checksum)});`);
console.error('checksum', checksum, 'bytes', text.length, 'report', JSON.stringify(j.report).length);
