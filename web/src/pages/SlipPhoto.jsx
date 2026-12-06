// «Проверка расчётного листка»: загрузка фото → сжатие на устройстве → распознавание (Workers AI) → человек проверяет и правит
// значения → «Применить к сверке». Фото нигде не сохраняется: ни на сервере, ни в браузере (только в памяти до закрытия окна).
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api.js';
import { Modal, Btn, toast } from '../ui.jsx';
import { MAX_UPLOAD, MAX_SENT, FIELD_LABELS, QK, mapSlip, mergeMapped, num } from '../lib/slip-ocr.js';

const ORDER = ['7', '25', '26', '90', '161/162', '57', '49', '11', '44'];
const MAX_FILES = 4;
async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') { try { return await createImageBitmap(file); } catch { /* ниже — запасной путь */ } }
  const url = URL.createObjectURL(file);
  try { return await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('decode')); im.src = url; }); } finally { URL.revokeObjectURL(url); }
}
/** Сжатие на устройстве: длинная сторона ≤ 1600 px, JPEG; качество снижается, пока размер не уложится в лимит */
export async function compressImage(file) {
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error('Нужен файл-картинка (JPEG, PNG)');
  if (file.size > MAX_UPLOAD) throw new Error('Файл больше 15 МБ — сделайте снимок поменьше');
  let bmp;
  try { bmp = await loadBitmap(file); } catch { throw new Error('Не удалось открыть фото. Формат HEIC лучше отправить как JPEG (в настройках камеры «Наиболее совместимый») или сделать скриншот.'); }
  let side = 1600, q = 0.78;
  for (let i = 0; i < 8; i++) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length <= MAX_SENT) { bmp.close?.(); return url; }
    q = Math.max(0.45, q - 0.1); if (q <= 0.5) side = Math.round(side * 0.8);
  }
  bmp.close?.(); throw new Error('Фото слишком большое даже после сжатия');
}

export default function SlipPhoto({ ym, uid, onApply, onClose }) {
  const [files, setFiles] = useState([]), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [res, setRes] = useState(null), [edit, setEdit] = useState({});
  const [thumbs, setThumbs] = useState([]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; thumbs.forEach((u) => URL.revokeObjectURL(u)); }, [thumbs]);
  const pick = (e) => { const l = [...(e.target.files || [])].slice(0, MAX_FILES); setFiles(l); setErr(''); setRes(null); setThumbs((old) => { old.forEach((u) => URL.revokeObjectURL(u)); return l.map((f) => URL.createObjectURL(f)); }); };
  const run = async () => {
    setErr(''); setRes(null);
    const maps = [];
    try {
      for (let i = 0; i < files.length; i++) {
        setBusy(`Сжимаю фото ${i + 1} из ${files.length}…`);
        const image = await compressImage(files[i]);
        setBusy(`Распознаю фото ${i + 1} из ${files.length}… это может занять до минуты`);
        const r = await api('/api/metro/work/pay/ocr' + (uid ? '?user_id=' + uid : ''), { method: 'POST', body: { image } });
        maps.push(mapSlip(r));
      }
      const m = mergeMapped(maps);
      if (!m.count && !Object.keys(m.fields).length) throw new Error('Ничего не распознано. Сделайте снимок ровнее и светлее или введите значения вручную.');
      const e = {}; for (const [k, v] of Object.entries(m.fields)) e[k] = String(v);
      m.extra.forEach((x) => { e['x:' + x.code] = String(x.amount); });
      setEdit(e); setRes(m);
    } catch (ex) { setErr(ex.message || 'Ошибка распознавания'); } finally { if (alive.current) setBusy(''); }
  };
  const apply = () => {
    const fields = {}, extra = [];
    for (const [k, v] of Object.entries(edit)) {
      if (v === '' || v == null) continue;
      const n = num(v); if (n == null) { toast(`Поле «${k}»: неверное число`, 'err'); return; }
      if (k.startsWith('x:')) { const x = res.extra.find((y) => 'x:' + y.code === k); extra.push({ ...x, amount: n }); } else fields[k] = n;
    }
    onApply({ fields, extra }); onClose();
  };
  const rows = res ? [...ORDER.map((c) => ({ k: QK(c), t: `${c} · ${FIELD_LABELS[c]}` })), { k: 'ndfl', t: 'НДФЛ' }, { k: 'q_accrued', t: 'Начислено (всего)' }, { k: 'q_paid', t: 'Выплачено (всего)' }, ...res.extra.map((x) => ({ k: 'x:' + x.code, t: `${x.code} · ${x.title} (вручную, без РК и профвзноса)` }))] : [];
  return (<Modal title="Фото расчётного листка" onClose={onClose} guard={false} wide>
    <p class="small muted">Выберите 1–{MAX_FILES} фото листка (все страницы). Фото сжимается на вашем устройстве и сразу после распознавания забывается: на сервере и в браузере оно не хранится. Распознанные числа вы проверите и поправите до сверки.</p>
    {!res && <>
      <input type="file" accept="image/*" multiple onChange={pick} aria-label="Фото листка" />
      {thumbs.length > 0 && <div class="row" style="gap:6px;margin:8px 0;flex-wrap:wrap">{thumbs.map((u) => <img key={u} src={u} alt="" style="height:70px;border-radius:6px" />)}</div>}
      {err && <p class="warn small" role="alert">{err}</p>}
      {busy && <p class="small" aria-live="polite">{busy}</p>}
      <div class="row" style="gap:8px;justify-content:flex-end"><Btn kind="secondary" onClick={onClose}>Отмена</Btn><Btn disabled={!files.length || !!busy} onClick={run}>Распознать</Btn></div>
    </>}
    {res && <>
      {res.month && res.month !== ym && <p class="warn small">На фото месяц {res.month}, а на странице {ym}. Проверьте, тот ли листок.</p>}
      <p class="small">Проверьте значения (₽) — пустое поле не попадёт в сверку:</p>
      <div class="slip-ocr-grid">{rows.map((r) => <label key={r.k} class="small"><span>{r.t}</span><input type="text" inputMode="decimal" value={edit[r.k] ?? ''} placeholder="—" onInput={(e) => setEdit({ ...edit, [r.k]: e.target.value })} /></label>)}</div>
      {res.unmatched.length > 0 && <details class="small"><summary>Не попало в сверку ({res.unmatched.length})</summary><ul>{res.unmatched.map((u, i) => <li key={i}>{u.code} · {u.title} — {u.amount} ₽ ({u.why})</li>)}</ul></details>}
      <div class="row" style="gap:8px;justify-content:flex-end;margin-top:8px"><Btn kind="secondary" onClick={() => { setRes(null); }}>Назад</Btn><Btn onClick={apply}>Применить к сверке</Btn></div>
    </>}
  </Modal>);
}
