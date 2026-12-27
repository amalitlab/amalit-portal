/**
 * portal#2697: the bounded graph route's answer (`GET /core/v1/graph/memories/:memoryId`, amalit-server#8919) turned into what the
 * graph pane shows. Pure logic: shape check, index pairs to ids, the cut notice per cause, the hidden-types filter, one plain state
 * per refusal, and the sealed-abstract rule.
 */
import { describe, expect, it } from 'vitest';
import {
  LABEL_BUDGET,
  classifyGraphAnswer,
  cutNotices,
  failureText,
  isSealedAbstract,
  labelsDrawn,
  outOfSetNotice,
  kindColors,
  countLabel,
  parseGraphRoute,
  retryAfterSeconds,
  routeEdges,
  visibleGraph,
} from './bounded';

const route = (over: Record<string, unknown> = {}) => ({
  nodes: [
    { id: 'n-a', name: 'A', kind: 'info' },
    { id: 'n-b', name: 'B', kind: 'info' },
    { id: 'n-c', name: 'C', kind: 'comment' },
  ],
  edges: [[2, 0], [1, 2], [0, 1]],
  limits: { nodes: 5000, edges: 20000 },
  truncated: { nodes: false, edges: false },
  ...over,
});

describe('parseGraphRoute', () => {
  it('accepts the route shape and nothing else', () => {
    expect(parseGraphRoute(route())).not.toBeNull();
    for (const bad of [null, 'x', 7, [], {}, route({ nodes: 'x' }), route({ edges: {} }), route({ limits: null }), route({ truncated: null })]) {
      expect(parseGraphRoute(bad)).toBeNull();
    }
  });
  it('drops a node without an id or a name, and an edge that points outside the nodes', () => {
    const parsed = parseGraphRoute(route({ nodes: [{ id: 'n-a', name: 'A', kind: 'info' }, { name: 'no id', kind: 'info' }, { id: 'n-b', name: 'B' }], edges: [[0, 2], [0, 1], [0, 9], [-1, 0], [0.5, 1], ['0', 1]] }))!;
    expect(parsed.nodes.map((n) => n.id)).toEqual(['n-a', 'n-b']);
    expect(parsed.nodes[1]!.kind).toBe('info');
    // [0, 2] pointed at B, which is index 1 once the node without an id is dropped; [0, 1] pointed at the dropped node.
    expect(parsed.edges).toEqual([[0, 1]]);
  });
});

describe('routeEdges: index pairs map to the right ids', () => {
  it('maps each pair through the nodes of THIS answer, whatever their order', () => {
    const parsed = parseGraphRoute(route())!;
    expect(routeEdges(parsed)).toEqual([{ from: 'n-c', to: 'n-a' }, { from: 'n-b', to: 'n-c' }, { from: 'n-a', to: 'n-b' }]);
  });
  it('follows a shuffled node order, not the ids', () => {
    const shuffled = parseGraphRoute(route({
      nodes: [{ id: 'z', name: 'Z', kind: 'info' }, { id: 'a', name: 'A', kind: 'info' }, { id: 'm', name: 'M', kind: 'info' }],
      edges: [[0, 1], [2, 0]],
    }))!;
    expect(routeEdges(shuffled)).toEqual([{ from: 'z', to: 'a' }, { from: 'm', to: 'z' }]);
  });
});

describe('cutNotices: one text per cause', () => {
  it('says nothing when nothing is cut, including exactly at the cap', () => {
    expect(cutNotices(parseGraphRoute(route())!)).toEqual([]);
    const atCap = parseGraphRoute(route({ nodes: Array.from({ length: 5000 }, (_, i) => ({ id: `n${i}`, name: `N${i}`, kind: 'info' })), edges: [], truncated: { nodes: false, edges: false } }))!;
    expect(cutNotices(atCap)).toEqual([]);
  });
  it('nodes cut: the most recently changed nodes, the others not shown', () => {
    expect(cutNotices(parseGraphRoute(route({ truncated: { nodes: true, edges: false } }))!)).toEqual([
      'Showing the 5,000 most recently changed nodes; the others are not shown.',
    ]);
  });
  it('links cut only: says nothing about older nodes, every node is there', () => {
    const notices = cutNotices(parseGraphRoute(route({ truncated: { nodes: false, edges: true } }))!);
    expect(notices).toEqual(['Showing 20,000 of the links between these nodes.']);
    expect(notices.join(' ')).not.toMatch(/older|others|recent/i);
  });
  it('both cut: both sentences, numbers from limits', () => {
    expect(cutNotices(parseGraphRoute(route({ limits: { nodes: 1200, edges: 3400 }, truncated: { nodes: true, edges: true } }))!)).toEqual([
      'Showing the 1,200 most recently changed nodes; the others are not shown.',
      'Showing 3,400 of the links between these nodes.',
    ]);
  });
});

describe('visibleGraph: the hidden-types toggle filters on kind in the browser', () => {
  it('hides record, system and comment by default and drops the edges that touch them', () => {
    const v = visibleGraph(parseGraphRoute(route())!, false);
    expect(v.nodes.map((n) => n.id)).toEqual(['n-a', 'n-b']);
    expect(v.edges).toEqual([{ from: 'n-a', to: 'n-b' }]);
    expect(v.hiddenCount).toBe(1);
  });
  it('shows everything when the toggle is on', () => {
    const v = visibleGraph(parseGraphRoute(route())!, true);
    expect(v.nodes).toHaveLength(3);
    expect(v.edges).toHaveLength(3);
    expect(v.hiddenCount).toBe(0);
  });
  it('a set of only hidden kinds shows no nodes and counts them as hidden, not as an empty memory', () => {
    const only = parseGraphRoute(route({ nodes: [{ id: 'c1', name: 'c', kind: 'comment' }, { id: 'r1', name: 'r', kind: 'record' }], edges: [[0, 1]] }))!;
    const off = visibleGraph(only, false);
    expect(off.nodes).toEqual([]);
    expect(off.hiddenCount).toBe(2);
    expect(visibleGraph(only, true).nodes).toHaveLength(2);
  });
});

describe('classifyGraphAnswer: every answer of the route has its own state', () => {
  it('404 MEMORY_NOT_FOUND is "not available for this memory", never "does not exist"', () => {
    const f = classifyGraphAnswer(404, { error: 'x', code: 'MEMORY_NOT_FOUND', requestId: 'r1' }, null);
    expect(f.kind).toBe('memory-unavailable');
    expect(failureText(f)).toBe("The graph isn't available for this memory.");
    expect(failureText(f)).not.toMatch(/exist/i);
  });
  it('404 without that code is the route being off or the server older: the only one that says "not available on this server"', () => {
    for (const body of [null, {}, { error: 'Not found' }, 'Not Found']) {
      const f = classifyGraphAnswer(404, body, null);
      expect(f.kind).toBe('route-off');
      expect(failureText(f)).toBe('The graph view is not available on this server.');
    }
    expect(failureText(classifyGraphAnswer(404, { code: 'MEMORY_NOT_FOUND' }, null))).not.toMatch(/on this server/);
  });
  it('400 INVALID_LIMIT, 401, 403 and 429 each have their own words', () => {
    expect(classifyGraphAnswer(400, { code: 'INVALID_LIMIT' }, null).kind).toBe('bad-limit');
    expect(classifyGraphAnswer(401, { code: 'UNAUTHENTICATED' }, null).kind).toBe('unauthenticated');
    expect(classifyGraphAnswer(403, { code: 'FORBIDDEN' }, null).kind).toBe('forbidden');
    const limited = classifyGraphAnswer(429, null, '30');
    expect(limited.kind).toBe('rate-limited');
    expect(limited.retryAfterSeconds).toBe(30);
    const texts = new Set(['bad-limit', 'unauthenticated', 'forbidden', 'rate-limited', 'memory-unavailable', 'route-off', 'fault', 'network'].map((kind) => failureText({ kind } as never)));
    expect(texts.size).toBe(8);
  });
  it('a server fault keeps the request id for support; an unknown status is a fault too', () => {
    const f = classifyGraphAnswer(500, { error: 'boom', code: 'INTERNAL_SERVER_ERROR', requestId: 'req-77' }, null);
    expect(f).toMatchObject({ kind: 'fault', requestId: 'req-77' });
    expect(failureText(f)).toContain('req-77');
    expect(classifyGraphAnswer(502, null, null).kind).toBe('fault');
    expect(failureText(classifyGraphAnswer(500, null, null))).not.toContain('undefined');
  });
});

describe('retryAfterSeconds', () => {
  it('reads delta-seconds and an HTTP date, never below 1 nor above an hour, and falls back when it is absent', () => {
    expect(retryAfterSeconds('12')).toBe(12);
    expect(retryAfterSeconds('0')).toBe(1);
    expect(retryAfterSeconds('999999')).toBe(3600);
    expect(retryAfterSeconds(null)).toBe(60);
    expect(retryAfterSeconds('soon')).toBe(60);
    const now = Date.parse('2026-12-28T10:00:00Z');
    expect(retryAfterSeconds('Mon, 28 Dec 2026 10:00:45 GMT', now)).toBe(45);
  });
});

describe('the label budget', () => {
  it('draws labels only when at most 300 nodes are inside the view', () => {
    expect(LABEL_BUDGET).toBe(300);
    expect(labelsDrawn(300)).toBe(true);
    expect(labelsDrawn(301)).toBe(false);
    expect(labelsDrawn(0)).toBe(true);
  });
});

describe('a sealed abstract', () => {
  it('is recognised by its prefix and never treated as text', () => {
    expect(isSealedAbstract('enc:v1:AAAA')).toBe(true);
    expect(isSealedAbstract('enc:v2:AAAA')).toBe(true);
    expect(isSealedAbstract('enc:vx:AAAA')).toBe(false);
    expect(isSealedAbstract('ENC:v1:AAAA')).toBe(false);
    expect(isSealedAbstract('a plain abstract')).toBe(false);
    expect(isSealedAbstract(null)).toBe(false);
    expect(isSealedAbstract(undefined)).toBe(false);
  });
});

describe('outOfSetNotice', () => {
  it('names the number from limits and the same words as the cut notice', () => {
    expect(outOfSetNotice(5000, false)).toBe('That node is not in this graph. It may have been deleted, or you cannot read it.');
    expect(outOfSetNotice(5000, true)).toBe('That node is not among the 5,000 most recently changed, so the graph does not show it.');
  });
});

describe('countLabel (#3704): one link, not "1 links"', () => {
  it('uses the singular for exactly one and the plural otherwise, with thousands separators', () => {
    expect(countLabel(1, 'node')).toBe('1 node');
    expect(countLabel(0, 'link')).toBe('0 links');
    expect(countLabel(2, 'link')).toBe('2 links');
    expect(countLabel(15832, 'link')).toBe('15,832 links');
  });
});

describe('kindColors (#3704): one source for the draw and the legend', () => {
  it('gives every kind its own colour, also beyond the eight of the palette, in a stable order', () => {
    const kinds = Array.from({ length: 20 }, (_, i) => `kind-${String(i).padStart(2, '0')}`);
    const colors = kindColors([...kinds].reverse());
    expect(new Set(kinds.map((k) => colors.get(k))).size).toBe(20);
    expect(colors.get('kind-00')).toBe(kindColors(kinds).get('kind-00'));
    for (const c of colors.values()) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('is by sorted kind name, so the order the kinds arrive in does not move a colour (the component feeds it every returned kind, so the toggle does not either)', () => {
    expect(kindColors(['info', 'task']).get('info')).toBe(kindColors(['task', 'info']).get('info'));
  });
});
