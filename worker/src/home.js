// Общие сервисы главной (ТЗ «Что добавить»): B0 одно актуальное действие, B8 «Сообщить о неточности», B9 поиск в шапке.
import { Hono } from 'hono';
import { requireAuth, can } from './auth.js';
import { cached } from './cache.js';
import { J, nowIso } from './util.js';
import { docRoleMap, docAccessibleFor } from './content.js';
import { allNodes, nodeAllowed } from './nodes.js';
import { mistakesOf } from './testing.js';
import { searchInstr } from './docsearch.js';
import { normCodes, correct, vocabOf, DEFAULT_INSTR_SYN } from '../../web/src/lib/docsearch.js';

const setting = (c, key, def) => cached(c, 'set:' + key, async () => J((await c.env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first())?.value, def));

// ===== B8: сообщить о неточности =====
export const feedbackRoutes = new Hono();
feedbackRoutes.use('*', requireAuth());
const FB_KINDS = ['question', 'lecture', 'map', 'memo', 'shift', 'handbook', 'node', 'video', 'change', 'schedule', 'station', 'pay', 'safety', 'about', 'other'];
const isFbAdmin = (u) => can(u, 'admin.users') || can(u, 'metro.edit') || can(u, 'football.edit') || u.is_owner;
feedbackRoutes.post('/', async (c) => {
  const u = c.get('user');
  const b = await c.req.json();
  const text = String(b.text || '').trim();
  if (text.length < 3) return c.json({ error: 'Опишите неточность (хотя бы несколько слов)' }, 400);
  // защита от потока: не больше 30 сообщений в сутки от одного человека
  const n = await c.env.DB.prepare("SELECT COUNT(*) n FROM feedback WHERE user_id=? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')").bind(u.id).first();
  if (n.n >= 30) return c.json({ error: 'Слишком много сообщений за сутки — попробуйте завтра' }, 429);
  const kind = FB_KINDS.includes(b.kind) ? b.kind : 'other';
  await c.env.DB.prepare('INSERT INTO feedback (user_id, kind, ref, version, page, context, text) VALUES (?,?,?,?,?,?,?)')
    .bind(u.id, kind, b.ref == null ? null : String(b.ref).slice(0, 100), b.version == null ? null : String(b.version).slice(0, 50), String(b.page || '').slice(0, 300), JSON.stringify(b.context || {}).slice(0, 2000), text.slice(0, 3000)).run();
  return c.json({ ok: true });
});
feedbackRoutes.get('/mine', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id, kind, page, text, status, resolution, created_at, resolved_at FROM feedback WHERE user_id=? ORDER BY id DESC LIMIT 50').bind(c.get('user').id).all();
  return c.json({ items: results });
});
feedbackRoutes.get('/admin', async (c) => {
  if (!isFbAdmin(c.get('user'))) return c.json({ error: 'Недостаточно прав' }, 403);
  const st = c.req.query('status');
  const { results } = await c.env.DB.prepare(`SELECT f.*, u.full_name, r.full_name resolver FROM feedback f LEFT JOIN users u ON u.id=f.user_id LEFT JOIN users r ON r.id=f.resolved_by
    WHERE (?1 IS NULL OR f.status=?1) ORDER BY CASE f.status WHEN 'new' THEN 0 WHEN 'work' THEN 1 ELSE 2 END, f.id DESC LIMIT 300`).bind(st || null).all();
  const { results: cnt } = await c.env.DB.prepare('SELECT status, COUNT(*) n FROM feedback GROUP BY status').all();
  return c.json({ items: results.map((r) => ({ ...r, context: J(r.context, {}) })), counts: Object.fromEntries(cnt.map((r) => [r.status, r.n])) });
});
feedbackRoutes.put('/admin/:id', async (c) => {
  const u = c.get('user');
  if (!isFbAdmin(u)) return c.json({ error: 'Недостаточно прав' }, 403);
  const b = await c.req.json();
  if (!['new', 'work', 'done', 'rejected'].includes(b.status)) return c.json({ error: 'Неизвестный статус' }, 400);
  const res = b.resolution == null ? null : String(b.resolution).slice(0, 2000);
  // материалы не меняются автоматически: только статус и комментарий в очереди
  await c.env.DB.prepare(`UPDATE feedback SET status=?1, resolution=?2, resolved_by=?3, resolved_at=CASE WHEN ?1 IN ('done','rejected') THEN ?4 ELSE NULL END
    WHERE id=?5 AND (status IS NOT ?1 OR resolution IS NOT ?2)`).bind(b.status, res, u.id, nowIso(), Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});

// ===== B0 + B9 =====
export const homeRoutes = new Hono();
homeRoutes.use('*', requireAuth());

/** Одно актуальное действие для главной (пусто — блок скрыт). Учитывает выбранный раздел (?section=metro|football). */
homeRoutes.get('/action', async (c) => {
  const u = c.get('user'), want = c.req.query('section');
  const out = [];
  if (u.sections.has('football') && want !== 'metro') {
    const now = nowIso(), soon = new Date(Date.now() + 7 * 86400e3).toISOString();
    const { results } = await c.env.DB.prepare(`SELECT a.role, a.position_id, p.title position, m.id match_id, m.title, m.starts_at, m.meta FROM assignments a JOIN matches m ON m.id=a.match_id JOIN positions p ON p.id=a.position_id
      WHERE a.user_id=? AND m.starts_at > ? AND m.starts_at < ? AND COALESCE(m.status,'published')='published' ORDER BY m.starts_at LIMIT 3`).bind(u.id, now, soon).all();
    const r = results[0];
    if (r) {
      const lead = ['supervisor', 'manager', 'teamlead'].includes(r.role);
      out.push(lead
        ? { section: 'football', title: `Проверить готовность ${r.position}`, sub: `${r.title} · ${r.starts_at}`, link: `/volunteer/football/match/${r.match_id}/ready?position=${r.position_id}`, icon: 'check' }
        : { section: 'football', title: 'Посмотреть место сбора', sub: `${r.title} · ${r.position}`, link: `/volunteer/football/match/${r.match_id}/myshift`, icon: 'pin' });
    }
  }
  if (u.sections.has('metro') && want !== 'football') {
    const list = await mistakesOf(c.env, u);
    const topics = new Set(list.map((m) => m.topic || m.doc_code || m.document_id)).size;
    if (list.length) out.push({ section: 'metro', title: `Повторить ${topics} ${plural(topics, 'тему', 'темы', 'тем')}`, sub: `${list.length} ${plural(list.length, 'ошибка', 'ошибки', 'ошибок')} из прошлых попыток`, link: '/metro/repeat?mode=mistakes', icon: 'repeat' });
  }
  return c.json({ action: out[0] || null, more: out.slice(1) });
});
function plural(n, a, b, d) { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : d; }

// --- поиск ---
const LAT = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'п', t: 'т', x: 'х', y: 'у' };
/** Нормализация: регистр, ё/е, латиница-двойник в кодах («35P» = «35П»), пробелы между цифрой и буквой («35 п»), лишние знаки */
export function normQ(s) {
  let x = String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"'.,:;!?()[\]{}]/g, ' ');
  x = x.replace(/(\d)\s+(?=[a-zа-я](\s|$))/g, '$1').replace(/(^|\s)(\d+)([a-z]+)(?=\s|$)/g, (m, s0, d, l) => s0 + d + l.replace(/[a-z]/g, (ch) => LAT[ch] || ch)).replace(/\b(\d+)([a-z]+)\b/g, (m, d, l) => d + l.replace(/[a-z]/g, (ch) => LAT[ch] || ch));
  return normCodes(x.replace(/\s+/g, ' ').trim());
}
const DEFAULT_SYN = [['гейт', 'gate', 'ворота', 'вход'], ['баранки', 'баранка', 'обороты', 'оборот'], ['сбор', 'место сбора', 'явка'], ['смена', 'смены', 'разъяснение'], ['памятка', 'памятки'], ['лекция', 'конспект']];
const STOP = new Set(['где', 'как', 'что', 'на', 'в', 'и', 'по', 'для', 'к', 'о', 'об', 'у', 'мой', 'моя', 'мои']);
/** Варианты слова: синонимы владельца + исправление опечатки по словарю названий (и жаргона инструкций). */
export function expandTerms(q, syn, vocab = null) {
  const words = normQ(q).split(' ').filter((w) => w && !STOP.has(w));
  return words.map((w) => {
    const g = syn.find((row) => row.some((s) => { const n = normQ(s); return n === w || (w.length >= 4 && n.startsWith(w.slice(0, -1))); }));
    const alts = new Set(g ? [w, ...g.map(normQ)] : [w]);
    if (vocab) for (const f of correct(w, vocab)) alts.add(f);
    return [...alts];
  });
}
const searchIndex = (c) => cached(c, 'search:index:v2', async () => {
  const q = (sql) => c.env.DB.prepare(sql);
  const [d, m, v, t, e, mt, p] = await c.env.DB.batch([
    q("SELECT id, code, title FROM documents WHERE status='published'"),
    q("SELECT id, title, equipment, doc_id, chapter, topic FROM memos WHERE status='published'"),
    q("SELECT id, title, topic, subtopic FROM videos WHERE section='metro' AND status='published'"),
    q("SELECT id, number, title FROM tickets WHERE status='published'"),
    q("SELECT id, code, variant, title FROM shift_explanations WHERE status IN ('published','unclear')"),
    q("SELECT id, title, teams, venue, starts_at, meta FROM matches WHERE COALESCE(status,'published')='published' ORDER BY starts_at DESC LIMIT 200"),
    q('SELECT id, title FROM positions'),
  ]);
  const items = [];
  for (const x of d.results) items.push({ s: 'metro', k: 'doc', id: x.id, doc: x.id, t: `${x.code} ${x.title}`, h: `#/metro/doc/${x.id}`, g: 'Инструкции' });
  for (const x of m.results) items.push({ s: 'metro', k: 'memo', id: x.id, doc: x.doc_id, t: x.title, x: [x.equipment, x.chapter, x.topic].filter(Boolean).join(' '), h: `#/metro/memo/${x.id}`, g: 'Памятки' });
  for (const x of v.results) items.push({ s: 'metro', k: 'video', id: x.id, t: x.title, x: [x.topic, x.subtopic].filter(Boolean).join(' '), h: `#/metro/video/${x.id}`, g: 'Видео' });
  for (const x of t.results) items.push({ s: 'metro', k: 'ticket', id: x.id, t: `Билет ${x.number}. ${x.title}`, h: `#/metro/ticket/${x.id}`, g: 'Билеты' });
  for (const x of e.results) items.push({ s: 'metro', k: 'shift', id: x.id, t: `${x.code}${x.variant ? ` (${x.variant})` : ''} — разъяснение смены`, x: `${x.title || ''} обороты баранки`, h: `#/metro/explain/${x.id}`, g: 'Разъяснения смен' });
  for (const x of mt.results) { const me = J(x.meta, {}); items.push({ s: 'football', k: 'match', id: x.id, t: x.title, x: [x.teams, x.venue, me.gather_place, me.opponent].filter(Boolean).join(' '), h: `#/volunteer/football/match/${x.id}`, g: 'Матчи', at: x.starts_at }); }
  for (const x of p.results) items.push({ s: 'football', k: 'position', id: x.id, t: `Позиция ${x.title}`, x: 'сбор место', h: `#/volunteer/football/position/${x.id}`, g: 'Позиции' });
  const list = items.map((it) => ({ ...it, n: normQ(`${it.t} ${it.x || ''}`) }));
  // словарь для опечаток в названиях: короткие слова из индекса + жаргон инструкций (без повторного обхода лекций)
  const vocab = vocabOf(list.map((it) => `${it.t} ${it.x || ''}`).concat(DEFAULT_SYN.flat(), DEFAULT_INSTR_SYN.flat()));
  return { items: list, vocab };
}, { ttl: 900 });

homeRoutes.get('/search', async (c) => {
  const u = c.get('user'), raw = String(c.req.query('q') || '').slice(0, 100), scope = c.req.query('section');
  if (normQ(raw).length < 2) return c.json({ items: [], groups: [] });
  const wantInstr = (u.sections.has('metro') || can(u, 'metro.edit')) && scope !== 'football';
  const [pack, roleMap, nodes, syn, instr] = await Promise.all([
    searchIndex(c), docRoleMap(c), allNodes(c), setting(c, 'search', {}),
    wantInstr ? searchInstr(c, raw, { limit: 5 }).catch((e) => { console.warn('home_search instr', e?.message); return { items: [], terms: [] }; }) : Promise.resolve(null),
  ]);
  const idx = Array.isArray(pack) ? pack : pack.items; const typoVocab = Array.isArray(pack) ? null : pack.vocab;
  const terms = expandTerms(raw, [...DEFAULT_SYN, ...(Array.isArray(syn.synonyms) ? syn.synonyms : [])], typoVocab);
  if (!terms.length && !(instr?.items || []).length) return c.json({ items: [], groups: [] });
  const pool = [...idx];
  for (const n of nodes) if (n.status === 'published') pool.push({ s: 'node', k: 'node', id: n.id, t: n.title, n: normQ(`${n.title} ${n.description || ''} ${J(n.labels, []).join(' ')}`), h: `#/s/${n.id}`, g: 'Разделы' });
  // права проверяются ДО показа: закрытые материалы не попадают в выдачу даже названием
  const ok = (it) => it.s === 'node' ? nodeAllowed(u, nodes, it.id)
    : it.s === 'metro' ? u.sections.has('metro') && (!it.doc || docAccessibleFor(u, roleMap, it.doc))
    : it.s === 'football' ? u.sections.has('football') : false;
  const scored = [];
  for (const it of pool) {
    if (scope && it.s !== scope && it.s !== 'node') continue;
    let sc = 0, all = true;
    for (const alts of terms) { const hit = alts.find((a) => it.n.includes(a)); if (!hit) { all = false; break; } sc += it.n.startsWith(hit) ? 3 : new RegExp(`(^|\\s)${hit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(it.n) ? 2 : 1; }
    if (all && ok(it)) scored.push({ ...it, sc });
  }
  scored.sort((a, b) => b.sc - a.sc || a.t.localeCompare(b.t, 'ru'));
  const titled = scored.slice(0, 40).map(({ n, sc, doc, ...it }) => it);
  // пункты инструкций — сверху, со ссылкой на раздел и короткой выдержкой «что делать»
  const instrItems = (instr?.items || []).map((it) => {
    const sect = String(it.section || it.doc_title || '').split(' / ').pop();
    // если пункт лежит внутри длинного раздела, заголовок берём из выдержки (номер пункта и суть неисправности)
    const near = (it.excerpt || '').match(/(\d+(?:\.\d+){1,3})\.\s+(.{8,110})/);
    const cl = near ? near[1] : it.clause;
    let tail = near ? near[2].replace(/\s+/g, ' ').trim() : sect;
    if (tail && !/[.!?…]$/.test(tail) && near && near[2].length >= 110) tail += '…';
    const title = `${it.doc_code}${cl ? ' · п. ' + cl : ''}${tail ? ' — ' + tail : ''}`;
    return { s: 'metro', k: 'instr', id: `${it.doc_id}:${it.anchor || it.clause || ''}`, t: title, x: it.excerpt || '', h: `#/metro/doc/${it.doc_id}${it.anchor ? '?h=' + encodeURIComponent(it.anchor) : ''}`, g: 'Неисправности и инструкции' };
  });
  const items = [...instrItems, ...titled];
  const groups = [...new Set(items.map((i) => i.s))];
  const fixed = (instr?.terms || []).filter((t) => t.fixed?.length);
  return c.json({ items, groups, sections: groups.length > 1 ? groups : null, terms: fixed, instr_ms: instr?.ms });
});
