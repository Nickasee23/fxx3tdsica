// Администрирование → Плитки и разделы: ВСЕ плитки сайта (главная, «Метрополитен», «Волонтёрство», плитки матча, охрана труда, администрирование)
// в одном месте. Для каждой: название, подпись, значок или картинка, порядок, видимость, доступ (только владелец / роли), текст страницы.
// Можно добавить свою плитку и убрать любую (мягко: удалённую можно вернуть). Новые разделы сайта появляются здесь сами.
import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { useApp } from '../app.jsx';
import { Header, Card, Btn, Field, Modal, Loading, ErrorBox, Empty, Badge, Icon, Tiles, toast, useAsync, fmtDate } from '../ui.jsx';
import { IconPicker } from '../lib/iconpicker.jsx';

const ACTION = { save: 'Изменение', create: 'Создание', delete: 'Удаление', restore: 'Восстановление', reset: 'Сброс к значениям по умолчанию', reorder: 'Порядок', rollback: 'Откат' };

export function AdminRegistry() {
  const { reloadSettings, reloadRegistry, user } = useApp();
  const r = useAsync(() => api('/api/admin/registry'), []);
  const [group, setGroup] = useState('metro'), [edit, setEdit] = useState(null), [showDel, setShowDel] = useState(false), [busy, setBusy] = useState(false);
  if (r.loading) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} />;
  const { groups, tiles, roles } = r.data;
  const list = tiles.filter((t) => t.group === group && (showDel || !t.deleted));
  const done = async (msg) => { await reloadSettings(); r.reload(); setTimeout(reloadRegistry, 2600); if (msg) toast(msg); }; // повторная загрузка: общий кэш сайта обновляется за 1–2 секунды
  const call = async (path, body, msg) => { setBusy(true); try { await api('/api/admin/registry/' + path, { method: 'POST', body }); await done(msg); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  const live = list.filter((t) => !t.deleted);
  const move = (i, d) => { const ids = live.map((t) => t.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; call('reorder', { group, ids }); };
  return (
    <div class="container wide">
      <Header title="Плитки и разделы" back="/admin" right={<Btn onClick={() => setEdit({ create: true, group, title: '', caption: '', icon: 'tb:folder', visible: true, roles: [], items: [], to: '', body: '' })}>＋ Добавить плитку</Btn>} />
      <p class="muted small">Здесь меняется всё, что видно на плитках сайта. Изменения сразу видны всем. Скрытая плитка не показывается на сайте, но сама страница остаётся (ссылка работает). Удалённую плитку можно вернуть. Закрытая «только для владельца» плитка не видна другим людям и на сервере.</p>
      <div class="tabs scroll">{groups.map((g) => <button key={g.id} class={group === g.id ? 'active' : ''} onClick={() => setGroup(g.id)}>{g.title} <span class="muted small">{tiles.filter((t) => t.group === g.id && !t.deleted).length}</span></button>)}</div>
      <label class="row small" style="gap:6px"><input type="checkbox" checked={showDel} onChange={(e) => setShowDel(e.target.checked)} /> Показать удалённые</label>
      {group === 'football' && <p class="small muted">Это плитки внутри карточки матча. Для конкретного матча подписи, порядок и видимость можно переопределить в «Оформление матча» (Футбол → матч).</p>}
      {group === 'home' && <p class="small muted">Карточки с пользовательскими разделами («Структура сайта») идут после этих и настраиваются там.</p>}
      {!list.length && <Empty>В этой группе плиток нет.</Empty>}
      <div class="reg-list">
        {list.map((t) => (
          <Card key={t.id} class={t.deleted ? 'reg-row deleted' : 'reg-row'}>
            <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">
              <span class="tree-ic" style={{ background: t.icon_bg || 'var(--accent)', color: t.icon_color || '#fff', width: 40, height: 40, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{t.image_url ? <img src={t.image_url} alt="" style="width:100%;height:100%;object-fit:cover" /> : <Icon name={t.icon} size={22} />}</span>
              <div class="grow" style="min-width:180px"><b>{t.title}</b>{t.caption ? <div class="small muted">{t.caption}</div> : <div class="small warn-text">без подписи</div>}</div>
              {t.custom && <Badge tone="blue">своя</Badge>}{t.edited && !t.custom && <Badge tone="gray">изменена</Badge>}
              {!t.visible && !t.deleted && <Badge tone="orange">скрыта</Badge>}{t.deleted && <Badge tone="red">удалена</Badge>}
              {t.owner_only && <Badge tone="orange">только владелец</Badge>}{t.roles?.length > 0 && <Badge tone="blue">по ролям: {t.roles.length}</Badge>}
              <span class="row" style="gap:4px;flex-wrap:wrap">
                {!t.deleted && <><button class="icon-btn" aria-label="Выше" disabled={busy || live.indexOf(t) === 0} onClick={() => move(live.indexOf(t), -1)}>↑</button><button class="icon-btn" aria-label="Ниже" disabled={busy || live.indexOf(t) === live.length - 1} onClick={() => move(live.indexOf(t), 1)}>↓</button></>}
                {!t.deleted && <Btn kind="secondary" onClick={() => setEdit({ ...t, roles: t.roles || [], items: t.items || [] })}>Править</Btn>}
                {!t.deleted && !t.protect && <Btn kind="ghost" disabled={busy} onClick={() => call('save', { id: t.id, visible: !t.visible }, t.visible ? 'Плитка скрыта' : 'Плитка показана')}>{t.visible ? 'Скрыть' : 'Показать'}</Btn>}
                {!t.deleted && !t.protect && <Btn kind="ghost" disabled={busy} onClick={() => { if (confirm(`Удалить плитку «${t.title}»? Её можно будет вернуть (галочка «Показать удалённые»).`)) call('delete', { id: t.id }, 'Плитка удалена'); }}>Удалить</Btn>}
                {t.deleted && <Btn kind="secondary" disabled={busy} onClick={() => call('restore', { id: t.id }, 'Плитка возвращена')}>Восстановить</Btn>}
              </span>
            </div>
          </Card>))}
      </div>
      {edit && <TileEditor tile={edit} roles={roles} owner={!!user.is_owner} onClose={() => setEdit(null)} onSaved={async (m) => { setEdit(null); await done(m); }} />}
    </div>
  );
}

function TileEditor({ tile, roles, owner, onClose, onSaved }) {
  const [t, setT] = useState(tile), [picker, setPicker] = useState(false), [hist, setHist] = useState(null), [busy, setBusy] = useState(false);
  const set = (p) => setT({ ...t, ...p });
  const create = !!tile.create, home = t.group === 'home';
  const save = async () => {
    setBusy(true);
    try {
      const body = { title: t.title, caption: t.caption || '', icon: t.icon, icon_color: t.icon_color || null, icon_bg: t.icon_bg || null, image_media_id: t.image_media_id || null, visible: !!t.visible, roles: t.roles || [], body: t.body || '' };
      if (home || (t.items || []).length) body.items = (t.items || []).filter(Boolean);
      if (create || t.custom) body.to_path = t.to_input ?? (create ? t.to : undefined);
      if (owner) body.owner_only = !!t.owner_only;
      if (create) await api('/api/admin/registry/create', { method: 'POST', body: { ...body, group: t.group } });
      else await api('/api/admin/registry/save', { method: 'POST', body: { id: t.id, ...body } });
      await onSaved('Сохранено: изменения видны всем');
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const act = async (path, body, msg) => { setBusy(true); try { await api('/api/admin/registry/' + path, { method: 'POST', body }); await onSaved(msg); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  const toggleRole = (id) => set({ roles: t.roles.includes(id) ? t.roles.filter((x) => x !== id) : [...t.roles, id] });
  const preview = [{ id: 'p', title: t.title || 'Название', caption: t.caption, icon: t.icon, icon_color: t.icon_color, icon_bg: t.icon_bg, image_url: t.image_media_id === tile.image_media_id ? tile.image_url : null }];
  return (
    <Modal title={create ? 'Новая плитка' : `Плитка: ${tile.title}`} onClose={onClose} wide>
      <div class="tile-edit">
        <Tiles tiles={preview} size="m" onOpen={() => {}} />
        <Field label="Название"><input value={t.title} maxLength={80} onInput={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Короткое описание (2–3 слова)" hint="Показывается под названием. Можно оставить пустым."><input value={t.caption || ''} maxLength={120} onInput={(e) => set({ caption: e.target.value })} /></Field>
        {home && <Field label="Пункты на карточке (по одному в строке, до 8)" hint="Если пунктов нет, под названием покажется описание."><textarea rows={3} value={(t.items || []).join('\n')} onInput={(e) => set({ items: e.target.value.split('\n').slice(0, 8) })} /></Field>}
        <div class="row wrap" style="gap:10px;align-items:center">
          <Btn kind="secondary" onClick={() => setPicker(true)}>Значок, цвет или картинка…</Btn>
          <span class="small muted">{t.image_media_id ? 'Выбрана картинка (сжимается до 600 КБ при загрузке)' : `Значок: ${t.icon}`}</span>
          {t.image_media_id && <Btn kind="ghost" onClick={() => set({ image_media_id: null })}>Убрать картинку</Btn>}
        </div>
        {(create || t.custom) ? <Field label="Куда ведёт плитка" hint="Адрес страницы сайта (например, /metro/library) или ссылка https://… Если оставить пустым, откроется страница с вашим текстом."><input value={t.to_input ?? (t.custom ? (/^\/p\//.test(t.to || '') ? '' : t.to || '') : t.to || '')} placeholder="/metro/library или https://…" onInput={(e) => set({ to_input: e.target.value })} /></Field>
          : <p class="small muted">Ведёт на: <code>{t.to || 'внутренняя страница матча'}</code> (адрес у встроенных плиток не меняется).</p>}
        <label class="row" style="gap:8px"><input type="checkbox" checked={!!t.visible} disabled={t.protect} onChange={(e) => set({ visible: e.target.checked })} /> Показывать плитку на сайте</label>
        <fieldset class="reg-access"><legend>Кто видит</legend>
          {owner && <label class="row" style="gap:8px"><input type="checkbox" checked={!!t.owner_only} disabled={t.protect} onChange={(e) => set({ owner_only: e.target.checked })} /> Только главный администратор (проверяется и на сервере)</label>}
          <p class="small muted">Если роли не выбраны, плитку видят те, кому раздел открыт по правам (как раньше). Если выбраны — только люди с одной из этих ролей (и владелец).{!owner && ' Доступ по ролям и «только владелец» меняет главный администратор.'}</p>
          <div class="row wrap" style="gap:6px 14px">{roles.map((x) => <label key={x.id} class="row small" style="gap:4px"><input type="checkbox" disabled={!owner || t.protect} checked={(t.roles || []).includes(x.id)} onChange={() => toggleRole(x.id)} /> {x.title} <span class="muted">({x.section})</span></label>)}</div>
        </fieldset>
        {(t.page || t.custom || create || t.group === 'volunteer' || t.id === 'home/dark') && <Field label="Текст страницы раздела (Markdown)" hint="Показывается на странице раздела. Заголовки: # Заголовок, списки: - пункт."><textarea rows={8} value={t.body || ''} maxLength={20000} onInput={(e) => set({ body: e.target.value })} /></Field>}
      </div>
      <div class="row wrap" style="justify-content:space-between;gap:8px;margin-top:12px">
        <span class="row" style="gap:8px">
          {!create && tile.builtin && <Btn kind="ghost" disabled={busy} onClick={() => { if (confirm('Вернуть название, описание, значок и порядок, как в коде сайта?')) act('reset', { id: t.id }, 'Возвращены значения по умолчанию'); }}>Как по умолчанию</Btn>}
          {!create && <Btn kind="ghost" onClick={async () => setHist((await api('/api/admin/registry/history?id=' + encodeURIComponent(t.id))).items)}>История и откат</Btn>}
        </span>
        <span class="row" style="gap:8px"><Btn kind="secondary" onClick={onClose}>Отмена</Btn><Btn disabled={busy || !t.title?.trim()} onClick={save}>{busy ? 'Сохраняю…' : 'Сохранить'}</Btn></span>
      </div>
      {picker && <IconPicker value={{ icon: t.icon, icon_color: t.icon_color, icon_bg: t.icon_bg, image_media_id: t.image_media_id }} onChange={(v) => set({ icon: v.icon, icon_color: v.icon_color || null, icon_bg: v.icon_bg || null, image_media_id: v.image_media_id || null })} onClose={() => setPicker(false)} />}
      {hist && <Modal title="История плитки" onClose={() => setHist(null)}>
        {!hist.length ? <Empty>Правок ещё не было.</Empty> : hist.map((h) => <div class="row" key={h.id} style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>{ACTION[h.action] || h.action}</b> <span class="small muted">{fmtDate(h.saved_at)} · {h.saved_by_name || '—'}</span><div class="small muted">{h.title ? `было: «${h.title}»${h.caption ? ` · ${h.caption}` : ''}` : 'было: значения по умолчанию'}</div></div>
          <Btn kind="secondary" disabled={busy} onClick={() => { if (confirm('Вернуть плитку к состоянию «до» этой правки?')) { setHist(null); act('history/restore', { id: t.id, hid: h.id }, 'Откат выполнен'); } }}>Вернуть</Btn></div>)}
      </Modal>}
    </Modal>
  );
}
