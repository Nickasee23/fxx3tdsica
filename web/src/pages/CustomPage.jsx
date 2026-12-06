// Страница своей плитки (без адреса): заголовок и текст пишет владелец в «Плитки и разделы». Закрытые плитки (роли, «только владелец») сервер не отдаёт.
import { Header, Card, Empty, Loading, Markdown } from '../ui.jsx';
import { usePageBody } from '../lib/registry.js';

export function CustomPage({ slug }) {
  const p = usePageBody('custom/' + slug);
  if (p === undefined) return <Loading />;
  if (p === null) return <div class="container"><Header title="Страница не найдена" back="/" /><Empty>Такой страницы нет.</Empty></div>;
  return (<div class="container"><Header title={p.title} back="/" />{p.body ? <Card><Markdown text={p.body} /></Card> : <Empty>Раздел пока пуст.</Empty>}</div>);
}
