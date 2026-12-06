// ТЗ 06.12.2026, стр. 2: один экран для всей линии. Схема (широкий экран — горизонтально, телефон — вертикально),
// вытянутые платформы с полным названием, составы с головным вагоном, фарами и световым конусом, подписи
// «Маршрут № … · Поезд № …» и действие. Нажатие на платформу выбирает станцию для обоих табло.
import { useState, useEffect, useMemo } from 'preact/hooks';
import { STATIONS } from '../lib/schedule-core.js';
import { lineMarkers, hhmmss, mmss } from '../lib/train-phase.js';

const IDS = STATIONS.map((s) => s.id);
// платформы на равном шаге — все девять названий читаются без наложений; поезд между ними — по доле времени перегона
const frac = (id) => IDS.indexOf(id) / (IDS.length - 1);
const SHORT = { station: 'стоит', arriving: 'прибывает', departing: 'отправл.', between: 'в пути', turn: 'оборот' };
function useWide() {
  const q = typeof matchMedia === 'function' ? matchMedia('(min-width: 760px)') : null;
  const [w, setW] = useState(q ? q.matches : true);
  useEffect(() => { if (!q) return; const f = () => setW(q.matches); q.addEventListener?.('change', f); return () => q.removeEventListener?.('change', f); }, []);
  return w;
}
export const routeLabel = (m) => (m.p === 0 ? `Поезд № ${m.train ?? '—'} · без пассажиров` : `Маршрут № ${m.route ?? '—'} · ${m.train != null ? `Поезд № ${m.train}` : 'Номер уточняется'}`);

/** Состав: корпус, выделенный головной вагон, две фары и короткий световой конус по направлению. dir: +1 / −1 по оси. */
function Train({ x, y, dir, vertical, p, sel, onClick, title }) {
  const L = 34, W = 11, head = 10;
  const body = p === 0 ? '#9aa4b2' : '#2f6fd6', headC = p === 0 ? '#7b8594' : '#1d4ed8';
  // рисуем в локальной системе: ось движения → +X, затем поворот
  const rot = vertical ? (dir > 0 ? 90 : -90) : dir > 0 ? 0 : 180;
  return (<g transform={`translate(${x} ${y}) rotate(${rot})`} class={`lt ${sel ? 'sel' : ''}`} onClick={onClick} role="button" aria-label={title} tabIndex={0}>
    <title>{title}</title>
    {p !== 0 && <path d={`M${L / 2} ${-W / 2 + 1} L${L / 2 + 16} ${-W / 2 - 4} L${L / 2 + 16} ${W / 2 + 4} L${L / 2} ${W / 2 - 1}z`} class="lt-cone" />}
    <rect x={-L / 2} y={-W / 2} width={L} height={W} rx="3" fill={body} stroke={p === 0 ? '#5b6573' : '#0b2e6b'} stroke-dasharray={p === 0 ? '3 2' : null} />
    <rect x={L / 2 - head} y={-W / 2} width={head} height={W} rx="3" fill={headC} />
    <rect x={L / 2 - head + 2} y={-W / 2 + 2} width="4" height={W - 4} rx="1" fill="#cfe3ff" opacity=".9" />
    <circle cx={L / 2 - 1} cy={-W / 2 + 2.2} r="1.4" class="lt-light" /><circle cx={L / 2 - 1} cy={W / 2 - 2.2} r="1.4" class="lt-light" />
    <path d={`M${-L / 2 + 4} 0 h12 m-4 -3 l4 3 l-4 3`} stroke="#fff" stroke-width="1.4" fill="none" />
  </g>);
}

export default function LineLive({ model, ops, sec, depotStart = 11, selected, onSelect }) {
  const wide = useWide();
  const [pick, setPick] = useState(null);
  const { markers, depot } = useMemo(() => lineMarkers(model, ops, sec, depotStart), [model, ops, sec, depotStart]);
  // геометрия
  const G = wide ? { W: 1100, H: 272, a0: 175, a1: 995, laneI: 74, laneII: 174, plat0: 100, plat1: 148, stub: 75, turn: 55 } : { W: 360, H: 980, a0: 92, a1: 892, laneI: 16, laneII: 344, plat0: 72, plat1: 288, stub: 54, turn: 40 };
  const axis = (id) => G.a0 + (G.a1 - G.a0) * frac(id);
  const at = (id1, id2, f) => axis(id1) + (axis(id2) - axis(id1)) * f;
  const P = (a, lane) => (wide ? [a, lane] : [lane, a]); // ось → координаты
  const laneOf = (tr) => (tr === 'I' ? G.laneI : G.laneII);
  const dirOf = (tr) => (tr === 'I' ? 1 : -1);
  const pos = (m) => {
    const d = dirOf(m.track);
    if (m.where === 'station') return axis(m.st);
    if (m.where === 'arriving') return axis(m.st) - d * (1 - m.frac) * 18;
    if (m.where === 'departing') return axis(m.st) + d * m.frac * 18;
    if (m.where === 'between') return at(m.st, m.st2, m.frac);
    if (m.where === 'turn') return m.st === 'bot' ? G.a1 + G.turn : G.a0 - G.turn;
    return null;
  };
  const items = [];
  for (const m of markers) {
    if (m.where === 'branch') continue;
    let a = pos(m), lane = laneOf(m.track), dir = dirOf(m.track);
    if (m.where === 'turn') { lane = (G.laneI + G.laneII) / 2; dir = m.st === 'bot' ? -1 : 1; }
    items.push({ m, a, lane, dir });
  }
  // развести подписи: на одной дорожке ближе 70 px — следующий ряд
  const rows = {};
  items.sort((x, y) => x.a - y.a).forEach((it) => { const k = it.lane; const prev = rows[k] || []; let row = 0; while (prev.some((p) => p.row === row && Math.abs(p.a - it.a) < (wide ? 132 : 26))) row++; it.row = row; prev.push(it); rows[k] = prev; });
  const branch = markers.filter((m) => m.where === 'branch');
  const depotXY = wide ? [40, 254] : [44, 14];
  const kosXY = P(G.a0, (G.laneI + G.laneII) / 2);
  const sel = pick && markers.find((m) => m.run && m.run === pick.run);
  return (<div class="ll">
    <div class={`ll-scroll ${wide ? 'h' : 'v'}`}>
      <svg class="ll-svg" viewBox={`0 0 ${G.W} ${G.H}`} width={wide ? G.W : '100%'} role="img" aria-label="Схема линии с поездами">
        <defs><linearGradient id="cone"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".9" /><stop offset="1" stop-color="#ffe9a8" stop-opacity="0" /></linearGradient></defs>
        {/* пути с направлениями и тупики за конечными */}
        {['I', 'II'].map((tr) => { const l = laneOf(tr); const [x1, y1] = P(G.a0 - G.stub, l), [x2, y2] = P(G.a1 + G.stub, l); return <g key={tr}><line x1={x1} y1={y1} x2={x2} y2={y2} class={`ll-track t${tr}`} /><text {...(() => { const [x, y] = P(G.a1 + G.stub + 4, l); return wide ? { x, y: y + 4 } : { x: tr === 'I' ? x : x - 14, y: y + 14 }; })()} class="ll-dir">{tr === 'I' ? (wide ? 'I →' : 'I ↓') : (wide ? '← II' : 'II ↑')}</text></g>; })}
        {[G.a0 - G.stub, G.a1 + G.stub].map((a) => { const [x1, y1] = P(a, G.laneI), [x2, y2] = P(a, G.laneII); return <line key={a} x1={x1} y1={y1} x2={x2} y2={y2} class="ll-stub" />; })}
        {/* ССВ и депо Калиновское */}
        <polyline points={`${kosXY[0] - (wide ? G.stub : 0)},${kosXY[1] - (wide ? 0 : G.stub)} ${depotXY[0] + 20},${depotXY[1] + (wide ? -10 : 18)}`} class="ll-branch" />
        <g class="ll-depot"><rect x={depotXY[0] - 18} y={depotXY[1] - 12} width="76" height="24" rx="5" /><text x={depotXY[0] + 20} y={depotXY[1] + 4}>Депо · {depot ?? '—'}</text></g>
        {branch.map((m, i) => { const [x1, y1] = [kosXY[0] - (wide ? G.stub : 0), kosXY[1] - (wide ? 0 : G.stub)], [x2, y2] = [depotXY[0] + 20, depotXY[1] + (wide ? -10 : 18)]; const f = m.dir === 'out' ? m.frac : 1 - m.frac; return <g key={'b' + i}><circle cx={x2 + (x1 - x2) * f} cy={y2 + (y1 - y2) * f} r="5" class="ll-bdot" /><title>{m.label} · маршрут {m.route}</title></g>; })}
        {/* платформы */}
        {STATIONS.map((s) => { const a = axis(s.id); const len = wide ? 92 : 30; const [x, y] = wide ? [a - len / 2, G.plat0] : [G.plat0, a - len / 2]; const w = wide ? len : G.plat1 - G.plat0, h = wide ? G.plat1 - G.plat0 : len; return (
          <g key={s.id} class={`ll-plat ${selected === s.id ? 'on' : ''}`} onClick={() => onSelect?.(s.id)} role="button" tabIndex={0} aria-pressed={selected === s.id} aria-label={s.name}>
            <rect x={x} y={y} width={w} height={h} rx="6" />
            {wide ? <text x={a} y={(G.plat0 + G.plat1) / 2 + 4} class="ll-pname">{s.name.length > 15 ? s.name.split(' ').map((p, i, arr) => <tspan key={i} x={a} dy={i ? 12 : -(arr.length - 1) * 6}>{p}</tspan>) : s.name}</text>
              : <text x={(G.plat0 + G.plat1) / 2} y={a + 4} class="ll-pname">{s.name}</text>}
          </g>); })}
        {/* составы */}
        {items.map(({ m, a, lane, dir, row }, i) => { const [x, y] = P(a, lane); const lab = wide ? (m.where === 'turn' ? [m.st === 'bot' ? x + 16 : x - 16, lane + 34] : [x, lane + (m.track === 'I' ? -25 - row * 22 : 20 + row * 22)]) : [lane + (m.track === 'I' || m.where === 'turn' ? 10 : -10), a + 4 + row * 22]; const anchor = wide ? (m.where === 'turn' ? (m.st === 'bot' ? 'end' : 'start') : 'middle') : m.track === 'I' || m.where === 'turn' ? 'start' : 'end'; return (
          <g key={i}>
            <Train x={x} y={y} dir={dir} vertical={!wide} p={m.p} sel={sel && sel.run === m.run} onClick={() => setPick(pick?.run === m.run ? null : m)} title={`${routeLabel(m)} · ${m.label}`} />
            <text x={wide ? lab[0] : lab[0]} y={wide ? lab[1] : lab[1]} text-anchor={anchor} class={`ll-lab ${m.p === 0 ? 'np' : ''}`}>{wide ? <><tspan x={lab[0]}>{routeLabel(m)}</tspan><tspan x={lab[0]} dy="10" class="ll-act">{m.label}{m.cd != null ? ` · ${mmss(m.cd)}` : ''}</tspan></>
              : <><tspan x={lab[0]}>{m.p === 0 ? `№${m.train ?? '—'}` : `М${m.route ?? '—'}·№${m.train ?? '?'}`}</tspan><tspan x={lab[0]} dy="10" class="ll-act">{m.cd != null ? mmss(m.cd) : SHORT[m.where] || ''}</tspan></>}</text>
          </g>); })}
      </svg>
    </div>
    {sel && <div class="ll-detail card"><b>{routeLabel(sel)}</b><div>{sel.track === 'I' ? 'I путь → к Ботанической' : 'II путь ← к Пр. Космонавтов'} · {STATIONS.find((s) => s.id === sel.st)?.name}{sel.st2 ? ` → ${STATIONS.find((s) => s.id === sel.st2)?.name}` : ''}</div>
      <div>{sel.label}{(() => { const r = sel.nextRun || sel.run; const e = r.ev.find((x) => x.A > sec || x.D > sec); return e ? ` · ближайшее событие: ${e.A > sec ? 'прибытие' : 'отправление'} ${STATIONS.find((s) => s.id === e.st)?.name} в ${hhmmss(e.A > sec ? e.A : e.D)}` : ''; })()}</div>
      <button class="link" onClick={() => setPick(null)}>Закрыть</button></div>}
    <div class="ll-legend small muted"><span><i class="lg-p" /> с пассажирами</span><span><i class="lg-np" /> без пассажиров</span><span>● на ССВ</span><span>Фары и конус — головной вагон по направлению движения</span></div>
  </div>);
}
