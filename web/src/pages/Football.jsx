import { useState } from 'preact/hooks';
import { api, mediaUrl, downloadBlob } from '../api.js';
import { useApp } from '../app.jsx';
import { Tiles, SectionBg, navigate, Header, Card, Btn, useAsync, Loading, ErrorBox, Empty, Markdown, Badge, SampleBadge, VideoPlayer, fmtDate, toast, ROLE_FB, DIFF, MediaImg, Cover, VideoCover, Icon } from '../ui.jsx';
import { NodeTiles } from './Nodes.jsx';
import { HolidayScene } from '../lib/holiday.jsx';
import { FootballHub, MatchWeather, TeamCard, Forecast, Ready, MyShift, Handbook } from './FootballMore.jsx';

export function FootballHome() {
  const { settings } = useApp();
  return (
    <div class="section-page">
      <SectionBg url={settings.image_urls?.football_bg} mobileUrl={settings.image_urls?.football_bg_mobile} />
      <div class="container">
        <Header title="Футбол · Екатеринбург Арена" back="/volunteer" />
        <HolidayScene settings={settings} section="football" />
        <NodeTiles parent="football" />
        <FootballHub />
      </div>
    </div>
  );
}

const posQ = (query) => (query.pos ? `?position_id=${query.pos}` : '');
const posH = (query) => (query.pos ? `?pos=${query.pos}` : '');

export function MatchPage({ id, tab }) {
  const { settings, query } = useApp();
  const r = useAsync(() => api(`/api/football/matches/${id}${posQ(query)}`), [id, query.pos]);
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Матч" back="/volunteer/football/matches" /><ErrorBox error={r.error} /></div>;
  const d = r.data;
  const base = `/volunteer/football/match/${id}`;
  const go = (t) => navigate(`${base}/${t}${posH(query)}`);
  // плитки матча (A47): общие из «Оформления» + новые (прогноз, справочник, моя смена, готовность); владелец меняет подписи/порядок/видимость в «Оформлении матча»
  const lead = d.supervisor || ['teamlead', 'supervisor', 'manager'].includes(d.assignment?.role);
  const EXTRA = [{ id: 'forecast', title: 'Прогноз', icon: 'chart' }, { id: 'handbook', title: 'Справочник позиции', icon: 'book' }, { id: 'myshift', title: 'Моя смена на Арене', icon: 'pin' }, { id: 'ready', title: 'Готовность', icon: 'check' }];
  const mt = d.match.meta?.tiles || {};
  const tiles = [...(settings.tiles?.football || []), ...EXTRA.filter((x) => !(settings.tiles?.football || []).some((t) => t.id === x.id))]
    .filter((t) => (t.id !== 'results' || d.supervisor) && (t.id !== 'ready' || lead) && mt[t.id]?.hidden !== true)
    .map((t, i) => ({ ...t, title: mt[t.id]?.title || t.title, _s: mt[t.id]?.sort ?? i, ...(mt[t.id]?.accent ? { icon_bg: mt[t.id].accent } : {}) }))
    .sort((a, b) => a._s - b._s);
  const hero = d.match.hero_media_id;
  return (
    <div class="section-page">
      {hero ? <div class="page-bg"><MediaImg id={hero} /><div class="page-bg-dim" /></div> : <SectionBg url={settings.image_urls?.football_bg} mobileUrl={settings.image_urls?.football_bg_mobile} />}
      <div class="container">
        <Header title={d.match.title} back={tab ? `${base}${posH(query)}` : '/volunteer/football/matches'} />
        <Card class="match-head">
          <b>{fmtDate(d.match.starts_at)}</b> · {d.match.venue} <SampleBadge show={d.match.is_sample} />
          {d.position && <div>Позиция: <b>{d.position.title}</b>{d.assignment?.role && <> · Роль: <b>{ROLE_FB[d.assignment.role]}</b></>}</div>}
          {d.assignment?.ends_at && <div class="muted small">Доступ до {fmtDate(d.assignment.ends_at)} (Екб)</div>}
        </Card>
        {!tab && <MatchWeather id={id} />}
        {!tab && !d.staff && <TeamCard id={id} />}
        {!tab && <Tiles tiles={tiles} layout={settings.site?.tile_layout} size={settings.site?.tile_size} onOpen={(t) => go(t.id)} />}
        {tab === 'info' && <Info items={d.announcements} />}
        {tab === 'lessons' && (d.lessons.length ? <div class="lesson-list">{d.lessons.map((l) => (
          <a class="card lesson-card" key={l.id} href={`#${base}/lesson/${l.id}${posH(query)}`}><b>{l.title}</b>{l.goal && <span class="muted small">Цель: {l.goal}</span>}{l.updated_at && <span class="muted small">Обновлено {fmtDate(l.updated_at)}</span>}<span class="vcard-go">Открыть урок →</span></a>))}</div> : <Empty>Уроков пока нет</Empty>)}
        {tab === 'videos' && (d.videos.length ? <div class="cover-grid">{d.videos.map((v) => (
          <a class="vcard" key={v.id} href={`#${base}/video/${v.id}${posH(query)}`}><VideoCover v={v} settings={settings} icon="ball" /><span class="vcard-body"><b>{v.title}</b><span class="muted small">{[v.topic, v.subtopic].filter(Boolean).join(' · ')}</span><span class="vcard-go">Смотреть →</span></span></a>))}</div> : <Empty>Видео пока нет</Empty>)}
        {tab === 'tests' && <Tests tests={d.tests} />}
        {tab === 'faq' && (d.faq.length ? d.faq.map((f) => <details class="card faq" key={f.id}><summary>{f.question}</summary><p>{f.answer}</p></details>) : <Empty>Вопросов пока нет</Empty>)}
        {tab === 'results' && d.supervisor && <Results tests={d.tests} positionId={query.pos} />}
        {tab === 'forecast' && <Forecast id={id} />}
        {tab === 'handbook' && <Handbook matchId={Number(id)} pos={Number(query.pos) || d.position?.id || null} />}
        {tab === 'myshift' && <MyShift id={id} />}
        {tab === 'ready' && <Ready id={id} pos={Number(query.pos) || null} />}
      </div>
    </div>
  );
}

// Информация к матчу: свежие публикации сверху, с датой обновления
function Info({ items }) {
  if (!items.length) return <Empty>Публикаций для вашей позиции пока нет</Empty>;
  const fresh = (a) => Date.now() - Date.parse(a.updated_at || a.created_at) < 2 * 86400e3;
  return items.map((a) => (
    <Card key={a.id}>
      <h3>{a.title} {fresh(a) && <Badge tone="blue">Новое</Badge>}</h3>
      <div class="muted small">Обновлено {fmtDate(a.updated_at || a.created_at)} (Екб)</div>
      <Markdown text={a.body} />
      <div class="row wrap">
        {a.media_ids.map((m) => <Btn kind="secondary" key={m} onClick={async () => { try { window.open(await mediaUrl(m), '_blank'); } catch (e) { toast(e.message, 'err'); } }}>📎 Вложение</Btn>)}
        {a.links.map((l, i) => <a class="btn btn-ghost" key={i} href={l.url || l} target="_blank" rel="noopener">{l.title || l.url || l} ↗</a>)}
      </div>
    </Card>
  ));
}

export function LessonPage({ id, item }) {
  const { query } = useApp();
  const r = useAsync(() => api(`/api/football/matches/${id}/lessons/${item}${posQ(query)}`), [id, item]);
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Урок" back={`/volunteer/football/match/${id}/lessons${posH(query)}`} /><ErrorBox error={r.error} /></div>;
  const { lesson: l, video } = r.data;
  return (
    <div class="container narrow">
      <Header title="Урок" back={`/volunteer/football/match/${id}/lessons${posH(query)}`} />
      <Card class="reading">
        <h2 style="margin-top:0">{l.title}</h2>
        {l.goal && <p class="muted">Цель: {l.goal}</p>}
        {video && <VideoPlayer video={video} />}
        <Markdown text={l.body} />
        {l.media_ids.length > 0 && <div class="row wrap">{l.media_ids.map((m) => <MediaImg key={m} id={m} class="memo-img" />)}</div>}
        {l.updated_at && <p class="muted small">Обновлено {fmtDate(l.updated_at)}</p>}
      </Card>
    </div>
  );
}
export function FbVideoPage({ id, item }) {
  const { query } = useApp();
  const r = useAsync(() => api(`/api/football/matches/${id}/videos/${item}${posQ(query)}`), [id, item]);
  const back = `/volunteer/football/match/${id}/videos${posH(query)}`;
  if (r.loading) return <Loading />;
  if (r.error) return <div class="container"><Header title="Видео" back={back} /><ErrorBox error={r.error} /></div>;
  const v = r.data.video;
  return (
    <div class="container">
      <Header title="Видео" back={back} />
      <Card>
        <VideoPlayer video={v} />
        {v.external_url && v.media_id && <a class="btn btn-ghost" href={v.external_url} target="_blank" rel="noopener">Не открывается? Открыть на исходной площадке ↗</a>}
        <h2 style="margin:8px 0 4px">{v.title}</h2>
        <div class="muted small">{[v.topic, v.subtopic].filter(Boolean).join(' · ')}</div>
        {v.description && <Markdown text={v.description} />}
      </Card>
    </div>
  );
}

function Tests({ tests }) {
  if (!tests.length) return <Empty>Тестов для вашей позиции пока нет</Empty>;
  const start = async (t) => { try { const a = await api('/api/tests/start', { method: 'POST', body: { kind: 'test', test_id: t.id } }); navigate(`/attempt/${a.attempt_id}`); } catch (e) { toast(e.message, 'err'); } };
  return tests.map((t) => {
    const close = t.closes_at ? Date.parse(t.closes_at) : null;
    const until = close ? Math.max(0, Math.floor((close - Date.now()) / 60000)) : null;
    const eff = until !== null ? Math.min(t.minutes, until) : t.minutes;
    return (
      <Card key={t.id}>
        <h3>{t.title} <SampleBadge show={t.is_sample} /></h3>
        <p class="muted">{t.count} вопросов · уровень: {DIFF[t.level] || 'все'} · порог {t.pass_pct ?? 70}% · {t.manual ? 'старт по кнопке администратора' : `окно: ${fmtDate(t.opens_at)} – ${fmtDate(t.closes_at)} (Екб)`}</p>
        <p class="duration"><Icon name="clock" size={18} /> Время на попытку: <b>{eff} мин</b>{eff < t.minutes ? ` (тест закрывается раньше, чем истекут ${t.minutes} мин)` : ` (${t.count} вопр. = ${t.minutes} мин)`}</p>
        <p class="small muted">Результат будет виден сразу после отправки. При окончании времени введённые ответы сохраняются, пустые отмечаются как пропущенные.</p>
        {t.window.open ? <Btn onClick={() => start(t)}>Начать / продолжить</Btn> : <Badge>{t.window.reason}</Badge>}
      </Card>
    );
  });
}

function Results({ tests, positionId }) {
  const [sel, setSel] = useState(tests[0]?.id);
  const r = useAsync(() => (sel ? api(`/api/reports/tests/${sel}/summary${positionId ? `?position_id=${positionId}` : ''}`) : Promise.resolve(null)), [sel]);
  if (!tests.length) return <Empty>Тестов нет</Empty>;
  return (
    <>
      <div class="row wrap"><select value={sel} onChange={(e) => setSel(Number(e.target.value))}>{tests.map((t) => <option value={t.id} key={t.id}>{t.title}</option>)}</select>
        <Btn kind="secondary" onClick={() => downloadBlob(`/api/reports/tests/${sel}/pdf${positionId ? `?position_id=${positionId}` : ''}`, `otchet-${sel}.pdf`).catch((e) => toast(e.message, 'err'))}>Скачать PDF-отчёт</Btn></div>
      {r.loading ? <Loading /> : <ErrorBox error={r.error} />}
      {r.data && <ReportView s={r.data} />}
    </>
  );
}

export function ReportView({ s }) {
  return <>
    <p class="muted small">Тест «{s.test.title}», версия {s.test.version}. {s.note}</p>
    {s.positions.map((p) => <PositionSummary key={p.position.id} p={p} passPct={s.test.pass_pct} />)}
    {s.top_errors?.length > 0 && <Card><h3>Рейтинг ошибок</h3>{s.top_errors.map((e, i) => (
      <div class="err-row" key={i}><div class="small">{i + 1}. {e.text}</div><div class="bar"><span style={{ width: `${e.share}%` }} /></div><div class="muted small">n = {e.n} из {e.issued} получивших ({e.share}%)</div></div>))}</Card>}
  </>;
}
export function PositionSummary({ p, passPct }) {
  const total = Math.max(1, p.assigned);
  const seg = [['not_started', 'Не приступили', '#c9ccd3'], ['in_progress', 'Проходят', '#5a9af2'], ['pending_review', 'Ждут проверки', '#f6b13a'], ['graded', 'Итог', '#34b36b']];
  return (
    <Card>
      <h3>{p.position.title} {p.preliminary && <Badge tone="orange">Предварительный</Badge>}</h3>
      <div class="statusbar">{seg.map(([k, , c]) => p.counts[k] ? <span key={k} style={{ width: `${(p.counts[k] / total) * 100}%`, background: c }} /> : null)}</div>
      <div class="row wrap small">{seg.map(([k, t, c]) => <span key={k}><i class="dot-legend" style={{ background: c }} /> {t}: {p.counts[k]}</span>)}</div>
      <p>Назначено: <b>{p.assigned}</b> · Приступили: <b>{p.started}</b> · Завершили: <b>{p.finished}</b> · Прошли (порог {passPct}%): <b>{p.passed}</b> · Средний %: <b>{p.avg_pct ?? '—'}</b></p>
      <div class="table-wrap"><table class="table"><thead><tr><th>ФИО</th><th>Статус</th><th>Баллы</th><th>%</th><th>Попыток</th><th>Сдано</th></tr></thead>
        <tbody>{p.rows.map((x, i) => <tr key={i} class={x.attempt_id ? 'clickable' : ''} onClick={() => x.attempt_id && navigate(`/attempt/${x.attempt_id}`)}><td>{x.full_name}</td><td>{{ not_started: 'Не приступил', in_progress: 'Проходит', pending_review: 'Ждёт проверки', graded: x.passed ? 'Прошёл' : 'Не прошёл' }[x.status]}</td><td>{x.score ?? '—'}{x.max ? `/${x.max}` : ''}</td><td>{x.pct ?? '—'}</td><td>{x.attempts}</td><td>{fmtDate(x.submitted_at)}</td></tr>)}</tbody></table></div>
    </Card>
  );
}
