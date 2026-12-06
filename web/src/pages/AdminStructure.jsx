// Администрирование → Структура сайта: дерево направлений, разделов и страниц; создание, перенос, порядок, публикация,
// блоки содержимого, права и предпросмотр под ролью на телефоне. Системный вход в управление всегда доступен владельцу.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Field, Loading, ErrorBox, Empty, Icon, Badge, Modal, FileUpload, toast, navigate, useAsync } from '../ui.jsx';
import { IconPicker } from '../lib/iconpicker.jsx';
import { NodeBlocks } from './Nodes.jsx';
import { useTiles } from '../lib/registry.js';

const ST = { draft: ['Черновик', 'gray'], published: ['Опубликован', 'green'], hidden: ['Скрыт', 'orange'], archived: ['В архиве', 'gray'] };
const BLOCKS = [['menu', 'Меню подразделов'], ['text', 'Текстовая страница'], ['files', 'Файловая библиотека'], ['lessons', 'Каталог уроков'], ['videos', 'Видео'], ['memos', 'Памятки'], ['tests', 'Тесты'], ['links', 'Ссылки']];
const SYS = [['metro', 'Метрополитен', 'train'], ['football', 'Футбол', 'ball'], ['admin', 'Администрирование', 'gear']];
const ADMIN_PAGES = ['Пользователи', 'Роли', 'Медиатека', 'Оформление', 'Метрополитен', 'Футбол', 'Структура сайта'];
const uid = () => Math.random().toString(36).slice(2, 9);

export function AdminStructure() {
  const { settings, query } = useApp();
  const metroT = useTiles('metro'), footT = useTiles('football');
  const r = useAsync(() => api('/api/admin/nodes'), []);
  const [edit, setEdit] = useState(null), [open, setOpen] = useState({ metro: true, football: true, root: true });
  useEffect(() => { if (query.node && r.data) { const n = r.data.nodes.find((x) => x.id === Number(query.node)); if (n) setEdit(n); } }, [r.data]);
  if (r.loading) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} />;
  const { nodes, roles, users } = r.data;
  const kids = (p) => nodes.filter((n) => n.parent === p).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const reorder = async (p, id, d) => { const list = kids(p).map((n) => n.id); const i = list.indexOf(id), j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; await api('/api/admin/nodes/reorder', { method: 'POST', body: { ids: list } }); r.reload(); };
  const setStatus = async (n, status) => { await api('/api/admin/nodes/' + n.id, { method: 'PUT', body: { status } }); toast(ST[status][0]); r.reload(); };
  const Row = ({ n, depth }) => (<>
    <div class="tree-row" style={{ paddingLeft: 8 + depth * 18 }}>
      <button class="icon-btn" aria-label="Развернуть" onClick={() => setOpen({ ...open, ['n' + n.id]: !open['n' + n.id] })} disabled={!kids('n' + n.id).length}>{kids('n' + n.id).length ? (open['n' + n.id] ? '▾' : '▸') : '·'}</button>
      <span class="tree-ic" style={{ background: n.accent || 'var(--accent)', color: n.icon_color || '#fff' }}>{n.image_url ? <img src={n.image_url} alt="" /> : <Icon name={n.icon || 'tb:folder'} size={18} />}</span>
      <a class="grow tree-title" href={`#/s/${n.id}`}>{n.title}</a><Badge tone={ST[n.status][1]}>{ST[n.status][0]}</Badge>
      <span class="tree-act">
        <button class="icon-btn" aria-label="Выше" onClick={() => reorder(n.parent, n.id, -1)}>↑</button><button class="icon-btn" aria-label="Ниже" onClick={() => reorder(n.parent, n.id, 1)}>↓</button>
        <button class="icon-btn" title="Подраздел" aria-label="Создать подраздел" onClick={() => setEdit({ parent: 'n' + n.id, status: 'draft', blocks: [], labels: [], roles: [], user_ids: [] })}>＋</button>
        <button class="btn btn-secondary" onClick={() => setEdit(n)}>Изменить</button>
        {n.status !== 'published' ? <button class="btn btn-ghost" onClick={() => setStatus(n, 'published')}>Опубликовать</button> : <button class="btn btn-ghost" onClick={() => setStatus(n, 'hidden')}>Скрыть</button>}
      </span>
    </div>
    {open['n' + n.id] && kids('n' + n.id).map((k) => <Row key={k.id} n={k} depth={depth + 1} />)}
  </>);
  return (
    <div class="container wide">
      <Header title="Структура сайта" back="/admin" right={<Btn onClick={() => setEdit({ parent: 'root', status: 'draft', blocks: [{ id: uid(), type: 'menu', title: '' }], labels: [], roles: [], user_ids: [] })}>+ Новый раздел</Btn>} />
      <p class="muted small">Дерево сайта. Направления «Метрополитен», «Футбол» и «Администрирование» — системные: их плитки переименовываются, скрываются и упорядочиваются в «Оформлении → Плитки». Собственные разделы можно создать на верхнем уровне (плитка на главной) или внутри направления. Связи с материалами, результатами и правами хранятся по номеру раздела и при переносе сохраняются.</p>
      <Card class="tree">
        {SYS.map(([k, t, ic]) => <div key={k}>
          <div class="tree-row sys"><button class="icon-btn" aria-label="Развернуть" onClick={() => setOpen({ ...open, [k]: !open[k] })}>{open[k] ? '▾' : '▸'}</button><span class="tree-ic"><Icon name={ic} size={18} /></span><b class="grow">{t}</b><Badge tone="blue">системный</Badge>
            {k !== 'admin' && <button class="icon-btn" title="Подраздел" aria-label="Создать подраздел" onClick={() => setEdit({ parent: k, status: 'draft', blocks: [{ id: uid(), type: 'text', title: '', md: '' }], labels: [], roles: [], user_ids: [] })}>＋</button>}</div>
          {open[k] && <>
            {k === 'admin' ? ADMIN_PAGES.map((p) => <div class="tree-row sub" key={p} style="padding-left:44px"><span class="muted">▫</span> {p}</div>)
              : (k === 'metro' ? metroT : footT).map((t) => <div class="tree-row sub" key={t.id} style="padding-left:44px"><Icon name={t.icon || 'info'} size={16} /> <span class="grow">{t.title}</span>{t.visible === false && <Badge tone="gray">скрыта</Badge>}<a class="small" href="#/admin/registry">плитка в «Оформлении»</a></div>)}
            {kids(k).map((n) => <Row key={n.id} n={n} depth={1} />)}
          </>}
        </div>)}
        <div class="tree-row sys"><button class="icon-btn" aria-label="Развернуть" onClick={() => setOpen({ ...open, root: !open.root })}>{open.root ? '▾' : '▸'}</button><span class="tree-ic"><Icon name="home" size={18} /></span><b class="grow">Собственные разделы на главной</b></div>
        {open.root && (kids('root').length ? kids('root').map((n) => <Row key={n.id} n={n} depth={1} />) : <div class="muted small" style="padding:8px 44px">Пока нет. Нажмите «+ Новый раздел».</div>)}
      </Card>
      {edit && <NodeEditor node={edit} nodes={nodes} roles={roles} users={users} onClose={() => { setEdit(null); if (query.node) navigate('/admin/structure'); }} onSaved={() => { setEdit(null); r.reload(); }} />}
    </div>
  );
}

function NodeEditor({ node, nodes, roles, users, onClose, onSaved }) {
  const [n, setN] = useState({ title: '', description: '', icon: 'tb:folder', accent: '', kind: 'menu', sort: 0, ...node });
  const [pick, setPick] = useState(false), [busy, setBusy] = useState(false), [prevRole, setPrevRole] = useState(''), [visible, setVisible] = useState(null), [uq, setUq] = useState('');
  const set = (p) => setN({ ...n, ...p });
  const parents = [['root', 'Главная (верхний уровень)'], ['metro', 'Метрополитен'], ['football', 'Футбол'], ...nodes.filter((x) => x.id !== n.id && x.status !== 'archived').map((x) => ['n' + x.id, '— ' + x.title])];
  const save = async (status) => {
    if (!n.title.trim()) { toast('Укажите название', 'err'); return; }
    setBusy(true);
    try {
      const body = { ...n, ...(status ? { status } : {}) }; delete body.image_url; delete body.id; delete body.created_at; delete body.updated_at;
      if (n.id) await api('/api/admin/nodes/' + n.id, { method: 'PUT', body }); else { const r = await api('/api/admin/nodes', { method: 'POST', body }); n.id = r.id; }
      toast(status === 'published' ? 'Раздел опубликован — он появится у пользователей с доступом без пересборки сайта' : 'Сохранено'); onSaved();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const del = async () => { if (!confirm(n.status === 'draft' ? 'Удалить черновик раздела?' : 'Раздел будет перенесён в архив. Продолжить?')) return; try { await api('/api/admin/nodes/' + n.id, { method: 'DELETE' }); onSaved(); } catch (e) { toast(e.message, 'err'); } };
  const updB = (i, p) => set({ blocks: n.blocks.map((b, j) => (j === i ? { ...b, ...p } : b)) });
  const moveB = (i, d) => { const a = [...n.blocks]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set({ blocks: a }); };
  const checkRole = async (v) => { setPrevRole(v); if (!v || !n.id) { setVisible(null); return; } const r = await api('/api/admin/nodes/preview?' + (v.startsWith('u') ? 'user_id=' + v.slice(1) : 'role_id=' + v)); setVisible(r.visible.includes(n.id)); };
  const ulist = users.filter((u) => !uq || u.full_name.toLowerCase().includes(uq.toLowerCase())).slice(0, 30);
  return (
    <Modal title={n.id ? `Раздел «${n.title}»` : 'Новый раздел'} onClose={onClose} wide>
      <div class="node-ed">
        <div>
          <Field label="Название"><input value={n.title} onInput={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Короткое описание"><input value={n.description || ''} onInput={(e) => set({ description: e.target.value })} /></Field>
          <Field label="Родительский раздел"><select value={n.parent} onChange={(e) => set({ parent: e.target.value })}>{parents.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
          <Field label="Короткие подписи на плитке" hint="Например «Арена», «Обучение», «Тесты». Подпись можно связать с подразделом — недоступный пользователю подраздел не откроется.">
            {(n.labels || []).map((l, i) => <div class="row" key={i} style="gap:6px;margin-bottom:4px"><input value={l.text} onInput={(e) => set({ labels: n.labels.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} style="flex:1" aria-label="Подпись" />
              <select value={l.node_id || ''} onChange={(e) => set({ labels: n.labels.map((x, j) => (j === i ? { ...x, node_id: Number(e.target.value) || null } : x)) })} aria-label="Подраздел"><option value="">без ссылки</option>{nodes.filter((x) => x.parent === 'n' + n.id).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>
              <button class="icon-btn" aria-label="Удалить" onClick={() => set({ labels: n.labels.filter((_, j) => j !== i) })}>✕</button></div>)}
            <Btn kind="ghost" onClick={() => set({ labels: [...(n.labels || []), { text: '' }] })}>+ Подпись</Btn>
          </Field>
          <div class="row wrap" style="gap:10px">
            <Btn kind="secondary" onClick={() => setPick(true)}><Icon name={n.icon || 'tb:folder'} size={20} /> Иконка или фото</Btn>
            <label class="color-pick"><input type="color" value={n.accent || '#0a5bd8'} onInput={(e) => set({ accent: e.target.value })} /><span>Цвет акцента</span></label>
            <Field label="Порядок"><input type="number" value={n.sort || 0} onInput={(e) => set({ sort: Number(e.target.value) || 0 })} style="width:90px" /></Field>
          </div>
          <h3>Права</h3>
          <p class="small muted">{n.parent === 'root' ? 'Раздел верхнего уровня виден только выбранным ролям и людям (владелец видит всегда).' : 'Пусто — доступ как у родителя. Иначе — только выбранным ролям и людям.'} Публикация не открывает закрытые файлы других разделов.</p>
          <div class="chips">{roles.map((ro) => <label key={ro.id} class={`chip ${n.roles.includes(ro.id) ? 'on' : ''}`}><input type="checkbox" checked={n.roles.includes(ro.id)} onChange={(e) => set({ roles: e.target.checked ? [...n.roles, ro.id] : n.roles.filter((x) => x !== ro.id) })} /> {ro.title} <span class="muted small">({ro.section})</span></label>)}</div>
          <Field label="Отдельные пользователи"><input type="search" placeholder="Найти по ФИО" value={uq} onInput={(e) => setUq(e.target.value)} /></Field>
          <div class="chips">{n.user_ids.map((id) => <span class="chip on" key={id}>{users.find((u) => u.id === id)?.full_name || '#' + id}<button aria-label="Убрать" onClick={() => set({ user_ids: n.user_ids.filter((x) => x !== id) })}>✕</button></span>)}</div>
          {uq && <div class="list">{ulist.filter((u) => !n.user_ids.includes(u.id)).map((u) => <button key={u.id} class="list-item" onClick={() => { set({ user_ids: [...n.user_ids, u.id] }); setUq(''); }}>+ {u.full_name}</button>)}</div>}
          <h3>Блоки страницы</h3>
          {n.blocks.map((b, i) => <BlockEd key={b.id} b={b} nodeId={n.id} onChange={(p) => updB(i, p)} onUp={() => moveB(i, -1)} onDown={() => moveB(i, 1)} onDelete={() => set({ blocks: n.blocks.filter((_, j) => j !== i) })} />)}
          <div class="row wrap" style="gap:6px">{BLOCKS.map(([t, l]) => <Btn key={t} kind="secondary" onClick={() => set({ blocks: [...n.blocks, { id: uid(), type: t, title: l === 'Меню подразделов' ? '' : l, visible: true }] })}>+ {l}</Btn>)}</div>
          {!n.id && <p class="small muted">Файлы можно загрузить после первого сохранения раздела (они получат его права доступа).</p>}
        </div>
        <div class="node-prev">
          <div class="small muted">Предпросмотр на телефоне</div>
          <select value={prevRole} onChange={(e) => checkRole(e.target.value)} aria-label="Под ролью"><option value="">Как владелец</option>{roles.map((ro) => <option key={ro.id} value={String(ro.id)}>Роль: {ro.title}</option>)}{n.user_ids.map((id) => <option key={id} value={'u' + id}>Пользователь: {users.find((u) => u.id === id)?.full_name}</option>)}</select>
          {visible !== null && <div class={visible ? 'ok' : 'error'}>{visible ? 'Раздел будет виден' : 'Раздел будет скрыт (или не опубликован)'} — по сохранённой версии</div>}
          <div class="phone-frame prev-page"><div class="tiles tiles-l"><button class="tile"><span class="tile-icon" style={{ backgroundColor: n.accent || undefined, color: n.icon_color || undefined }}><Icon name={n.icon || 'tb:folder'} size={String(n.icon).startsWith('train:') ? 56 : 34} /></span><span class="tile-text"><span class="tile-title">{n.title || 'Название'}</span><span class="tile-cap">{n.description || (n.labels || []).map((l) => l.text).join(' · ')}</span></span></button></div>
            <div class="container"><h2>{n.title}</h2><NodeBlocks preview data={{ node: n, children: nodes.filter((x) => x.parent === 'n' + n.id), media: {}, tests: {}, videos: {}, memos: {} }} /></div></div>
        </div>
      </div>
      <div class="row wrap" style="gap:8px;justify-content:flex-end;margin-top:12px">
        {n.id && <Btn kind="ghost" onClick={del}>{n.status === 'draft' ? 'Удалить' : 'В архив'}</Btn>}
        <Btn kind="secondary" disabled={busy} onClick={() => save()}>Сохранить черновик</Btn>
        <Btn disabled={busy} onClick={() => save('published')}>Опубликовать</Btn>
      </div>
      {pick && <IconPicker value={n} onChange={(v) => set({ icon: v.icon, icon_color: v.icon_color, accent: v.icon_bg || n.accent, image_media_id: v.image_media_id })} onClose={() => setPick(false)} />}
    </Modal>
  );
}

function Pick({ url, label, sel, onChange, map }) {
  const r = useAsync(() => api(url), [url]);
  const items = r.data ? map(r.data) : [];
  const [q, setQ] = useState('');
  return (<div><input type="search" placeholder={label} value={q} onInput={(e) => setQ(e.target.value)} style="width:100%" />
    <div class="chips">{sel.map((id) => <span class="chip on" key={id}>{items.find((x) => x.id === id)?.title || '#' + id}<button aria-label="Убрать" onClick={() => onChange(sel.filter((x) => x !== id))}>✕</button></span>)}</div>
    {q && <div class="list">{items.filter((x) => !sel.includes(x.id) && x.title.toLowerCase().includes(q.toLowerCase())).slice(0, 12).map((x) => <button class="list-item" key={x.id} onClick={() => { onChange([...sel, x.id]); setQ(''); }}>+ {x.title}</button>)}</div>}</div>);
}
function BlockEd({ b, nodeId, onChange, onUp, onDown, onDelete }) {
  return (<div class="tile-edit">
    <div class="row wrap" style="gap:6px"><b>{BLOCKS.find((x) => x[0] === b.type)?.[1]}</b><input value={b.title || ''} placeholder="Заголовок блока" onInput={(e) => onChange({ title: e.target.value })} style="flex:1;min-width:140px" />
      <label class="row"><input type="checkbox" checked={b.visible !== false} onChange={(e) => onChange({ visible: e.target.checked })} /> виден</label>
      <button class="icon-btn" aria-label="Выше" onClick={onUp}>↑</button><button class="icon-btn" aria-label="Ниже" onClick={onDown}>↓</button><button class="icon-btn" aria-label="Удалить блок" onClick={onDelete}>✕</button></div>
    {b.type === 'text' && <textarea rows={6} value={b.md || ''} onInput={(e) => onChange({ md: e.target.value })} placeholder="Текст (Markdown: # заголовок, **жирный**, - список)" />}
    {b.type === 'files' && <div>{(b.files || []).map((f, i) => <div class="row" key={f.media_id} style="gap:6px"><Icon name="doc" size={16} /><input value={f.title || ''} onInput={(e) => onChange({ files: b.files.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} style="flex:1" /><button class="icon-btn" aria-label="Убрать" onClick={() => onChange({ files: b.files.filter((_, j) => j !== i) })}>✕</button></div>)}
      {nodeId ? <FileUpload section={'n' + nodeId} accept="application/pdf,image/*,video/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx" label="+ Загрузить файл" onDone={(m) => onChange({ files: [...(b.files || []), { media_id: m.id, title: m.filename }] })} /> : <span class="small muted">Сохраните раздел, чтобы загружать файлы</span>}</div>}
    {b.type === 'links' && <div>{(b.links || []).map((l, i) => <div class="row" key={i} style="gap:6px;margin-bottom:4px"><input value={l.title} placeholder="Название" onInput={(e) => onChange({ links: b.links.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} /><input value={l.url} placeholder="https://" onInput={(e) => onChange({ links: b.links.map((x, j) => (j === i ? { ...x, url: e.target.value.trim() } : x)) })} style="flex:1" /><button class="icon-btn" aria-label="Убрать" onClick={() => onChange({ links: b.links.filter((_, j) => j !== i) })}>✕</button></div>)}<Btn kind="ghost" onClick={() => onChange({ links: [...(b.links || []), { title: '', url: '' }] })}>+ Ссылка</Btn></div>}
    {b.type === 'lessons' && <div>{(b.items || []).map((l, i) => <div class="card" key={i}><div class="row"><input value={l.title} placeholder="Название урока" onInput={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} style="flex:1" /><button class="icon-btn" aria-label="Удалить урок" onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })}>✕</button></div>
      <textarea rows={5} value={l.md || ''} placeholder="Текст урока" onInput={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, md: e.target.value } : x)) })} />
      <div class="small muted">{(l.files || []).map((f) => f.title).join(', ')}</div>
      {nodeId && <FileUpload section={'n' + nodeId} accept="application/pdf,image/*,video/*" label="+ Файл к уроку" onDone={(m) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, files: [...(x.files || []), { media_id: m.id, title: m.filename }] } : x)) })} />}</div>)}
      <Btn kind="ghost" onClick={() => onChange({ items: [...(b.items || []), { title: '', md: '', files: [] }] })}>+ Урок</Btn></div>}
    {b.type === 'videos' && <Pick url="/api/metro/videos?mode=all" label="Найти видео" sel={b.video_ids || []} onChange={(v) => onChange({ video_ids: v })} map={(d) => (d.items || d).map((x) => ({ id: x.id, title: x.title }))} />}
    {b.type === 'memos' && <Pick url="/api/metro/memos?mode=all" label="Найти памятку" sel={b.memo_ids || []} onChange={(v) => onChange({ memo_ids: v })} map={(d) => (d.items || d).map((x) => ({ id: x.id, title: x.title }))} />}
    {b.type === 'tests' && <div><Pick url="/api/metro/admin/tests" label="Найти тест" sel={b.test_ids || []} onChange={(v) => onChange({ test_ids: v })} map={(d) => (d.items || []).map((x) => ({ id: x.id, title: x.title }))} />
      {nodeId && <a class="btn btn-secondary" href={`#/admin/metro/test/new?node=${nodeId}`}>+ Создать тест для этого раздела</a>}</div>}
    {b.type === 'menu' && <p class="small muted">Показывает плитки вложенных подразделов (создаются кнопкой «＋» в дереве).</p>}
  </div>);
}
