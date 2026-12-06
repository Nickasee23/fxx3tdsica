import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { useApp, can } from '../app.jsx';
import { useTiles, openTile } from '../lib/registry.js';
import { Pager, Header, Card, Btn, Field, Modal, useAsync, Loading, ErrorBox, Empty, Tiles, Icon, ICONS, ImagePicker, FileUpload, YadiskButton, MediaImg, fmtDate, toast, toEkbInput, fromEkbInput, StatusBadge, Badge, navigate } from '../ui.jsx';

export function AdminHome() {
  const { user } = useApp();
  const pr = useAsync(() => (user.is_owner ? api('/api/admin/password-requests/count') : Promise.resolve(null)), []);
  const prN = pr.data?.open || 0;
  // Плитки администрирования — из единого реестра (названия, подписи, значки, порядок, видимость); права на каждую — как раньше
  const all = useTiles('admin');
  const groups = ['Сайт', 'Метро', 'Футбол', 'Другое'].map((g) => [g, all.filter((t) => (t.sub || (t.custom ? 'Другое' : 'Сайт')) === g)
    .map((t) => ({ ...t, id: t.key, title: t.key === 'password-requests' && prN ? `${t.title} (${prN})` : t.title, visible: true }))]).filter(([, l]) => l.length);
  return <div class="container"><Header title="Администрирование" back="/" />
    {groups.map(([g, tiles]) => <section key={g} class="admin-group"><h2 class="admin-group-h">{g}</h2><Tiles tiles={tiles} onOpen={(t) => (t.custom ? openTile(t) : navigate('/admin/' + t.id))} /></section>)}
    {(can(user, 'metro.review') || can(user, 'football.review')) && <p><a class="btn btn-secondary" href="#/review">Проверка ответов</a></p>}</div>;
}

/** Универсальная таблица + форма для справочников. fields: [{key,label,type,options,required,list}] */
export function CrudTable({ path, fields, title, extraActions, onSaved, transform = (x) => x, newDefaults = {}, readOnly, extraCols = [], loadFull }) {
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState('');
  const sep = path.includes('?') ? '&' : '?';
  const r = useAsync(() => api(`${path}${sep}limit=50&offset=${offset}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`), [path, offset, q]);
  const [edit, setEdit] = useState(null);
  const save = async () => {
    try {
      const body = transform({ ...edit });
      if (edit.id) await api(`${path}/${edit.id}`, { method: 'PUT', body }); else await api(path, { method: 'POST', body });
      toast('Сохранено'); setEdit(null); r.reload(); onSaved?.();
    } catch (e) { toast(e.message, 'err'); }
  };
  const del = async (it) => { if (!confirm('Удалить?')) return; try { await api(`${path}/${it.id}`, { method: 'DELETE' }); r.reload(); } catch (e) { toast(e.message, 'err'); } };
  const listFields = fields.filter((f) => f.list !== false && !['textarea', 'markdown', 'image', 'media', 'audience', 'images'].includes(f.type));
  return (
    <div>
      <div class="row"><h3 class="grow">{title}</h3>{!readOnly && <Btn onClick={() => setEdit({ ...newDefaults })}><Icon name="plus" size={16} /> Добавить</Btn>}</div>
      <div class="search"><Icon name="search" size={18} /><input placeholder="Поиск" value={q} onInput={(e) => { setQ(e.target.value); setOffset(0); }} /></div>
      {r.loading && !r.data ? <Loading /> : <ErrorBox error={r.error} />}
      {r.data && (r.data.items.length ? (
        <div class="table-wrap"><table class="table">
          <thead><tr>{listFields.map((f) => <th key={f.key}>{f.label}</th>)}{extraCols.map((x) => <th key={x.label}>{x.label}</th>)}<th /></tr></thead>
          <tbody>{r.data.items.map((it) => (
            <tr key={it.id}>
              {listFields.map((f) => <td key={f.key}>{cell(f, it[f.key])}</td>)}{extraCols.map((x) => <td key={x.label}>{x.render(it)}</td>)}
              <td class="nowrap">{extraActions?.(it, r.reload)}{!readOnly && <><Btn kind="ghost" onClick={async () => { if (!loadFull) return setEdit({ ...it }); try { setEdit((await api(`${path}/${it.id}`)).item); } catch (e) { toast(e.message, 'err'); } }}>Изменить</Btn><Btn kind="ghost" onClick={() => del(it)}>✕</Btn></>}</td>
            </tr>))}</tbody>
        </table></div>) : <Empty>Пусто</Empty>)}
      <Pager data={r.data} onOffset={setOffset} />
      {edit && (
        <Modal title={edit.id ? 'Изменить' : 'Добавить'} onClose={() => setEdit(null)} wide>
          <FormFields fields={fields} value={edit} onChange={setEdit} />
          <div class="row"><Btn onClick={save}>Сохранить</Btn><Btn kind="ghost" onClick={() => setEdit(null)}>Отмена</Btn></div>
        </Modal>
      )}
    </div>
  );
}

function cell(f, v) {
  if (f.type === 'checkbox') return v ? '✓' : '';
  if (f.type === 'datetime') return fmtDate(v);
  if (f.type === 'status') return <StatusBadge status={v} />;
  if (f.type === 'select') return f.options.find((o) => String(o[0]) === String(v))?.[1] ?? (v ?? '—');
  if (f.type === 'multiselect') return (v || []).map((x) => f.options.find((o) => o[0] === x)?.[1] || x).join(', ');
  return v ?? '—';
}

export function FormFields({ fields, value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  return fields.map((f) => {
    const v = value[f.key];
    let input;
    switch (f.type) {
      case 'textarea': case 'markdown': input = <textarea rows={f.rows || 6} value={v || ''} onInput={(e) => set(f.key, e.target.value)} />; break;
      case 'number': input = <input type="number" value={v ?? ''} onInput={(e) => set(f.key, e.target.value === '' ? null : Number(e.target.value))} />; break;
      case 'datetime': input = <input type="datetime-local" value={toEkbInput(v)} onInput={(e) => set(f.key, fromEkbInput(e.target.value))} />; break;
      case 'date': input = <input type="date" value={v || ''} onInput={(e) => set(f.key, e.target.value)} />; break;
      case 'checkbox': input = <input type="checkbox" checked={!!v} onChange={(e) => set(f.key, e.target.checked ? 1 : 0)} />; break;
      case 'status': input = <select value={v || 'draft'} onChange={(e) => set(f.key, e.target.value)}><option value="draft">Черновик</option><option value="published">Опубликовано</option><option value="unpublished">Снято с публикации</option></select>; break;
      case 'select': input = <select value={v ?? ''} onChange={(e) => set(f.key, e.target.value === '' ? null : isNaN(e.target.value) ? e.target.value : Number(e.target.value))}><option value="">—</option>{f.options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>; break;
      case 'multiselect': input = <div class="checks">{f.options.map(([k, t]) => <label key={k}><input type="checkbox" checked={(v || []).includes(k)} onChange={(e) => set(f.key, e.target.checked ? [...(v || []), k] : (v || []).filter((x) => x !== k))} /> {t}</label>)}</div>; break;
      case 'image': return <ImagePicker key={f.key} label={f.label} section={f.section || 'design'} value={v} onChange={(id) => set(f.key, id)} />;
      case 'images': return <Field key={f.key} label={f.label} hint={f.hint}><div class="row wrap">{(v || []).map((id) => <span class="thumb" key={id}><MediaImg id={id} /><button type="button" class="icon-btn" aria-label="Убрать" onClick={() => set(f.key, (v || []).filter((x) => x !== id))}>✕</button></span>)}
        <ImagePicker label="Добавить изображение" section={f.section || 'design'} value={null} onChange={(id) => id && set(f.key, [...(v || []), id])} /></div></Field>;
      case 'audience': return <AudienceField key={f.key} label={f.label} value={v || []} onChange={(x) => set(f.key, x)} mOpts={f.mOpts || []} pOpts={f.pOpts || []} />;
      case 'media': input = <div class="row">{v ? <Badge tone="blue">файл #{v}</Badge> : <span class="muted">нет файла</span>}<FileUpload section={f.section} accept={f.accept} onDone={(m) => set(f.key, m.id)} />{String(f.accept || '').startsWith('video') && <YadiskButton section={f.section} onDone={(m) => set(f.key, m.id)} />}{v && <Btn kind="ghost" type="button" onClick={() => set(f.key, null)}>Убрать</Btn>}</div>; break;
      default: input = <input value={v ?? ''} onInput={(e) => set(f.key, e.target.value)} required={f.required} />;
    }
    return <Field key={f.key} label={f.label} hint={f.hint}>{input}</Field>;
  });
}

/** Адресаты футбольной публикации: строки «матч × позиция» (или «все позиции матча»); каждую строку можно удалить отдельно */
export function AudienceField({ label, value, onChange, mOpts, pOpts }) {
  const [m, setM] = useState(''), [p, setP] = useState('0');
  const name = (opts, id) => opts.find((o) => String(o[0]) === String(id))?.[1] || `#${id}`;
  const add = () => { if (!m) return; const row = { match_id: Number(m), position_id: Number(p) || 0 }; if (value.some((x) => x.match_id === row.match_id && (x.position_id || 0) === row.position_id)) return; onChange([...value, row]); };
  const addAllMatches = () => onChange([...value, ...mOpts.filter(([id]) => !value.some((x) => x.match_id === id && !x.position_id)).map(([id]) => ({ match_id: id, position_id: 0 }))]);
  return (
    <div class="field">
      <span class="field-label">{label}</span>
      <div class="aud-list">
        {value.length ? value.map((x, i) => (
          <span class="chip" key={`${x.match_id}:${x.position_id}`}>{name(mOpts, x.match_id)} — <b>{x.position_id ? name(pOpts, x.position_id) : 'все позиции'}</b>
            <button type="button" aria-label="Удалить адресата" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</button></span>))
          : <span class="muted small">Адресатов нет — материал останется черновиком</span>}
      </div>
      <div class="row wrap">
        <select value={m} onChange={(e) => setM(e.target.value)}><option value="">Матч…</option>{mOpts.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <select value={p} onChange={(e) => setP(e.target.value)}><option value="0">Все позиции</option>{pOpts.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <Btn kind="secondary" type="button" onClick={add} disabled={!m}>Добавить</Btn>
        <Btn kind="ghost" type="button" onClick={addAllMatches}>Все матчи</Btn>
      </div>
      <span class="field-hint">Материал виден участнику, только если его матч и позиция совпадают с одним активным назначением.</span>
    </div>
  );
}

// ===== Пользователи =====
export function AdminUsers() {
  const { user } = useApp();
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const r = useAsync(() => api(`/api/admin/users?limit=50&offset=${offset}&q=${encodeURIComponent(q)}`), [q, offset]);
  const roles = useAsync(() => api('/api/admin/roles'), []);
  const [edit, setEdit] = useState(null);
  const [shown, setShown] = useState(null);
  const save = async () => {
    try {
      if (edit.id) { await api(`/api/admin/users/${edit.id}`, { method: 'PUT', body: edit }); toast('Сохранено'); }
      else { const x = await api('/api/admin/users', { method: 'POST', body: edit }); setShown({ name: edit.full_name, login: edit.login || edit.phone, password: x.initial_password }); }
      setEdit(null); r.reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  const openEdit = async (u) => { const x = await api(`/api/admin/users/${u.id}`); setEdit({ ...x.user, roles: x.user.roles.map((r) => ({ role_id: r.role_id, expires_at: r.expires_at })) }); };
  const allRoles = (roles.data?.roles || []).filter((r) => r.code !== 'owner');
  const toggleRole = (rid, on) => setEdit({ ...edit, roles: on ? [...(edit.roles || []), { role_id: rid, expires_at: null }] : edit.roles.filter((x) => x.role_id !== rid) });
  const SEC = { metro: 'Метрополитен', football: 'Футбол', admin: 'Администрирование' };
  return (
    <div class="container">
      <Header title="Пользователи и доступ" back="/admin" right={<Btn onClick={() => setEdit({ full_name: '', phone: '', login: '', email: '', roles: [] })}>Создать</Btn>} />
      <div class="search"><Icon name="search" size={18} /><input placeholder="ФИО, логин, телефон" value={q} onInput={(e) => { setQ(e.target.value); setOffset(0); }} /></div>
      {r.loading && !r.data ? <Loading /> : <ErrorBox error={r.error} />}
      <div class="table-wrap"><table class="table">
        <thead><tr><th>ФИО</th><th>Логин</th><th>Телефон</th><th>Роли</th><th>Статус</th><th /></tr></thead>
        <tbody>{r.data?.users.map((u) => (
          <tr key={u.id}><td>{u.full_name} {u.is_owner ? <Badge tone="blue">владелец</Badge> : null}</td><td>{u.login}</td><td>{u.phone || '—'}</td>
            <td class="small">{u.roles.map((x) => x.title).join(', ') || '—'}</td><td>{u.active ? 'активен' : <Badge tone="red">отключён</Badge>}</td>
            <td class="nowrap">{can(user, 'admin.users') && <><Btn kind="ghost" onClick={() => openEdit(u)}>Изменить</Btn>
              {user.is_owner && !u.is_owner && u.id !== user.id && <Btn kind="ghost" onClick={async () => { if (!confirm(`Удалить учётную запись «${u.full_name}» вместе с её попытками? Это необратимо.`)) return; try { await api(`/api/admin/users/${u.id}`, { method: 'DELETE' }); toast('Удалено'); r.reload(); } catch (e) { toast(e.message, 'err'); } }}>Удалить</Btn>}
              <Btn kind="ghost" onClick={async () => { if (!confirm('Выдать новый временный пароль?')) return; try { const x = await api(`/api/admin/users/${u.id}/reset-password`, { method: 'POST' }); setShown({ name: u.full_name, login: u.login, password: x.initial_password }); } catch (e) { toast(e.message, 'err'); } }}>Новый пароль</Btn></>}</td></tr>))}</tbody>
      </table></div>
      <Pager data={r.data} onOffset={setOffset} />
      {edit && (
        <Modal title={edit.id ? 'Учётная запись' : 'Новый пользователь'} onClose={() => setEdit(null)} wide>
          <div class="grid2">
            <div>
              <FormFields value={edit} onChange={setEdit} fields={[
                { key: 'full_name', label: 'ФИО', required: true }, { key: 'phone', label: 'Телефон', hint: 'Можно входить по телефону' },
                { key: 'login', label: 'Логин', hint: 'Если пусто — логином будет телефон' }, { key: 'email', label: 'E-mail', hint: 'Необязательно. Пароль восстанавливает главный администратор, почта для этого не нужна' },
                { key: 'birth_date', label: 'Дата рождения', type: 'date' }, { key: 'account_expires_at', label: 'Срок аккаунта (необязательно)', type: 'datetime' },
              ]} />
              {edit.id && <Field label="Активен"><input type="checkbox" checked={edit.active !== 0 && edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /></Field>}
              {!edit.id && <p class="muted small">Начальный пароль будет сгенерирован и показан один раз — передайте его сотруднику лично.</p>}
              {edit.id && (edit.position || edit.org || edit.city || edit.about || edit.first_name) && <Card><b>Заполнено в личном кабинете</b>
                <div class="small">{[edit.first_name && `Обращение: ${edit.first_name}`, edit.position && `Кто: ${edit.position}`, edit.org, edit.city].filter(Boolean).join(' · ')}</div>{edit.about && <div class="muted small">{edit.about}</div>}</Card>}
            </div>
            <div>
              <b>Разделы и роли</b>
              {['metro', 'football', 'admin'].map((s) => (
                <div key={s} class="role-group"><div class="muted">{SEC[s]}</div>
                  {allRoles.filter((r) => r.section === s).map((r) => { const cur = (edit.roles || []).find((x) => x.role_id === r.id); return (
                    <div class="row" key={r.id}><label class="grow"><input type="checkbox" checked={!!cur} onChange={(e) => toggleRole(r.id, e.target.checked)} /> {r.title}</label>
                      {cur && <input type="datetime-local" title="Срок доступа к разделу" value={toEkbInput(cur.expires_at)} onInput={(e) => setEdit({ ...edit, roles: edit.roles.map((x) => (x.role_id === r.id ? { ...x, expires_at: fromEkbInput(e.target.value) } : x)) })} />}</div>); })}
                </div>))}
              <p class="muted small">Назначения на матчи (матч, позиция, период) — в разделе «Футбол → Назначения».</p>
              {edit.attempts?.length > 0 && <><b>История обучения</b><ul class="small">{edit.attempts.slice(0, 20).map((a) => <li key={a.id}><a href={`#/attempt/${a.id}`}>{a.title}</a> — {a.status === 'in_progress' ? 'в процессе' : `${a.score}/${a.max_score}`} ({fmtDate(a.submitted_at || a.started_at)})</li>)}</ul></>}
            </div>
          </div>
          <div class="row"><Btn onClick={save}>Сохранить</Btn><Btn kind="ghost" onClick={() => setEdit(null)}>Отмена</Btn></div>
        </Modal>
      )}
      {shown && <Modal title="Данные для входа" onClose={() => setShown(null)}><p>{shown.name}</p><p>Логин: <b>{shown.login}</b></p><p>Пароль: <b class="mono">{shown.password}</b></p><p class="muted small">Пароль больше не будет показан. Передайте его лично; при первом входе попросите сменить.</p><Btn onClick={() => { navigator.clipboard?.writeText(`Логин: ${shown.login}\nПароль: ${shown.password}`); toast('Скопировано'); }}>Скопировать</Btn></Modal>}
    </div>
  );
}

export function AdminRoles() {
  const r = useAsync(() => api('/api/admin/roles'), []);
  const [newRole, setNewRole] = useState(null);
  if (r.loading) return <Loading />;
  if (r.error) return <ErrorBox error={r.error} />;
  const { roles, permissions } = r.data;
  const toggle = async (role, p, on) => {
    try { await api(`/api/admin/roles/${role.id}`, { method: 'PUT', body: { perms: on ? [...role.perms, p] : role.perms.filter((x) => x !== p) } }); r.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div class="container wide">
      <Header title="Роли и права" back="/admin" right={<Btn onClick={() => setNewRole({ section: 'metro', title: '' })}>Новая роль</Btn>} />
      <p class="muted">Название роли само по себе прав не даёт — отметьте нужные права. Доступ к отдельным документам метро настраивается в карточке документа.</p>
      <div class="table-wrap"><table class="table matrix">
        <thead><tr><th>Право</th>{roles.filter((x) => x.code !== 'owner').map((x) => <th key={x.id} class="vert">{x.title}</th>)}</tr></thead>
        <tbody>{Object.entries(permissions).map(([p, t]) => (
          <tr key={p}><td>{t}</td>{roles.filter((x) => x.code !== 'owner').map((x) => <td key={x.id} class="c"><input type="checkbox" checked={x.perms.includes(p)} onChange={(e) => toggle(x, p, e.target.checked)} /></td>)}</tr>))}</tbody>
      </table></div>
      {newRole && <Modal title="Новая роль" onClose={() => setNewRole(null)}>
        <FormFields value={newRole} onChange={setNewRole} fields={[{ key: 'title', label: 'Название' }, { key: 'section', label: 'Раздел', type: 'select', options: [['metro', 'Метрополитен'], ['football', 'Футбол'], ['admin', 'Администрирование']] }]} />
        <Btn onClick={async () => { await api('/api/admin/roles', { method: 'POST', body: newRole }); setNewRole(null); r.reload(); }}>Создать</Btn>
      </Modal>}
    </div>
  );
}

export function AdminMedia() {
  const [kind, setKind] = useState('');
  const [offset, setOffset] = useState(0);
  const r = useAsync(() => api(`/api/media?limit=48&offset=${offset}${kind ? `&kind=${kind}` : ''}`), [kind, offset]);
  return (
    <div class="container">
      <Header title="Медиатека" back="/admin" right={<FileUpload section="metro" onDone={() => r.reload()} label="Загрузить файл" />} />
      <p class="muted small">Новые файлы хранятся в Workers KV (до 24 МБ; фото сжимаются в браузере). Видео — публичной ссылкой с Яндекс Диска. Файлы «в сборке сайта» лежат на GitHub Pages; удаление убирает только запись медиатеки. Закрытые файлы воркера выдаются по подписанной ссылке после проверки прав.</p>
      <div class="tabs">{[['', 'Все'], ['image', 'Изображения'], ['video', 'Видео'], ['pdf', 'PDF'], ['file', 'Прочее']].map(([k, t]) => <button key={k} class={kind === k ? 'active' : ''} onClick={() => { setKind(k); setOffset(0); }}>{t}</button>)}</div>
      {r.loading ? <Loading /> : <ErrorBox error={r.error} />}
      <div class="media-grid">{r.data?.items.map((m) => (
        <div class="media-cell" key={m.id}>
          {m.kind === 'image' ? <MediaImg id={m.id} /> : <div class="img-ph">{m.kind.toUpperCase()}</div>}
          <span class="small">#{m.id} {m.title || m.filename}</span>
          <span class="muted small">{(m.size / 1048576).toFixed(1)} МБ · {({ kv: 'KV', static: 'в сборке сайта', yadisk: 'Яндекс Диск' })[String(m.storage_key).split(':')[0]] || ''} · {m.visibility === 'public' ? 'публичный' : 'закрытый'} · {m.section || '—'}</span>
          <Btn kind="ghost" onClick={async () => { if (confirm('Удалить файл безвозвратно?')) { await api(`/api/media/${m.id}`, { method: 'DELETE' }); r.reload(); } }}>Удалить</Btn>
        </div>))}</div>
      <Pager data={r.data} onOffset={setOffset} />
    </div>
  );
}

