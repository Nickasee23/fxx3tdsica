import { Hono } from 'hono';
import { requireAuth, requirePerm, can } from './auth.js';
import { mountReview, mountReviewAdmin } from './review.js';
import { cached, jsonEtag, bumpVersion } from './cache.js';
import { documentsBase, documentPage, docRoleMap, docAccessibleFor, groupsAll, STATUSES } from './content.js';
import { crud } from './crud.js';
import { saveQuestion, loadQuestions } from './questions.js';
import { J, nowIso } from './util.js';
import { saveSetting } from './admin.js';
import { mediaHref } from './media.js';
import { mountTopics, topicsTree, relationsOf } from './topics.js';

export const metroRoutes = new Hono();
metroRoutes.use('*', requireAuth());
metroRoutes.use('*', async (c, next) => {
  const u = c.get('user');
  if (!u.sections.has('metro') && !can(u, 'metro.edit')) return c.json({ error: 'Нет доступа к разделу «Метрополитен»' }, 403);
  await next();
});

// ТЗ 06.12: «О метрополитене» и «Охрана труда» — общие справочники (не персональные). Материалы охраны труда — по роли (roles пусто = всем).
metroRoutes.get('/info/:key', async (c) => {
  const key = { about: 'metro_about', safety: 'metro_safety', barank_notes: 'barank_notes' }[c.req.param('key')];
  if (!key) return c.json({ error: 'Неизвестный раздел' }, 404);
  const value = await cached(c, 'info:' + key, async () => {
    const v = J((await c.env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first())?.value, null);
    if (key === 'metro_about' && Array.isArray(v?.stock)) { // фото серий: загруженные в админке (photo_media_id) → публичная ссылка
      const ids = [...new Set(v.stock.map((x) => Number(x.photo_media_id)).filter((n) => n > 0))];
      if (ids.length) {
        const { results } = await c.env.DB.prepare('SELECT id, storage_key, visibility FROM media WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all();
        const urls = new Map(); for (const m of results) if (m.visibility === 'public') urls.set(m.id, await mediaHref(c, m));
        v.stock = v.stock.map((x) => (urls.has(Number(x.photo_media_id)) ? { ...x, photo: urls.get(Number(x.photo_media_id)) } : x));
      }
    }
    return v;
  });
  const u = c.get('user'), codes = new Set((u.roles || []).map((r) => r.code));
  const editor = can(u, 'admin.design') || u.is_owner;
  if (key === 'metro_safety' && value?.items && !editor) return c.json({ value: { ...value, items: value.items.filter((x) => !x.roles?.length || x.roles.some((r) => codes.has(r))) } });
  return c.json({ value });
});
// ТЗ 06.12, стр. 11: «Примечание» под раскладкой — записи передачи «баранки» создаёт, меняет и убирает только главный администратор.
// Отображение примечания не меняет часов и начислений (табель и расчёт эти записи не читают).
const NOTE_FIELDS = ['id', 'code', 'version', 'giver', 'taker', 'trip', 'n', 'dates', 'days', 'time', 'comment', 'track', 'route', 'legacy_text'];
metroRoutes.put('/info/barank_notes', async (c) => {
  if (!c.get('user').is_owner) return c.json({ error: 'Примечания к раскладкам правит главный администратор' }, 403);
  const b = await c.req.json();
  if (!Array.isArray(b.items) || b.items.length > 500) return c.json({ error: 'items' }, 400);
  const items = b.items.map((x, i) => Object.fromEntries(NOTE_FIELDS.filter((k) => x[k] != null && x[k] !== '').map((k) => [k, k === 'n' ? Number(x[k]) || null : String(x[k]).slice(0, k === 'comment' || k === 'legacy_text' ? 500 : 80)]).concat([['id', String(x.id || `n${Date.now().toString(36)}${i}`)]])));
  if (items.some((x) => !x.code)) return c.json({ error: 'Укажите явку (чья работа)' }, 400);
  await saveSetting(c, 'barank_notes', { items });
  await bumpVersion(c.env);
  return c.json({ ok: true, items });
});
const modeOf = (c) => (can(c.get('user'), 'metro.edit') && c.req.query('all') ? 'all' : 'pub');
const norm = (s) => String(s ?? '').toLowerCase();
const has = (q, ...fields) => !q || fields.some((f) => norm(f).includes(q));

// ===== Ученик: общее содержимое берётся из кэша (см. cache.js), права пользователя применяются поверх =====
metroRoutes.get('/documents', async (c) => {
  const u = c.get('user');
  const q = norm(c.req.query('q')), topic = c.req.query('topic');
  const [base, tree] = await Promise.all([documentsBase(c, modeOf(c)), topicsTree(c)]);
  const tOf = {};
  for (const t of tree) for (const id of t.items.document || []) (tOf[id] ||= []).push(t.id);
  const out = base.items.filter((d) => docAccessibleFor(u, base.roleMap, d.id) && (!topic || d.topic === topic) && has(q, d.title, d.code)).map((d) => ({ ...d, topic_ids: tOf[d.id] || [] }));
  const topics = [...new Set(out.map((d) => d.topic).filter(Boolean))].sort();
  const equipment = [...new Set(out.map((d) => d.equipment).filter(Boolean))].sort();
  return jsonEtag(c, { items: out, topics, equipment, tree: tree.map(({ items, ...t }) => t) });
});

metroRoutes.get('/documents/:id', async (c) => {
  const u = c.get('user');
  const id = Number(c.req.param('id'));
  const edit = can(u, 'metro.edit');
  const page = await documentPage(c, id, edit);
  if (!page || (page.document.status !== 'published' && !edit)) return c.json({ error: 'Документ не найден или снят с публикации' }, 404);
  if (!docAccessibleFor(u, await docRoleMap(c), id)) return c.json({ error: 'Нет доступа к документу' }, 403);
  const relations = await cached(c, `rel:document:${id}`, () => relationsOf(c.env, 'document', id));
  return jsonEtag(c, { ...page, relations: relations.filter((r) => r.status === 'published' || edit) }, { maxAge: 30 });
});

metroRoutes.get('/groups', async (c) => jsonEtag(c, { items: await groupsAll(c) }, { maxAge: 30 }));

metroRoutes.get('/tickets', async (c) => {
  const mode = modeOf(c);
  const items = await cached(c, `tickets:${mode}`, async () => (await c.env.DB.prepare(
    `SELECT t.*, (SELECT COUNT(*) FROM questions q WHERE q.ticket_id=t.id AND q.status='published') question_count
     FROM tickets t WHERE t.status ${STATUSES[mode]} ORDER BY t.number`).all()).results);
  return jsonEtag(c, { items }, { maxAge: 30 });
});

// «Изучить»: вопросы + эталоны + ссылки на пункты. Для «Проверить себя» и «Случайный билет» — /api/tests/start.
metroRoutes.get('/tickets/:id/study', async (c) => {
  const id = Number(c.req.param('id')), mode = modeOf(c);
  const data = await cached(c, `study:${id}:${mode}`, async () => {
    const t = await c.env.DB.prepare(`SELECT * FROM tickets WHERE id=? AND status ${STATUSES[mode]}`).bind(id).first();
    if (!t) return null;
    const qs = await loadQuestions(c.env, "q.ticket_id=? AND q.status='published'", [t.id]);
    return { ticket: t, questions: qs.map((q) => ({ id: q.id, type: q.type, source_ref: q.source_ref, max_points: q.max_points, body: q.body, document_id: q.document_id })) };
  });
  if (!data) return c.json({ error: 'Билет не найден' }, 404);
  return jsonEtag(c, data, { maxAge: 30 });
});

metroRoutes.get('/videos', async (c) => {
  const q = norm(c.req.query('q')), mode = modeOf(c);
  const [all, tree] = await Promise.all([
    cached(c, `videos:${mode}`, async () => (await c.env.DB.prepare(`SELECT id, title, topic, subtopic, equipment, cover_media_id, external_url, doc_ids, status FROM videos WHERE section='metro' AND status ${STATUSES[mode]} ORDER BY topic, title`).all()).results.map((v) => ({ ...v, doc_ids: J(v.doc_ids, []) }))),
    topicsTree(c),
  ]);
  const tOf = {};
  for (const t of tree) for (const id of t.items.video || []) (tOf[id] ||= []).push(t.id);
  return jsonEtag(c, { items: all.filter((v) => has(q, v.title, v.topic, v.equipment, v.subtopic)).map((v) => ({ ...v, topic_ids: tOf[v.id] || [] })) }, { maxAge: 30 });
});

// Страница просмотра: видео, описание, материалы темы (документы и другие видео), ручные связи
metroRoutes.get('/videos/:id', async (c) => {
  const id = Number(c.req.param('id')), mode = modeOf(c);
  const data = await cached(c, `video:${id}:${mode}`, async () => {
    const v = await c.env.DB.prepare(`SELECT id, title, topic, subtopic, equipment, media_id, external_url, cover_media_id, description, doc_ids FROM videos WHERE id=? AND section='metro' AND status ${STATUSES[mode]}`).bind(id).first();
    if (!v) return null;
    const docIds = J(v.doc_ids, []);
    const [dr, vr] = await c.env.DB.batch([
      c.env.DB.prepare("SELECT id, code, title FROM documents WHERE status='published' AND id IN (SELECT value FROM json_each(?)) ORDER BY sort, code").bind(JSON.stringify(docIds)),
      c.env.DB.prepare("SELECT id, title, cover_media_id, topic FROM videos WHERE section='metro' AND status='published' AND id<>? AND topic IS ? ORDER BY title LIMIT 12").bind(id, v.topic),
    ]);
    return { video: { ...v, doc_ids: docIds }, documents: dr.results, same_topic: vr.results, relations: (await relationsOf(c.env, 'video', id)).filter((r) => r.status === 'published') };
  });
  if (!data) return c.json({ error: 'Видео не найдено' }, 404);
  return jsonEtag(c, data, { maxAge: 30 });
});

const memosAll = (c, mode) => cached(c, `memos:${mode}`, async () => (await c.env.DB.prepare(`SELECT m.id, m.title, m.equipment, m.text, m.media_id, m.doc_id, m.source_ref, m.status, m.chapter, m.topic, m.sign, m.edition, m.sort, m.updated_at, d.code doc_code
  FROM memos m LEFT JOIN documents d ON d.id=m.doc_id WHERE m.status ${STATUSES[mode]} ORDER BY d.code, m.sort, m.id`).all()).results);
metroRoutes.get('/memos', async (c) => {
  const q = norm(c.req.query('q'));
  // в списке текст памятки не нужен (только название/оборудование/документ) — по нему лишь ищем; сам текст отдаёт /memos/:id
  const items = (await memosAll(c, modeOf(c))).filter((m) => has(q, m.title, m.equipment, m.text, m.doc_code, m.chapter, m.topic, m.sign)).map(({ text, ...m }) => ({ ...m, excerpt: String(text || '').replace(/[#*>\-|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) }));
  return jsonEtag(c, { items }, { maxAge: 30 });
});

metroRoutes.get('/memos/:id', async (c) => {
  const id = Number(c.req.param('id')), mode = modeOf(c);
  const m = await cached(c, `memo:${id}:${mode}`, async () => (await c.env.DB.prepare(`SELECT m.*, d.code doc_code, d.title doc_title FROM memos m LEFT JOIN documents d ON d.id=m.doc_id WHERE m.id=? AND m.status ${STATUSES[mode]}`).bind(id).first()) || null);
  if (!m) return c.json({ error: 'Памятка не найдена' }, 404);
  return jsonEtag(c, { memo: m }, { maxAge: 30 });
});

// ===== Администрирование метро =====
const E = 'metro.edit';
crud(metroRoutes, '/admin/documents', 'documents', ['code', 'title', 'topic', 'equipment', 'edition', 'original_media_id', 'source_note', 'status', 'sort', 'needs_review_note'], { perm: E, order: 'sort, code', search: ['code', 'title', 'topic'], lite: 'code, title', touch: true,
  after: async (c, r, b) => {
    // права по ролям и пометка о новой редакции — одним пакетом (раньше — оператор на каждую роль)
    const stmts = [];
    if (Array.isArray(b.role_ids)) {
      stmts.push(c.env.DB.prepare('DELETE FROM doc_role_access WHERE document_id=? AND role_id NOT IN (SELECT value FROM json_each(?))').bind(r.id, JSON.stringify(b.role_ids.map(Number))));
      stmts.push(c.env.DB.prepare('INSERT OR IGNORE INTO doc_role_access (document_id, role_id) SELECT ?, value FROM json_each(?)').bind(r.id, JSON.stringify(b.role_ids.map(Number))));
    }
    if (b.new_edition) stmts.push(c.env.DB.prepare("UPDATE review_cards SET status='review', review_note=? WHERE doc_id=? AND status='published'").bind(`Вышла новая редакция документа (${b.edition || ''}) — сверьте карточку и вопросы`, r.id));
    if (b.new_edition) stmts.push(c.env.DB.prepare('UPDATE documents SET needs_review_note=? WHERE id=?').bind(`Загружена новая редакция (${b.edition || ''}). Пересмотрите лекцию, конспект, вопросы, памятки и билеты, ссылающиеся на документ.`, r.id));
    if (stmts.length) await c.env.DB.batch(stmts);
  } });
crud(metroRoutes, '/admin/groups', 'doc_groups', ['title', 'doc_ids'], { perm: E, jsonFields: ['doc_ids'], order: 'title', search: ['title'] });
crud(metroRoutes, '/admin/tickets', 'tickets', ['number', 'title', 'note', 'status'], { perm: E, order: 'number', search: ['title', 'number'], lite: 'number, title' });
crud(metroRoutes, '/admin/videos', 'videos', ['section', 'title', 'topic', 'subtopic', 'description', 'equipment', 'media_id', 'cover_media_id', 'external_url', 'doc_ids', 'status'], { perm: E, jsonFields: ['doc_ids'], where: "section='metro'", defaults: { section: 'metro' }, order: 'topic, title', search: ['title', 'topic', 'equipment'] });
crud(metroRoutes, '/admin/memos', 'memos', ['title', 'equipment', 'text', 'media_id', 'doc_id', 'source_ref', 'chapter', 'topic', 'sign', 'edition', 'sort', 'status'], { perm: E, order: 'doc_id, sort, title', search: ['title', 'equipment', 'chapter', 'topic'], touch: true,
  listCols: 'id, title, equipment, media_id, doc_id, source_ref, chapter, topic, sign, edition, sort, status, updated_at' });

metroRoutes.put('/admin/documents/:id/materials/:kind', requirePerm(E), async (c) => {
  const id = Number(c.req.param('id')), kind = c.req.param('kind');
  if (!['lecture', 'summary'].includes(kind)) return c.json({ error: 'kind = lecture | summary' }, 400);
  const { content, status } = await c.req.json();
  if (status === 'published' && !can(c.get('user'), 'metro.publish')) return c.json({ error: 'Нет права публикации' }, 403);
  await c.env.DB.prepare(`INSERT INTO doc_materials (document_id, kind, content, status, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(document_id, kind) DO UPDATE SET content=excluded.content, status=excluded.status, updated_at=excluded.updated_at, ai_generated=CASE WHEN excluded.status='published' THEN 0 ELSE ai_generated END`)
    .bind(id, kind, content || '', status || 'draft', nowIso()).run();
  return c.json({ ok: true });
});

mountTopics(metroRoutes);
mountReview(metroRoutes);
mountReviewAdmin(metroRoutes, 'metro.edit');

// Импорт пакета (формат описан в docs/SETUP.md, раздел «Формат импорта»)
metroRoutes.post('/admin/import', requirePerm(E), async (c) => c.json(await importBundle(c.env, await c.req.json())));

export async function importBundle(env, bundle) {
  const report = { documents: 0, materials: 0, questions: 0, drafts: [], tickets: 0, groups: 0, memos: 0, videos: 0, warnings: [] };
  const docIdByCode = {};
  for (const [i, d] of (bundle.documents || []).entries()) {
    if (!d.code || !d.title) { report.warnings.push(`documents[${i}]: нужны code и title`); continue; }
    const r = await env.DB.prepare(`INSERT INTO documents (code, title, topic, edition, original_media_id, source_note, status, sort) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET title=excluded.title, topic=excluded.topic, edition=excluded.edition,
        original_media_id=COALESCE(excluded.original_media_id, documents.original_media_id), source_note=excluded.source_note, status=excluded.status, sort=excluded.sort, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE documents.title IS NOT excluded.title OR documents.topic IS NOT excluded.topic OR documents.edition IS NOT excluded.edition
        OR (excluded.original_media_id IS NOT NULL AND documents.original_media_id IS NOT excluded.original_media_id)
        OR documents.source_note IS NOT excluded.source_note OR documents.status IS NOT excluded.status OR documents.sort IS NOT excluded.sort
      RETURNING id`).bind(d.code, d.title, d.topic || null, d.edition || null, d.original_media_id || null, d.source_note || null, d.status || 'draft', d.sort ?? i).first()
      // без изменений upsert ничего не пишет и не возвращает строку — id берём выборкой
      || await env.DB.prepare('SELECT id FROM documents WHERE code=?').bind(d.code).first();
    docIdByCode[d.code] = r.id; report.documents++;
    for (const kind of ['lecture', 'summary']) if (typeof d[kind] === 'string') {
      await env.DB.prepare(`INSERT INTO doc_materials (document_id, kind, content, status) VALUES (?,?,?,?) ON CONFLICT(document_id, kind) DO UPDATE SET content=excluded.content, status=excluded.status, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE doc_materials.content IS NOT excluded.content OR doc_materials.status IS NOT excluded.status`)
        .bind(r.id, kind, d[kind], d.materials_status || d.status || 'draft').run();
      report.materials++;
    }
    for (const [j, q] of (d.questions || []).entries()) {
      const ext = q.key || `${d.code}#${j + 1}`;
      const ex = await env.DB.prepare('SELECT id FROM questions WHERE ext_key=?').bind(ext).first();
      const res = await saveQuestion(env, { ...q, section: 'metro', document_id: r.id, ext_key: ext, status: q.status || 'published' }, ex?.id);
      report.questions++;
      if (res.errors.length) report.drafts.push(`${ext}: ${res.errors.join('; ')}`);
    }
  }
  const { results: allDocs } = await env.DB.prepare('SELECT id, code FROM documents').all();
  for (const d of allDocs) docIdByCode[d.code] ??= d.id;
  for (const g of bundle.groups || []) {
    const ids = (g.codes || []).map((c) => docIdByCode[c]).filter(Boolean);
    const ex = await env.DB.prepare('SELECT id FROM doc_groups WHERE title=?').bind(g.title).first();
    if (ex) await env.DB.prepare('UPDATE doc_groups SET doc_ids=?1 WHERE id=?2 AND doc_ids IS NOT ?1').bind(JSON.stringify(ids), ex.id).run();
    else await env.DB.prepare('INSERT INTO doc_groups (title, doc_ids) VALUES (?,?)').bind(g.title, JSON.stringify(ids)).run();
    report.groups++;
  }
  for (const t of bundle.tickets || []) {
    const r = await env.DB.prepare(`INSERT INTO tickets (number, title, note, status) VALUES (?,?,?,?) ON CONFLICT(number) DO UPDATE SET title=excluded.title, note=excluded.note, status=excluded.status
      WHERE tickets.title IS NOT excluded.title OR tickets.note IS NOT excluded.note OR tickets.status IS NOT excluded.status RETURNING id`)
      .bind(t.number, t.title || `Билет №${t.number}`, t.note || null, t.status || 'published').first()
      || await env.DB.prepare('SELECT id FROM tickets WHERE number=?').bind(t.number).first();
    report.tickets++;
    for (const [j, q] of (t.questions || []).entries()) {
      const ext = q.key || `ticket${t.number}#${j + 1}`;
      const ex = await env.DB.prepare('SELECT id FROM questions WHERE ext_key=?').bind(ext).first();
      const res = await saveQuestion(env, { ...q, section: 'metro', ticket_id: r.id, document_id: q.document_code ? docIdByCode[q.document_code] : null, ext_key: ext, status: q.status || 'published' }, ex?.id);
      report.questions++;
      if (res.errors.length) report.drafts.push(`${ext}: ${res.errors.join('; ')}`);
    }
  }
  // памятки (JPEG) и видео: повторный импорт обновляет запись с тем же названием
  for (const m of bundle.memos || []) {
    if (!m.title) continue;
    const docId = m.doc_code ? docIdByCode[m.doc_code] || null : null;
    const ex = await env.DB.prepare('SELECT id FROM memos WHERE title=?').bind(m.title).first();
    const extra = [m.chapter || null, m.topic || null, m.sign || null, m.edition || null, Number(m.sort) || 0, nowIso()];
    if (ex) await env.DB.prepare(`UPDATE memos SET equipment=?1, text=?2, media_id=COALESCE(?3, media_id), doc_id=?4, source_ref=?5, status=?6, chapter=?7, topic=?8, sign=?9, edition=?10, sort=?11, updated_at=?12 WHERE id=?13
      AND (equipment IS NOT ?1 OR text IS NOT ?2 OR (?3 IS NOT NULL AND media_id IS NOT ?3) OR doc_id IS NOT ?4 OR source_ref IS NOT ?5 OR status IS NOT ?6
        OR chapter IS NOT ?7 OR topic IS NOT ?8 OR sign IS NOT ?9 OR edition IS NOT ?10 OR sort IS NOT ?11)`)
      .bind(m.equipment || null, m.text || null, m.media_id || null, docId, m.source_ref || null, m.status || 'published', ...extra, ex.id).run();
    else await env.DB.prepare('INSERT INTO memos (title, equipment, text, media_id, doc_id, source_ref, status, chapter, topic, sign, edition, sort, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(m.title, m.equipment || null, m.text || null, m.media_id || null, docId, m.source_ref || null, m.status || 'published', ...extra).run();
    report.memos++;
  }
  for (const v of bundle.videos || []) {
    if (!v.title) continue;
    const ids = (v.doc_codes || []).map((c) => docIdByCode[c]).filter(Boolean);
    const ex = await env.DB.prepare("SELECT id FROM videos WHERE section='metro' AND title=?").bind(v.title).first();
    if (ex) await env.DB.prepare(`UPDATE videos SET topic=?1, equipment=?2, media_id=COALESCE(?3, media_id), external_url=?4, doc_ids=?5, status=?6 WHERE id=?7
      AND (topic IS NOT ?1 OR equipment IS NOT ?2 OR (?3 IS NOT NULL AND media_id IS NOT ?3) OR external_url IS NOT ?4 OR doc_ids IS NOT ?5 OR status IS NOT ?6)`)
      .bind(v.topic || null, v.equipment || null, v.media_id || null, v.external_url || null, JSON.stringify(ids), v.status || 'published', ex.id).run();
    else await env.DB.prepare("INSERT INTO videos (section, title, topic, equipment, media_id, external_url, doc_ids, status) VALUES ('metro',?,?,?,?,?,?,?)")
      .bind(v.title, v.topic || null, v.equipment || null, v.media_id || null, v.external_url || null, JSON.stringify(ids), v.status || 'published').run();
    report.videos++;
  }
  // темы: [{title, parent, description, missing_sources, sort, codes:[код документа], videos:[название видео], memos:[название памятки]}]
  if (Array.isArray(bundle.topics)) {
    const { results: vids } = await env.DB.prepare("SELECT id, title FROM videos WHERE section='metro'").all();
    const { results: mems } = await env.DB.prepare('SELECT id, title FROM memos').all();
    const vid = Object.fromEntries(vids.map((v) => [v.title, v.id])), mem = Object.fromEntries(mems.map((m) => [m.title, m.id]));
    const tid = {};
    for (const [i, t] of bundle.topics.entries()) {
      const parent = t.parent ? tid[t.parent] ?? (await env.DB.prepare("SELECT id FROM topics WHERE section='metro' AND title=?").bind(t.parent).first())?.id ?? null : null;
      const ex = await env.DB.prepare("SELECT id FROM topics WHERE section='metro' AND title=? AND parent_id IS ?").bind(t.title, parent).first();
      const id = ex ? ex.id : (await env.DB.prepare("INSERT INTO topics (section, parent_id, title, description, missing_sources, sort) VALUES ('metro',?,?,?,?,?) RETURNING id").bind(parent, t.title, t.description || null, t.missing_sources || null, t.sort ?? i).first()).id;
      if (ex) await env.DB.prepare('UPDATE topics SET description=?1, missing_sources=?2, sort=?3 WHERE id=?4 AND (description IS NOT ?1 OR missing_sources IS NOT ?2 OR sort IS NOT ?3)').bind(t.description || null, t.missing_sources || null, t.sort ?? i, id).run();
      tid[t.title] = id;
      const items = [...(t.codes || []).map((c) => ['document', docIdByCode[c]]), ...(t.videos || []).map((v) => ['video', vid[v]]), ...(t.memos || []).map((m) => ['memo', mem[m]])].filter((x) => x[1]);
      // разница вместо «удалить всё и вставить заново»: пишутся только убранные и новые привязки
      const js = JSON.stringify(items);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM topic_items WHERE topic_id=?1 AND NOT EXISTS (SELECT 1 FROM json_each(?2) j WHERE json_extract(j.value,'$[0]')=topic_items.kind AND json_extract(j.value,'$[1]')=topic_items.item_id)").bind(id, js),
        env.DB.prepare("INSERT OR IGNORE INTO topic_items (topic_id, kind, item_id) SELECT ?, json_extract(value,'$[0]'), json_extract(value,'$[1]') FROM json_each(?)").bind(id, js),
      ]);
      report.topics = (report.topics || 0) + 1;
    }
  }
  // снять с публикации вопросы документа, которых больше нет в пакете (ключи изменились или вопрос удалён)
  for (const p of bundle.prune || []) {
    const docId = docIdByCode[p.code];
    if (!docId || !Array.isArray(p.keys)) continue;
    const r = await env.DB.prepare("UPDATE questions SET status='unpublished' WHERE document_id=? AND ticket_id IS NULL AND status!='unpublished' AND ext_key NOT IN (SELECT value FROM json_each(?))")
      .bind(docId, JSON.stringify(p.keys)).run();
    report.archived = (report.archived || 0) + (r.meta?.changes || 0);
  }
  return report;
}
