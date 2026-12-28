import { t } from '$lib/i18n/t';
import { HIDDEN_NODE_TYPES } from '$lib/node-types';

/**
 * portal#2697: the bounded graph route (`GET /core/v1/graph/memories/:memoryId`, amalit-server#8919) as the graph pane uses it.
 * The route answers the memory's most recently changed nodes (at most 5,000) and the links among them (at most 20,000) as index
 * pairs into `nodes`; nothing here asks for more. Pure: no fetch, no DOM.
 */
export interface GraphRouteNode { id: string; name: string; kind: string }
export interface GraphRoute {
  nodes: GraphRouteNode[];
  /** Pairs of indexes into `nodes`, not ids. */
  edges: Array<[number, number]>;
  limits: { nodes: number; edges: number };
  truncated: { nodes: boolean; edges: boolean };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** The route's answer, or null when it is not that shape. A node without an id or name, and a link that points outside the nodes, are dropped. */
export function parseGraphRoute(body: unknown): GraphRoute | null {
  if (!isObject(body) || !Array.isArray(body.nodes) || !Array.isArray(body.edges) || !isObject(body.limits) || !isObject(body.truncated)) return null;
  // A dropped node shifts every index after it, so the pairs are re-pointed through the kept nodes.
  const kept = new Map<number, number>();
  const nodes: GraphRouteNode[] = [];
  body.nodes.forEach((n, i) => {
    if (!isObject(n) || typeof n.id !== 'string' || n.id === '' || typeof n.name !== 'string') return;
    kept.set(i, nodes.length);
    nodes.push({ id: n.id, name: n.name, kind: typeof n.kind === 'string' && n.kind !== '' ? n.kind : 'info' });
  });
  const edges: Array<[number, number]> = [];
  for (const e of body.edges) {
    if (!Array.isArray(e) || e.length !== 2) continue;
    const [a, b] = e as unknown[];
    if (typeof a !== 'number' || typeof b !== 'number' || !Number.isInteger(a) || !Number.isInteger(b)) continue;
    const from = kept.get(a);
    const to = kept.get(b);
    if (from !== undefined && to !== undefined) edges.push([from, to]);
  }
  return {
    nodes,
    edges,
    limits: { nodes: count(body.limits.nodes), edges: count(body.limits.edges) },
    truncated: { nodes: body.truncated.nodes === true, edges: body.truncated.edges === true },
  };
}

/** The links as id pairs, through the nodes of this answer. */
export function routeEdges(route: GraphRoute): Array<{ from: string; to: string }> {
  return route.edges.map(([a, b]) => ({ from: route.nodes[a]!.id, to: route.nodes[b]!.id }));
}

const fmt = (n: number) => n.toLocaleString('en-US');

/** One sentence per cause. `nodes` and `edges` are cut independently, so a links-only cut says nothing about nodes. */
export function cutNotices(route: GraphRoute): string[] {
  const out: string[] = [];
  if (route.truncated.nodes) out.push(t('graph.cut.nodes', 'Showing the {count} most recently changed nodes; the others are not shown.', { count: fmt(route.limits.nodes) }));
  if (route.truncated.edges) out.push(t('graph.cut.edges', 'Showing {count} of the links between these nodes.', { count: fmt(route.limits.edges) }));
  return out;
}

/** The node the page was pointed at (`?focus=`, a search hit) is not in the returned set. */
export function outOfSetNotice(limit: number, cut: boolean): string {
  // Not cut: the set is the whole memory, so a missing node is deleted or unreadable, not "older".
  if (!cut) return t('graph.out-of-set-whole', 'That node is not in this graph. It may have been deleted, or you cannot read it.');
  return t('graph.out-of-set', 'That node is not among the {count} most recently changed, so the graph does not show it.', { count: fmt(limit) });
}

const fmtInt = (n: number) => n.toLocaleString('en-US');
/** "1 link", "2 links": the singular for exactly one. */
export function countLabel(n: number, what: 'node' | 'link'): string {
  if (what === 'node') return n === 1 ? t('graph.count.node', '{count} node', { count: fmtInt(n) }) : t('graph.count.nodes', '{count} nodes', { count: fmtInt(n) });
  return n === 1 ? t('graph.count.link', '{count} link', { count: fmtInt(n) }) : t('graph.count.links', '{count} links', { count: fmtInt(n) });
}

const PALETTE = ['#58a6ff', '#3fb950', '#d29922', '#bc8cff', '#f97583', '#56d4dd', '#f0883e', '#a5a5ff'];
function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** A colour per kind, by sorted kind name so it does not move with the set shown; past the palette, golden-angle hues, so no two share one. */
export function kindColors(kinds: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>();
  [...new Set(kinds)].sort().forEach((kind, i) => out.set(kind, i < PALETTE.length ? PALETTE[i]! : hslHex(((i - PALETTE.length) * 137.508 + 20) % 360, 0.65, 0.6)));
  return out;
}

export interface VisibleGraph {
  nodes: GraphRouteNode[];
  edges: Array<{ from: string; to: string }>;
  /** Nodes left out because their type is hidden by default; never "no nodes". */
  hiddenCount: number;
}

/** The set the pane draws: the route's set, minus the hidden types unless they are asked for, and the links that touched them. */
export function visibleGraph(route: GraphRoute, showHidden: boolean): VisibleGraph {
  const shown = new Set<string>();
  const nodes = route.nodes.filter((n) => {
    const keep = showHidden || !HIDDEN_NODE_TYPES.has(n.kind);
    if (keep) shown.add(n.id);
    return keep;
  });
  const edges = routeEdges(route).filter((e) => shown.has(e.from) && shown.has(e.to));
  return { nodes, edges, hiddenCount: route.nodes.length - nodes.length };
}

export type GraphFailureKind = 'memory-unavailable' | 'route-off' | 'bad-limit' | 'rate-limited' | 'unauthenticated' | 'forbidden' | 'fault' | 'network';
export interface GraphFailure { kind: GraphFailureKind; retryAfterSeconds?: number; requestId?: string }

/** Seconds to wait before another try: delta-seconds or an HTTP date, at least 1 and at most an hour; 60 when the header is absent or unreadable. */
export function retryAfterSeconds(header: string | null | undefined, now: number = Date.now()): number {
  const clamp = (s: number) => Math.min(3600, Math.max(1, Math.ceil(s)));
  if (!header) return 60;
  if (/^\d+$/.test(header.trim())) return clamp(Number(header));
  const at = Date.parse(header);
  return Number.isNaN(at) ? 60 : clamp((at - now) / 1000);
}

/** The proxy passes the route's status and typed body through; this says which plain state each one is. */
export function classifyGraphAnswer(status: number, body: unknown, retryAfter: string | null): GraphFailure {
  const code = isObject(body) && typeof body.code === 'string' ? body.code : null;
  const requestId = isObject(body) && typeof body.requestId === 'string' ? body.requestId : undefined;
  if (status === 404) return { kind: code === 'MEMORY_NOT_FOUND' ? 'memory-unavailable' : 'route-off' };
  if (status === 400) return { kind: 'bad-limit' };
  if (status === 401) return { kind: 'unauthenticated' };
  if (status === 403) return { kind: 'forbidden' };
  if (status === 429) return { kind: 'rate-limited', retryAfterSeconds: retryAfterSeconds(retryAfter) };
  return { kind: 'fault', ...(requestId ? { requestId } : {}) };
}

export function failureText(f: GraphFailure): string {
  switch (f.kind) {
    case 'memory-unavailable': return t('graph.state.memory-unavailable', "The graph isn't available for this memory.");
    case 'route-off': return t('graph.state.route-off', 'The graph view is not available on this server.');
    case 'bad-limit': return t('graph.state.bad-limit', 'The graph request was refused. Reload the page to try again.');
    case 'rate-limited': return t('graph.state.rate-limited', 'The graph has been opened too often just now.');
    case 'unauthenticated': return t('graph.state.unauthenticated', 'Sign in again to see the graph.');
    case 'forbidden': return t('graph.state.forbidden', 'You do not have access to the graph of this memory.');
    case 'network': return t('graph.state.network', 'The graph could not be loaded. Check your connection and try again.');
    default:
      return f.requestId
        ? t('graph.state.fault-id', 'Something went wrong loading the graph. Quote request {id} if you ask for help.', { id: f.requestId })
        : t('graph.state.fault', 'Something went wrong loading the graph.');
  }
}

/** Labels cost a draw per node: drawn only while at most this many nodes are inside the view. */
export const LABEL_BUDGET = 300;
export const labelsDrawn = (nodesInView: number): boolean => nodesInView <= LABEL_BUDGET;

/** An abstract in an encrypted memory read without the key comes back as stored; it is shown as a locked state, never as text. */
export const isSealedAbstract = (abstract: string | null | undefined): boolean => typeof abstract === 'string' && /^enc:v\d+:/.test(abstract);

export const hiddenOnlyNotice = (): string =>
  t('graph.hidden-only', 'The most recently changed nodes are all of hidden types (record, system and comment). Show them to see the graph.');
