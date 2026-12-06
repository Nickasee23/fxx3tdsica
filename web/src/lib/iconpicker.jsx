// Выбор иконки плитки: ~250 общих иконок (поиск по русским названиям и синонимам, категории), 20 масок поездов,
// собственное изображение. Цвет пиктограммы и фона выбирает владелец; предпросмотр — прямо в плитке.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Icon, Modal, Btn, ImagePicker, loadIconLib } from '../ui.jsx';
import { TRAINS, TrainMask } from './trains.jsx';

const COLORS = ['#ffffff', '#0a5bd8', '#16a34a', '#0f9b8e', '#e3a72f', '#dc2626', '#7c3aed', '#14181f'];
export function IconPicker({ value = {}, onChange, onClose }) {
  const [lib, setLib] = useState(null), [q, setQ] = useState(''), [cat, setCat] = useState(''), [tab, setTab] = useState(String(value.icon || '').startsWith('train:') ? 'train' : value.image_media_id ? 'image' : 'icons');
  const [v, setV] = useState({ icon: value.icon || 'tb:book', icon_color: value.icon_color || '', icon_bg: value.icon_bg || '', image_media_id: value.image_media_id || null });
  useEffect(() => { loadIconLib().then(setLib); }, []);
  const list = useMemo(() => {
    if (!lib) return [];
    const s = q.trim().toLowerCase();
    return lib.ICON_LIB.filter((x) => (!cat || x.cat === cat) && (!s || x.ru.includes(s) || x.syn.some((w) => w.includes(s)) || x.id.includes(s)));
  }, [lib, q, cat]);
  const Tile = () => (
    <div class="ip-preview"><span class={`tile-icon ${v.image_media_id && tab === 'image' ? 'has-photo' : ''}`} style={{ backgroundColor: v.icon_bg || 'var(--accent)', color: v.icon_color || '#fff' }}>{tab !== 'image' && <Icon name={v.icon} size={String(v.icon).startsWith('train:') ? 56 : 34} />}</span><span class="small muted">Так плитка выглядит в разделе</span></div>
  );
  return (
    <Modal title="Иконка плитки" onClose={onClose} wide>
      <div class="seg" style="margin-bottom:10px">{[['icons', 'Иконки'], ['train', 'Маски поездов'], ['image', 'Своё фото']].map(([k, t]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      <Tile />
      {tab === 'icons' && <>
        <div class="row wrap" style="gap:8px;margin:8px 0"><input type="search" placeholder="Поиск: «поезд», «зарплата», «хоккей»…" value={q} onInput={(e) => setQ(e.target.value)} style="flex:1;min-width:200px" />
          <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Все категории</option>{(lib?.ICON_CATS || []).map((c) => <option key={c}>{c}</option>)}</select></div>
        <div class="ip-grid">{list.map((x) => <button key={x.id} class={`ip-cell ${v.icon === 'tb:' + x.id ? 'on' : ''}`} title={[x.ru, ...x.syn].join(', ')} onClick={() => setV({ ...v, icon: 'tb:' + x.id })}><Icon name={'tb:' + x.id} size={26} /><span>{x.ru}</span></button>)}</div>
        {lib && !list.length && <div class="muted">Ничего не найдено</div>}
        <div class="small muted">{lib ? `${lib.ICON_LIB.length} иконок` : 'Загрузка…'} · Tabler Icons (MIT)</div>
      </>}
      {tab === 'train' && <div class="ip-grid trains">{TRAINS.map((t) => <button key={t.id} class={`ip-cell ${v.icon === 'train:' + t.id ? 'on' : ''}`} onClick={() => setV({ ...v, icon: 'train:' + t.id })}><TrainMask t={t} size={56} /><span>{t.name}</span><span class={`small ${t.checked ? 'muted' : 'warn-text'}`}>{t.checked ? `индекс ${t.idx}` : 'индекс уточнить'}</span></button>)}</div>}
      {tab === 'image' && <ImagePicker section="tiles" value={v.image_media_id} onChange={(id) => setV({ ...v, image_media_id: id })} label="Фотография или своя картинка (кадрируется по центру квадрата)" />}
      {tab !== 'image' && <div class="row wrap" style="gap:14px;margin-top:10px">
        <label class="row">Цвет иконки {COLORS.map((c) => <button key={c} class={`swatch ${v.icon_color === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setV({ ...v, icon_color: c })} />)}<input type="color" value={v.icon_color || '#ffffff'} onInput={(e) => setV({ ...v, icon_color: e.target.value })} /></label>
        <label class="row">Фон <input type="color" value={v.icon_bg || '#0a5bd8'} onInput={(e) => setV({ ...v, icon_bg: e.target.value })} /><button class="btn btn-ghost" onClick={() => setV({ ...v, icon_bg: '' })}>как в теме</button></label>
      </div>}
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><Btn kind="secondary" onClick={onClose}>Отмена</Btn><Btn onClick={() => { onChange(tab === 'image' ? { ...v, icon: v.icon } : { ...v, image_media_id: null }); onClose(); }}>Выбрать</Btn></div>
    </Modal>
  );
}
