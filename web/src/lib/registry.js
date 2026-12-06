// Единый реестр плиток и разделов на сайте. Список приходит с сервера (GET /api/registry: уже с правками владельца и с проверкой прав);
// пока он не загрузился или сервер недоступен, показываются начальные значения из кода — внешний вид и ссылки те же.
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api.js';
import { navigate } from '../ui.jsx';
import { useApp, can } from '../app.jsx';
import { REGISTRY_DEFAULTS, DEFAULT_BY_ID, GROUPS } from '../../../worker/src/registry-defaults.js';

export { GROUPS };
const fallback = REGISTRY_DEFAULTS.map((d) => ({ ...DEFAULT_BY_ID[d.id], items: d.items || [], image_url: null, icon_color: null, icon_bg: null }));

/** Кто видит по умолчанию (gate): any | owner | section:код | perm:право|право */
export function gateOk(user, gate = 'any') {
  if (!user) return false;
  if (gate === 'any') return true;
  if (gate === 'owner') return !!user.is_owner;
  if (gate.startsWith('section:')) return user.sections.includes(gate.slice(8));
  if (gate.startsWith('perm:')) return gate.slice(5).split('|').some((p) => can(user, p));
  return false;
}
/** Плитки группы в порядке владельца: только видимые, доступные этому человеку */
export function tilesOf(registry, user, group) {
  const list = registry || fallback.filter((t) => !t.owner_only || user?.is_owner);
  return list.filter((t) => t.group === group && gateOk(user, t.gate) && (registry ? true : !t.owner_only || user?.is_owner)).sort((a, b) => a.sort - b.sort);
}
export function useTiles(group) {
  const { registry, user } = useApp();
  return tilesOf(registry, user, group);
}
export function useTile(id) {
  const { registry } = useApp();
  return (registry || fallback).find((t) => t.id === id) || DEFAULT_BY_ID[id] || null;
}
/** Открыть плитку: внутренний адрес или внешняя ссылка https */
export function openTile(t) {
  const to = t.to || '/';
  if (/^https:\/\//.test(to)) window.open(to, '_blank', 'noopener,noreferrer');
  else navigate(to);
}
export const loadRegistry = () => api('/api/registry').then((r) => r.tiles);

/** Текст страницы раздела (Markdown, который владелец написал в админке) */
export function usePageBody(id) {
  const [d, setD] = useState(undefined);
  useEffect(() => { api('/api/registry/page?id=' + encodeURIComponent(id)).then(setD).catch(() => setD(null)); }, [id]);
  return d;
}
