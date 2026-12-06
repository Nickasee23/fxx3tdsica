// Контент и оформление: дизайн сайта, ИИ-помощник, темы и связи, редактор памяток.
import { useState, useMemo } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Field, Modal, useAsync, Loading, ErrorBox, Empty, Badge, StatusBadge, Tiles, Icon, ICONS, ImagePicker, FileUpload, MediaImg, Markdown, toast, navigate, fmtDate, FONTS, THEME_DEFAULTS, themeVars, applyTheme, DIFF } from '../ui.jsx';
import { FormFields } from './AdminCore.jsx';
import { topicFlat, ItemTopics } from './AdminMetro.jsx';
import { LoginBackdrop } from './Login.jsx';
import { MetroBlock } from './Metro.jsx';
import { memoJpeg } from './MetroMore.jsx';

// ===================== Оформление =====================
const SLOTS = { login_bg: 'Фон входа: изображение (4K, 3840×2160)', home_bg: 'Фон главной', metro_bg: 'Фон «Метрополитен» (компьютер)', metro_bg_mobile: 'Фон «Метрополитен» (телефон)', football_bg: 'Фон «Арена» (компьютер)', football_bg_mobile: 'Фон «Арена» (телефон)', admin_bg: 'Фон администрирования', test_bg: 'Фон теста в режиме «Фотография»', logo: 'Логотип в шапке' };
const SECT = { home: 'Главная', metro: 'Метрополитен', football: 'Арена' };

export function AdminDesign() {
  const { settings, reloadSettings } = useApp();
  const full = useAsync(() => api('/api/admin/settings'), []);
  const [site, setSite] = useState(null), [images, setImages] = useState(null), [tiles, setTiles] = useState(null), [blocks, setBlocks] = useState(null), [lib, setLib] = useState(null);
  const [tab, setTab] = useState('theme'), [sect, setSect] = useState('metro'), [device, setDevice] = useState('phone'), [drag, setDrag] = useState(null), [busy, setBusy] = useState(false);
  if (full.loading) return <Loading />;
  if (full.error) return <ErrorBox error={full.error} />;
  const F = full.data;
  const S = site ?? { ...THEME_DEFAULTS, ...(F.site || {}) }, I = images ?? (F.images || {}), T = tiles ?? (F.tiles || {}), B = blocks ?? (F.metro_blocks || []), LIB = lib ?? (F.photo_library || []);
  const set = (patch) => setSite({ ...S, ...patch });
  const dirty = site || images || tiles || blocks || lib;
  const saveAll = async () => {
    setBusy(true);
    try {
      const jobs = [];
      if (site) jobs.push(api('/api/admin/settings/site', { method: 'PUT', body: S }));
      if (images) jobs.push(api('/api/admin/settings/images', { method: 'PUT', body: I }));
      if (tiles) jobs.push(api('/api/admin/settings/tiles', { method: 'PUT', body: T }));
      if (blocks) jobs.push(api('/api/admin/settings/metro_blocks', { method: 'PUT', body: B.map(({ media_url, ...b }) => b) }));
      if (lib) jobs.push(api('/api/admin/settings/photo_library', { method: 'PUT', body: LIB }));
      await Promise.all(jobs);
      await reloadSettings(); applyTheme(S);
      setSite(null); setImages(null); setTiles(null); setBlocks(null); setLib(null); full.reload();
      toast('Опубликовано: изменения видны всем пользователям');
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const updTile = (i, patch) => setTiles({ ...T, [sect]: T[sect].map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const dropTile = (to) => { if (drag === null || drag === to) return; const a = [...T[sect]]; const [x] = a.splice(drag, 1); a.splice(to, 0, x); setTiles({ ...T, [sect]: a }); setDrag(null); };
  const imgUrl = (id) => (id ? Object.entries(F.images || {}).find(([, v]) => v === id) && settings.image_urls?.[Object.entries(F.images || {}).find(([, v]) => v === id)[0]] : null);
  const tileUrl = (t) => (t.use_image && t.image ? settings.tiles?.[sect]?.find((x) => x.image === t.image)?.image_url || imgUrl(t.image) : null);
  const TABS = [['theme', 'Тема и шрифт'], ['login', 'Экран входа'], ['images', 'Фоны'], ['tiles', 'Плитки'], ['blocks', 'Блоки метро'], ['library', 'Фотобиблиотека и источники']];
  return (
    <div class="container wide design">
      <Header title="Оформление" back="/admin" right={<Btn onClick={saveAll} disabled={!dirty || busy}>{busy ? 'Публикую…' : 'Сохранить и опубликовать'}</Btn>} />
      {dirty && <p class="muted small">Есть несохранённые изменения. Справа — предпросмотр; после сохранения изменения сразу видны всем.</p>}
      <div class="tabs scroll">{TABS.map(([k, t]) => <button key={k} class={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{t}</button>)}<button onClick={() => navigate('/admin/site')}>Главная, вход, значок, видеообои →</button><button onClick={() => navigate('/admin/holidays')}>Праздничные темы →</button></div>
      <div class="design-grid">
        <div>
          {tab === 'theme' && <Card>
            <FormFields value={S} onChange={setSite} fields={[{ key: 'title', label: 'Название сайта' }]} />
            <Field label="Подсветка карточек и плиток (наведение, фокус, нажатие)"><select value={S.glow || 'normal'} onChange={(e) => set({ glow: e.target.value })}>{[['off', 'Выключена'], ['low', 'Слабая'], ['normal', 'Обычная'], ['high', 'Сильная'], ['static', 'Статическая (без движения)']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <label class="color-pick"><input type="color" value={S.glow_color || '#e3b341'} onInput={(e) => set({ glow_color: e.target.value })} /><span>Цвет подсветки (в праздничной теме берётся цвет темы)</span></label>
            <Field label="Шрифт"><select value={S.font} onChange={(e) => set({ font: e.target.value })}>{Object.entries(FONTS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></Field>
            <Field label={`Размер заголовков: ${Math.round(S.heading_scale * 100)}%`}><input type="range" min="0.8" max="1.4" step="0.05" value={S.heading_scale} onInput={(e) => set({ heading_scale: Number(e.target.value) })} /></Field>
            <div class="color-grid">
              {[['accent', 'Акцент'], ['header_bg', 'Шапка'], ['bg_color', 'Фон страниц'], ['text_color', 'Текст'], ['button_color', 'Кнопки'], ['button_text_color', 'Текст кнопок']].map(([k, t]) => (
                <label key={k} class="color-pick"><input type="color" value={S[k] || S.accent} onInput={(e) => set({ [k]: e.target.value })} /><span>{t}</span></label>))}
            </div>
            <Field label={`Затемнение фоновых фото: ${Math.round(S.dim * 100)}%`}><input type="range" min="0" max="0.8" step="0.05" value={S.dim} onInput={(e) => set({ dim: Number(e.target.value) })} /></Field>
            <Field label={`Прозрачность «стекла» карточек и плиток: ${Math.round(S.glass * 100)}%`}><input type="range" min="0.15" max="0.95" step="0.05" value={S.glass} onInput={(e) => set({ glass: Number(e.target.value) })} /></Field>
            <Field label="Оформление теста по умолчанию" hint="Участник может переключить тему сам"><select value={S.test_theme} onChange={(e) => set({ test_theme: e.target.value })}><option value="blue">Синий</option><option value="light">Светлый</option><option value="photo">Фотография (фон — «Фон теста»)</option></select></Field>
            <Btn kind="ghost" onClick={() => setSite({ ...S, ...Object.fromEntries(Object.keys(THEME_DEFAULTS).filter((k) => !k.startsWith('login') && !k.startsWith('tile')).map((k) => [k, THEME_DEFAULTS[k]])) })}>Вернуть стандартную тему</Btn>
          </Card>}
          {tab === 'login' && <Card>
            <Field label="Фон экрана входа"><select value={S.login_bg_mode} onChange={(e) => set({ login_bg_mode: e.target.value })}><option value="color">Сплошной цвет (по умолчанию)</option><option value="image">Изображение 4K</option><option value="video">Короткое видео без звука</option></select></Field>
            {S.login_bg_mode === 'color' && <label class="color-pick"><input type="color" value={S.login_bg_color} onInput={(e) => set({ login_bg_color: e.target.value })} /><span>Цвет фона</span></label>}
            {S.login_bg_mode === 'image' && <ImagePicker label={SLOTS.login_bg} value={I.login_bg} onChange={(id) => setImages({ ...I, login_bg: id })} />}
            {S.login_bg_mode === 'video' && <Field label="Видео (MP4, до 24 МБ, 10–30 с, без звука)" hint="Пока видео грузится, виден сплошной цвет. У пользователя есть кнопка паузы; при «уменьшении движения» в системе видео не запускается.">
              <div class="row">{I.login_video ? <Badge tone="blue">файл #{I.login_video}</Badge> : <span class="muted">нет видео</span>}<FileUpload section="design" accept="video/mp4,video/webm" onDone={(m) => setImages({ ...I, login_video: m.id })} />{I.login_video && <Btn kind="ghost" onClick={() => setImages({ ...I, login_video: null })}>Убрать</Btn>}</div></Field>}
            <FormFields value={S} onChange={setSite} fields={[{ key: 'author_caption', label: 'Подпись автора на экране входа', hint: 'По умолчанию: «Автор личного кабинета — Никита Зиновьев»' }]} />
          </Card>}
          {tab === 'images' && <Card>
            <p class="muted small">Рекомендуется 2560×1440 (компьютер) и 1080×1920 (телефон), JPEG/WebP. Изображение не растягивается — обрезается по краям. Если фон не выбран — используется спокойный цвет фона страниц.</p>
            <div class="grid2">{Object.entries(SLOTS).filter(([k]) => k !== 'login_bg').map(([k, t]) => <ImagePicker key={k} label={t} value={I[k]} onChange={(id) => setImages({ ...I, [k]: id })} />)}</div>
          </Card>}
          {tab === 'tiles' && <Card>
            <div class="row wrap">
              <Field label="Размер плиток"><select value={S.tile_size} onChange={(e) => set({ tile_size: e.target.value })}><option value="l">Крупные</option><option value="m">Средние</option><option value="s">Компактные</option></select></Field>
              <Field label="Расположение"><select value={S.tile_layout} onChange={(e) => set({ tile_layout: e.target.value })}><option value="grid">Сетка</option><option value="list">Список</option></select></Field>
            </div>
            <p class="muted small">Названия, подписи, значки, картинки, порядок, доступ, а также добавление и удаление плиток всех разделов (главная, «Метрополитен», «Волонтёрство», плитки матча, администрирование) теперь в отдельном разделе.</p>
            <a class="btn" href="#/admin/registry">Открыть «Плитки и разделы» →</a>
          </Card>}
          {tab === 'blocks' && <Card>
            <p class="muted small">Блоки под плитками на главной «Метрополитен»: видео, аудио или интересный факт. Порядок — сверху вниз.</p>
            {B.map((b, i) => (
              <div class="tile-edit" key={i}>
                <div class="row wrap"><select value={b.kind} onChange={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}><option value="fact">Факт</option><option value="video">Видео</option><option value="audio">Аудио</option></select>
                  <input class="grow" placeholder="Тема блока" value={b.topic || ''} onInput={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, topic: e.target.value } : x)))} />
                  <label class="small"><input type="checkbox" checked={b.enabled !== false} onChange={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} /> показывать</label>
                  <button class="icon-btn" onClick={() => { const a = [...B]; if (i > 0) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; setBlocks(a); } }} aria-label="Выше">↑</button>
                  <button class="icon-btn" onClick={() => setBlocks(B.filter((_, j) => j !== i))} aria-label="Удалить">✕</button></div>
                {b.kind !== 'fact' && <div class="row wrap">{b.media_id ? <Badge tone="blue">файл #{b.media_id}</Badge> : null}<FileUpload section="design" accept={b.kind === 'video' ? 'video/*' : 'audio/*'} onDone={(m) => setBlocks(B.map((x, j) => (j === i ? { ...x, media_id: m.id } : x)))} /><input class="grow" placeholder="или ссылка" value={b.url || ''} onInput={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} /></div>}
                <input placeholder="Подпись" value={b.caption || ''} onInput={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} />
                <textarea rows="3" placeholder="Текст (Markdown)" value={b.text || ''} onInput={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                <input placeholder="Источник (документ, пункт)" value={b.source || ''} onInput={(e) => setBlocks(B.map((x, j) => (j === i ? { ...x, source: e.target.value } : x)))} />
              </div>))}
            <Btn kind="secondary" onClick={() => setBlocks([...B, { kind: 'fact', topic: '', text: '', enabled: true }])}>+ Блок</Btn>
          </Card>}
          {tab === 'library' && <Card>
            <p class="muted small">Фото для обложек и фонов с указанием источника. Источники видны только здесь, в админке, — пользователям ссылка не показывается.</p>
            {LIB.map((p, i) => (
              <div class="row wrap tile-edit" key={i}><MediaImg id={p.media_id} class="lib-thumb" />
                <div class="grow"><input placeholder="Название" value={p.title || ''} onInput={(e) => setLib(LIB.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <input placeholder="Источник / автор / лицензия" value={p.source || ''} onInput={(e) => setLib(LIB.map((x, j) => (j === i ? { ...x, source: e.target.value } : x)))} /></div>
                <button class="icon-btn" onClick={() => setLib(LIB.filter((_, j) => j !== i))} aria-label="Убрать">✕</button></div>))}
            <ImagePicker label="Добавить фото в библиотеку" value={null} onChange={(id) => id && setLib([...LIB, { media_id: id, title: '', source: '' }])} />
            <FormFields value={S} onChange={setSite} fields={[{ key: 'photo_credits', label: 'Источники фото (текст, только для админов)', type: 'textarea', rows: 4 }]} />
          </Card>}
        </div>
        <div class="design-preview">
          <div class="row"><b class="grow">Предпросмотр</b>
            <div class="seg"><button class={device === 'phone' ? 'active' : ''} onClick={() => setDevice('phone')} aria-label="Телефон"><Icon name="phone" size={16} /></button><button class={device === 'desktop' ? 'active' : ''} onClick={() => setDevice('desktop')} aria-label="Компьютер"><Icon name="monitor" size={16} /></button></div></div>
          <div class={device === 'phone' ? 'phone' : 'desktop'} style={themeVars(S)} data-tiles={S.tile_size}>
            {tab === 'login' ? <div class="prev-login"><LoginBackdrop site={S} urls={settings.image_urls || {}} preview /><div class="prev-login-card glass"><b>{S.title || 'Личный кабинет'}</b><div class="fake-input" /><div class="fake-input" /><span class="btn">Войти</span></div><div class="login-author">{S.author_caption || 'Автор личного кабинета — Никита Зиновьев'}</div></div>
              : <div class="prev-page">
                <div class="prev-head" style={{ background: 'var(--header)' }}>{S.title || 'Личный кабинет'}</div>
                <h2 class="prev-h">{tab === 'tiles' ? SECT[sect] : 'Метрополитен'}</h2>
                <Tiles tiles={(T[tab === 'tiles' ? sect : 'metro'] || []).map((t) => ({ ...t, image_url: tileUrl(t) }))} layout={S.tile_layout} size={S.tile_size} onOpen={() => {}} />
                {(tab === 'blocks' || tab === 'theme') && B.filter((b) => b.enabled !== false).slice(0, 2).map((b, i) => <MetroBlock key={i} b={b} />)}
                <div class="card"><b>Пример карточки</b><p class="small">Обычный текст на странице.</p><span class="btn">Кнопка</span></div>
              </div>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ===================== ИИ-помощник =====================
const AI_TASKS = { summary: 'Конспект главы', lecture: 'Лекция по главе', questions: 'Вопросы теста', memos: 'Памятки-ситуации', ticket_ref: 'Эталон ответа к билету', links: 'Подсказки для связей' };
export function AdminAI() {
  const status = useAsync(() => api('/api/ai/status'), []);
  const docs = useAsync(() => api('/api/metro/admin/documents?lite=1&limit=200'), []);
  const [doc, setDoc] = useState(''), [chapter, setChapter] = useState(''), [task, setTask] = useState('summary'), [opts, setOpts] = useState({ count: 8, difficulty: '' });
  const chapters = useAsync(() => (doc ? api(`/api/ai/chapters?document_id=${doc}`) : Promise.resolve(null)), [doc]);
  const [variants, setVariants] = useState([]), [cur, setCur] = useState(0), [busy, setBusy] = useState(false), [how, setHow] = useState(false), [replace, setReplace] = useState(false);
  const [question, setQuestion] = useState('');
  const gen = async (manual) => {
    setBusy(true);
    try {
      const r = await api('/api/ai/draft', { method: 'POST', body: { task, document_id: Number(doc) || null, chapter, count: opts.count, difficulty: opts.difficulty, question, manual } });
      setVariants((v) => [...v, r]); setCur(variants.length);
      if (r.note) toast(r.note, 'info');
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const v = variants[cur];
  const upd = (patch) => setVariants(variants.map((x, i) => (i === cur ? { ...x, ...patch } : x)));
  const apply = async () => {
    try {
      const ch = chapters.data?.chapters?.[Number(chapter)];
      const r = await api('/api/ai/apply', { method: 'POST', body: { task, document_id: Number(doc) || null, content: v.content, items: v.items, chapter_title: ch?.title, edition: chapters.data?.document?.edition, replace_published: replace } });
      toast(r.note || 'Сохранено');
    } catch (e) { toast(e.message, 'err'); }
  };
  const canApply = ['summary', 'lecture', 'questions', 'memos'].includes(task);
  return (
    <div class="container wide">
      <Header title="ИИ-помощник" back="/admin" right={<Btn kind="ghost" onClick={() => setHow(true)}><Icon name="info" size={16} /> Как работает помощник</Btn>} />
      {status.data && <p class="small">{status.data.connected ? <Badge tone="green">ИИ подключён</Badge> : <Badge tone="orange">ИИ не подключён — работает ручной режим</Badge>} <span class="muted">модель: {status.data.model}</span></p>}
      <div class="grid2 ai-grid">
        <Card>
          <h3>1. Источник</h3>
          <Field label="Документ"><select value={doc} onChange={(e) => { setDoc(e.target.value); setChapter(''); }}><option value="">—</option>{(docs.data?.items || []).map((d) => <option key={d.id} value={d.id}>{d.code} — {d.title}</option>)}</select></Field>
          {chapters.data && <p class="muted small">Редакция: {chapters.data.document.edition || 'не указана'}</p>}
          <Field label="Глава" hint="Помощник видит только выбранную главу"><select value={chapter} onChange={(e) => setChapter(e.target.value)} disabled={!doc}><option value="">Весь документ (до 24 000 символов)</option>{(chapters.data?.chapters || []).map((c) => <option key={c.idx} value={c.idx}>{'  '.repeat(c.level - 1)}{c.title} ({Math.round(c.chars / 1000)} тыс. зн.)</option>)}</select></Field>
          <h3>2. Задача</h3>
          <div class="checks">{Object.entries(AI_TASKS).map(([k, t]) => <label key={k}><input type="radio" name="task" checked={task === k} onChange={() => setTask(k)} /> {t}</label>)}</div>
          {task === 'questions' && <div class="row wrap"><Field label="Сколько"><input type="number" min="1" max="20" value={opts.count} onInput={(e) => setOpts({ ...opts, count: Number(e.target.value) })} style="width:80px" /></Field>
            <Field label="Сложность"><select value={opts.difficulty} onChange={(e) => setOpts({ ...opts, difficulty: e.target.value })}><option value="">Смешанная</option>{Object.entries(DIFF).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field></div>}
          {task === 'ticket_ref' && <Field label="Вопрос билета"><textarea rows="2" value={question} onInput={(e) => setQuestion(e.target.value)} /></Field>}
          <div class="row wrap"><Btn onClick={() => gen(false)} disabled={busy || !doc}>{busy ? 'Готовлю…' : variants.length ? 'Сгенерировать заново' : 'Сгенерировать'}</Btn>
            <Btn kind="ghost" onClick={() => gen(true)} disabled={busy || !doc}>Заготовка без ИИ</Btn></div>
          {variants.length > 0 && <p class="muted small">«Сгенерировать заново» добавляет новый вариант — текущие правки сохраняются.</p>}
        </Card>
        <Card>
          <div class="row wrap"><h3 class="grow">3. Черновик</h3>{variants.map((x, i) => <button key={i} class={`chip ${i === cur ? 'chip-on' : ''}`} onClick={() => setCur(i)}>Вариант {i + 1}{x.mode === 'manual' ? ' (ручной)' : ''}</button>)}</div>
          {!v && <Empty>Выберите документ, главу и задачу, затем нажмите «Сгенерировать»</Empty>}
          {v && <>
            <p class="muted small">Глава: {v.chapter} · {v.mode === 'ai' ? 'черновик ИИ — обязательно сверьте с оригиналом' : 'ручная заготовка'}</p>
            {v.content !== undefined && <textarea rows="22" value={v.content} onInput={(e) => upd({ content: e.target.value })} />}
            {v.items && <AiItems task={task} items={v.items} onChange={(items) => upd({ items })} />}
            {canApply && <>
              {(task === 'summary' || task === 'lecture') && <label class="small"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Заменить опубликованный материал этим черновиком (будет снят с публикации до проверки)</label>}
              <div class="row"><Btn onClick={apply}>Применить</Btn><span class="muted small">Сохраняется черновиком, ничего не публикуется автоматически.</span></div></>}
            {!canApply && <Btn kind="secondary" onClick={() => { navigator.clipboard?.writeText(v.content || ''); toast('Скопировано'); }}>Скопировать</Btn>}
          </>}
        </Card>
      </div>
      {how && <Modal title="Как работает помощник" onClose={() => setHow(false)}>
        <ol>{(status.data?.how || []).map((x, i) => <li key={i}>{x}</li>)}</ol>
        <p class="muted small">Состояние: {status.data?.connected ? 'ИИ подключён (Cloudflare Workers AI, бесплатный дневной лимит)' : 'ИИ не подключён'}.</p>
      </Modal>}
    </div>
  );
}
function AiItems({ task, items, onChange }) {
  const upd = (i, patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return <div class="list">{items.map((it, i) => (
    <div class="card" key={i}>
      <div class="row"><b class="grow">{i + 1}.</b><button class="icon-btn" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Убрать">✕</button></div>
      {task === 'questions' ? <>
        <textarea rows="2" value={it.text || ''} onInput={(e) => upd(i, { text: e.target.value })} />
        {(it.options || []).map((o, k) => <div class="row" key={k}><input type="radio" checked={it.correct === k} onChange={() => upd(i, { correct: k })} /><input class="grow" value={o} onInput={(e) => upd(i, { options: it.options.map((x, z) => (z === k ? e.target.value : x)) })} /></div>)}
        <div class="row small"><select value={it.difficulty || 'medium'} onChange={(e) => upd(i, { difficulty: e.target.value })}>{Object.entries(DIFF).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><input class="grow" value={it.source_ref || ''} placeholder="Источник" onInput={(e) => upd(i, { source_ref: e.target.value })} /></div>
      </> : <>
        <input value={it.title || ''} placeholder="Название" onInput={(e) => upd(i, { title: e.target.value })} />
        <input value={it.sign || ''} placeholder="Признак" onInput={(e) => upd(i, { sign: e.target.value })} />
        <textarea rows="4" value={(it.steps || []).join('\n')} placeholder="Действия, по одному на строку" onInput={(e) => upd(i, { steps: e.target.value.split('\n') })} />
        <input value={it.source_ref || ''} placeholder="Источник" onInput={(e) => upd(i, { source_ref: e.target.value })} />
      </>}
    </div>))}</div>;
}

// ===================== Темы, связи, покрытие =====================
const KIND_T = { document: 'Документ', video: 'Видео', memo: 'Памятка', ticket: 'Билет' };
const KIND_PATH = { document: '/api/metro/admin/documents?lite=1&limit=200', video: '/api/metro/admin/videos?limit=200', memo: '/api/metro/admin/memos?limit=200', ticket: '/api/metro/admin/tickets?lite=1&limit=200' };
const itemName = (k, x) => (k === 'document' ? `${x.code} — ${x.title}` : k === 'ticket' ? `Билет ${x.number}${x.title ? ` — ${x.title}` : ''}` : x.title);

export function AdminTopics() {
  const [tab, setTab] = useState('tree');
  return (
    <div class="container wide">
      <Header title="Темы, связи и покрытие" back="/admin" />
      <div class="tabs">{[['tree', 'Темы и подтемы'], ['rel', 'Связи материалов'], ['cov', 'Покрытие вопросами']].map(([k, t]) => <button key={k} class={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {tab === 'tree' && <TopicTree />}
      {tab === 'rel' && <Relations />}
      {tab === 'cov' && <Coverage />}
    </div>
  );
}
function useItems() {
  const r = useAsync(() => Promise.all(Object.entries(KIND_PATH).map(([k, p]) => api(p).then((x) => [k, x.items]))).then(Object.fromEntries), []);
  return r;
}
function TopicTree() {
  const tree = useAsync(() => api('/api/metro/topics'), []);
  const items = useItems();
  const [sel, setSel] = useState(null), [edit, setEdit] = useState(null), [pick, setPick] = useState(null);
  const all = tree.data?.items || [];
  const flat = topicFlat(all);
  const t = all.find((x) => x.id === sel);
  const save = async () => { try { if (edit.id) await api(`/api/metro/admin/topics/${edit.id}`, { method: 'PUT', body: edit }); else await api('/api/metro/admin/topics', { method: 'POST', body: edit }); setEdit(null); tree.reload(); toast('Сохранено'); } catch (e) { toast(e.message, 'err'); } };
  const move = async (x, d) => { const sib = all.filter((y) => (y.parent_id || null) === (x.parent_id || null)); const i = sib.findIndex((y) => y.id === x.id), j = i + d; if (j < 0 || j >= sib.length) return; [sib[i], sib[j]] = [sib[j], sib[i]];
    await api('/api/metro/admin/topics-order', { method: 'PUT', body: { items: sib.map((y, k) => ({ id: y.id, sort: k, parent_id: y.parent_id || null })) } }); tree.reload(); };
  const saveItems = async (kind, ids) => { try { await api(`/api/metro/admin/topics/${sel}/items`, { method: 'PUT', body: { kind, ids } }); setPick(null); tree.reload(); toast('Сохранено'); } catch (e) { toast(e.message, 'err'); } };
  if (tree.loading) return <Loading />;
  return (
    <div class="grid2">
      <Card>
        <div class="row"><h3 class="grow">Дерево тем</h3><Btn onClick={() => setEdit({ title: '', parent_id: null })}>+ Тема</Btn></div>
        {!flat.length && <Empty>Тем пока нет</Empty>}
        <div class="topic-tree">{flat.map(([id, title, x]) => (
          <div key={id} class={`topic-row ${sel === id ? 'on' : ''}`}>
            <button class="grow topic-name" onClick={() => setSel(id)}>{title} <span class="muted small">({Object.values(x.items).flat().length} мат., {x.question_count_total ?? x.question_count} вопр.)</span></button>
            <button class="icon-btn" onClick={() => move(x, -1)} aria-label="Выше">↑</button><button class="icon-btn" onClick={() => move(x, 1)} aria-label="Ниже">↓</button>
            <button class="icon-btn" onClick={() => setEdit({ ...x })} aria-label="Изменить">✎</button>
            <button class="icon-btn" onClick={async () => { if (confirm('Удалить тему? Подтемы поднимутся на уровень выше, материалы не удаляются.')) { await api(`/api/metro/admin/topics/${id}`, { method: 'DELETE' }); tree.reload(); } }} aria-label="Удалить">✕</button>
          </div>))}</div>
      </Card>
      <Card>
        {!t ? <Empty>Выберите тему слева</Empty> : <>
          <h3>{t.title}</h3>
          {t.description && <p class="muted">{t.description}</p>}
          {t.missing_sources && <p class="warn small">Не хватает источников: {t.missing_sources}</p>}
          {Object.keys(KIND_T).map((k) => (
            <div key={k} class="topic-items"><div class="row"><b class="grow">{KIND_T[k]}ы</b><Btn kind="ghost" onClick={() => setPick({ kind: k, ids: [...(t.items[k] || [])] })}>Изменить</Btn></div>
              <ul class="small">{(t.items[k] || []).map((id) => { const x = items.data?.[k]?.find((y) => y.id === id); return <li key={id}>{x ? itemName(k, x) : `#${id}`}</li>; })}</ul></div>))}
        </>}
      </Card>
      {edit && <Modal title={edit.id ? 'Тема' : 'Новая тема'} onClose={() => setEdit(null)}>
        <FormFields value={edit} onChange={setEdit} fields={[{ key: 'title', label: 'Название' }, { key: 'parent_id', label: 'Входит в тему (перенос)', type: 'select', options: flat.filter(([id]) => id !== edit.id).map(([id, tt]) => [id, tt]) },
          { key: 'description', label: 'Описание', type: 'textarea', rows: 2 }, { key: 'missing_sources', label: 'Каких источников не хватает', type: 'textarea', rows: 2 }]} />
        <Btn onClick={save}>Сохранить</Btn>
      </Modal>}
      {pick && <Modal title={`${KIND_T[pick.kind]}ы темы «${t?.title}»`} onClose={() => setPick(null)} wide>
        <PickList items={(items.data?.[pick.kind] || []).map((x) => [x.id, itemName(pick.kind, x)])} value={pick.ids} onChange={(ids) => setPick({ ...pick, ids })} />
        <Btn onClick={() => saveItems(pick.kind, pick.ids)}>Сохранить</Btn>
      </Modal>}
    </div>
  );
}
function PickList({ items, value, onChange }) {
  const [q, setQ] = useState('');
  const f = items.filter(([, t]) => t.toLowerCase().includes(q.toLowerCase()));
  return <><input placeholder="Поиск" value={q} onInput={(e) => setQ(e.target.value)} /><div class="checks pick">{f.map(([k, t]) => <label key={k}><input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} /> {t}</label>)}</div></>;
}
function Relations() {
  const items = useItems();
  const [a, setA] = useState({ kind: 'document', id: '' }), [b, setB] = useState({ kind: 'video', id: '' }), [note, setNote] = useState('');
  const rel = useAsync(() => (a.id ? api(`/api/metro/admin/relations/${a.kind}/${a.id}`) : Promise.resolve({ items: [] })), [a.kind, a.id]);
  const sel = (v, set) => <div class="row"><select value={v.kind} onChange={(e) => set({ kind: e.target.value, id: '' })}>{Object.entries(KIND_T).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
    <select class="grow" value={v.id} onChange={(e) => set({ ...v, id: e.target.value })}><option value="">—</option>{(items.data?.[v.kind] || []).map((x) => <option key={x.id} value={x.id}>{itemName(v.kind, x)}</option>)}</select></div>;
  const add = async () => { try { await api('/api/metro/admin/relations', { method: 'POST', body: { a_kind: a.kind, a_id: Number(a.id), b_kind: b.kind, b_id: Number(b.id), note } }); setNote(''); rel.reload(); toast('Связь добавлена'); } catch (e) { toast(e.message, 'err'); } };
  if (items.loading) return <Loading />;
  return (
    <Card>
      <p class="muted small">Связь видна с обеих сторон: на странице документа, видео и памятки появится блок «Связанные материалы». Материалы одной темы показываются автоматически; здесь — ручные связи.</p>
      <Field label="Материал">{sel(a, setA)}</Field>
      {a.id && <>
        <b>Связи ({rel.data?.items.length || 0})</b>
        <ul>{(rel.data?.items || []).map((r) => <li key={r.id}>{KIND_T[r.kind]}: {r.title}{r.note ? <span class="muted"> — {r.note}</span> : null} <button class="icon-btn" onClick={async () => { await api(`/api/metro/admin/relations/${r.id}`, { method: 'DELETE' }); rel.reload(); }} aria-label="Удалить связь">✕</button></li>)}</ul>
        <Field label="Связать с">{sel(b, setB)}</Field>
        <Field label="Пояснение (необязательно)"><input value={note} onInput={(e) => setNote(e.target.value)} /></Field>
        <Btn onClick={add} disabled={!b.id}>Добавить связь</Btn>
      </>}
    </Card>
  );
}
function Coverage() {
  const r = useAsync(() => api('/api/metro/admin/coverage'), []);
  const [only, setOnly] = useState(true);
  if (r.loading) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} />;
  const docs = r.data.documents.filter((d) => !only || d.questions.total < 10);
  return <>
    <Card><h3>Темы</h3><div class="table-wrap"><table class="table"><thead><tr><th>Тема</th><th>Док.</th><th>Видео</th><th>Памятки</th><th>Вопросы</th><th>Не хватает источников</th></tr></thead>
      <tbody>{r.data.topics.map((t) => <tr key={t.id} class={t.questions ? '' : 'row-warn'}><td>{t.parent_id ? '— ' : ''}{t.title}</td><td>{t.documents}</td><td>{t.videos}</td><td>{t.memos}</td><td>{t.questions || <b class="error-text">0</b>}</td><td class="small">{t.missing_sources || ''}</td></tr>)}</tbody></table></div></Card>
    <Card><div class="row"><h3 class="grow">Документы</h3><label class="small"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> только с малым числом вопросов (&lt;10)</label></div>
      <p class="muted small">Новые вопросы не придумываются автоматически — их можно подготовить в ИИ-помощнике по главе и опубликовать после сверки.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Документ</th><th>Всего</th><th>Лёгк.</th><th>Средн.</th><th>Сложн.</th><th>В теме</th><th /></tr></thead>
        <tbody>{docs.map((d) => <tr key={d.id}><td>{d.code} <span class="muted small">{d.title}</span></td><td>{d.questions.total}</td><td>{d.questions.easy}</td><td>{d.questions.medium}</td><td>{d.questions.hard}</td><td>{d.in_topic ? '✓' : <span class="error-text">нет</span>}</td><td><a class="btn btn-ghost" href={`#/admin/metro/doc/${d.id}`}>Открыть</a></td></tr>)}</tbody></table></div></Card>
  </>;
}

// ===================== Редактор памятки (на всю страницу) =====================
export function MemoEditor({ id }) {
  const isNew = id === 'new';
  const r = useAsync(() => (isNew ? Promise.resolve({ item: { title: '', text: '', status: 'draft' } }) : api(`/api/metro/admin/memos/${id}`)), [id]);
  const docs = useAsync(() => api('/api/metro/admin/documents?lite=1&limit=200'), []);
  const [m, setM] = useState(null), [view, setView] = useState('split');
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Памятка" back="/admin/metro" /><ErrorBox error={r.error} /></div>;
  const v = m ?? r.data.item;
  const docOpts = (docs.data?.items || []).map((d) => [d.id, d.code]);
  const docCode = docOpts.find((d) => d[0] === v.doc_id)?.[1];
  const save = async (status) => {
    try {
      const { id: _id, created_at, updated_at, ...body } = { ...v, ...(status ? { status } : {}) };
      const x = isNew ? await api('/api/metro/admin/memos', { method: 'POST', body }) : await api(`/api/metro/admin/memos/${id}`, { method: 'PUT', body });
      toast(status === 'published' ? 'Опубликовано' : 'Сохранено'); setM(null);
      if (isNew) navigate(`/admin/memo/${x.item.id}`); else r.reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  const jpeg = async () => { const b = await memoJpeg({ ...v, doc_code: docCode }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${(v.title || 'pamyatka').replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 60)}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  return (
    <div class="container full memo-editor">
      <Header title={isNew ? 'Новая памятка' : 'Редактор памятки'} back="/admin/metro" right={<div class="row wrap">
        <div class="seg">{[['edit', 'Текст'], ['split', 'Вместе'], ['preview', 'Просмотр']].map(([k, t]) => <button key={k} class={view === k ? 'active' : ''} onClick={() => setView(k)}>{t}</button>)}</div>
        <Btn kind="secondary" onClick={jpeg}><Icon name="download" size={16} /> JPEG</Btn>
        <Btn kind="secondary" onClick={() => save()}>Сохранить</Btn><Btn onClick={() => save('published')}>Опубликовать</Btn></div>} />
      <div class={`memo-edit-grid v-${view}`}>
        {view !== 'preview' && <Card>
          <div class="row wrap"><Field label="Название"><input value={v.title || ''} onInput={(e) => setM({ ...v, title: e.target.value })} /></Field><Field label="Статус"><StatusBadge status={v.status} /></Field></div>
          <div class="grid3">
            <FormFields value={v} onChange={setM} fields={[{ key: 'doc_id', label: 'Документ', type: 'select', options: docOpts }, { key: 'chapter', label: 'Глава' }, { key: 'source_ref', label: 'Пункт' }, { key: 'edition', label: 'Редакция' },
              { key: 'topic', label: 'Тема' }, { key: 'sign', label: 'Признак ситуации' }, { key: 'equipment', label: 'Оборудование' }, { key: 'sort', label: 'Порядок', type: 'number' }]} />
          </div>
          <Field label="Текст памятки (Markdown: **жирный**, 1. шаги, - пункты)"><textarea class="memo-text" rows="24" value={v.text || ''} onInput={(e) => setM({ ...v, text: e.target.value })} /></Field>
          <ImagePicker label="Схема / фото к памятке (необязательно)" section="metro" value={v.media_id} onChange={(mid) => setM({ ...v, media_id: mid })} />
        </Card>}
        {view !== 'edit' && <div class="memo-preview"><div class="phone"><div class="card memo-print">
          <div class="memo-tags">{docCode && <span class="badge badge-blue">{docCode}</span>}{v.chapter && <span class="badge badge-gray">{v.chapter}</span>}{v.topic && <span class="badge badge-gray">{v.topic}</span>}</div>
          <h2>{v.title || 'Без названия'}</h2>
          <div class="muted small">{[v.source_ref, v.edition && `редакция ${v.edition}`, v.equipment].filter(Boolean).join(' · ')}</div>
          {v.sign && <p class="small"><b>Признак:</b> {v.sign}</p>}
          {v.media_id && <MediaImg id={v.media_id} class="memo-img" />}
          <Markdown text={v.text} />
        </div></div></div>}
      </div>
      {!isNew && <ItemTopics kind="memo" id={Number(id)} />}
    </div>
  );
}
