import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes, requireAuth } from './auth.js';
import { adminRoutes, settingsPublic } from './admin.js';
import { mediaRoutes } from './media.js';
import { metroRoutes } from './metro.js';
import { footballRoutes } from './football.js';
import { questionRoutes } from './questions.js';
import { testingRoutes, finalizeExpired } from './testing.js';
import { reportRoutes } from './reports.js';
import { aiRoutes } from './ai.js';
import { widgetRoutes } from './widgets.js';
import { nodeRoutes, nodeAdminRoutes } from './nodes.js';
import { registryRoutes, registryAdmin } from './registry.js';
import { metroWork, metroWorkAdmin } from './metrowork.js';
import { schedule, scheduleAdmin } from './schedule.js';
import { cronWorkCalendars } from './normcal.js';
import { instrRoutes, cronDocIndex } from './docsearch.js';
import { metroTestsAdmin, metroTestsPublic } from './metrotests.js';
import { homeRoutes, feedbackRoutes } from './home.js';
import { fbx } from './fbx.js';
import { dbStatMiddleware } from './dbstat.js';
import { bumpOnWrite, etagAll } from './cache.js';
import { securityHeaders } from './security.js';
import { isKvError, KV_BUSY_MESSAGE } from './kvsafe.js';

const app = new Hono();

app.use('*', securityHeaders); // защитные заголовки на каждом ответе (первым, чтобы покрыть и ошибки)

app.use('/api/*', dbStatMiddleware);
app.use('/api/*', async (c, next) => {
  const allowed = String(c.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim());
  return cors({
    origin: (o) => (allowed.includes('*') || allowed.includes(o) ? o : null),
    allowHeaders: ['Authorization', 'Content-Type', 'Range', 'If-None-Match'],
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['Content-Range', 'Content-Length', 'Accept-Ranges', 'Content-Disposition', 'ETag', 'X-D1-Queries', 'X-D1-Trips', 'X-Cache'],
    maxAge: 86400,
  })(c, next);
});

app.use('/api/*', etagAll);   // ETag/304 для всех GET-ответов JSON, где его не поставил сам обработчик (личные данные — private, no-cache)
app.use('/api/*', bumpOnWrite); // любое изменение из админки/импорт → новая версия контента → кэш обновляется мгновенно
app.get('/', (c) => c.body(null, 404)); // корень ничего не сообщает о сайте
app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', authRoutes);
app.route('/api/settings', settingsPublic);
app.route('/api/admin/nodes', nodeAdminRoutes);
app.route('/api/admin/registry', registryAdmin); // единый реестр плиток и разделов (правки владельца)
app.route('/api/registry', registryRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/nodes', nodeRoutes);
app.route('/api/media', mediaRoutes);
// «Проект Тьма»: пока только главный администратор (владелец); остальным — 404, чтобы раздел не светился
app.get('/api/dark', requireAuth(), (c) => (c.get('user').is_owner ? c.json({ title: 'Проект Тьма' }) : c.json({ error: 'Не найдено' }, 404)));
app.route('/api/metro/admin/schedule', scheduleAdmin); // ТЗ-2: версии расписания
app.route('/api/metro/schedule', schedule);
app.route('/api/metro/admin/work', metroWorkAdmin); // до metroRoutes: свои проверки прав (pay.view без раздела метро)
app.route('/api/metro/work', metroWork);
app.route('/api/metro/admin/tests', metroTestsAdmin);
app.route('/api/metro/tests', metroTestsPublic);
app.route('/api/metro/instr', instrRoutes);
app.route('/api/metro', metroRoutes);
app.route('/api/football/x', fbx);
app.route('/api/football', footballRoutes);
app.route('/api/questions', questionRoutes);
app.route('/api/tests', testingRoutes);
app.route('/api/reports', reportRoutes);
app.route('/api/ai', aiRoutes);
app.route('/api/ext', widgetRoutes);
app.route('/api/home', homeRoutes);
app.route('/api/feedback', feedbackRoutes);

app.onError((err, c) => {
  console.error(err);
  // Лимит KV (429 и т.п.) — это не поломка сервера: честный 503 с понятным текстом, а не 500
  if (isKvError(err)) return c.json({ error: KV_BUSY_MESSAGE }, 503, { 'Retry-After': '300' });
  return c.json({ error: 'Внутренняя ошибка сервера', detail: c.env.DEBUG ? String(err?.stack || err) : undefined }, 500);
});

export default {
  fetch: app.fetch,
  // Cron: закрывает попытки футбольных тестов, у которых истекло окно
  async scheduled(event, env, ctx) {
    ctx.waitUntil(finalizeExpired(env));
    // раз в сутки (первый запуск после 00:00 UTC) — проверка производственного календаря на обновления
    const d = new Date(event.scheduledTime || Date.now());
    if (d.getUTCHours() === 0 && d.getUTCMinutes() < 5) ctx.waitUntil(cronWorkCalendars(env));
    // раз в 30 минут — индекс «Найти инструкцию» для изменённых лекций (обычно ничего не делает: один лёгкий запрос)
    if (d.getUTCMinutes() % 30 < 5) ctx.waitUntil(cronDocIndex(env).catch((e) => console.error('docindex', String(e?.message || e))));
  },
};
