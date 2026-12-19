/**
 * portal#3363: hadron-server#6861 makes an unqualified `findNodes` return knowledge types only. The Knowledge tree
 * therefore asks for every type (`allNodeTypes`) and leaves out the instruction class and chat messages itself, so a
 * `task`, `parent`, `record` or free-form node keeps its row and a branch holding only such nodes keeps its place.
 * The fake models the server AFTER #6861: a read that does not ask for every type, and names none, gets `info` only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readChildrenPage, readSegmentsPage } from './node-children';

const MEM = 'mem-all';
type Fx = { id: string; loc: string; nodeType: string };

const NODES: Fx[] = [
  { id: 'n-info', loc: 'notes', nodeType: 'info' },
  { id: 'n-task', loc: 'jobs', nodeType: 'task' },
  { id: 'n-parent', loc: 'area', nodeType: 'parent' },
  { id: 'n-record', loc: 'rec', nodeType: 'record' },
  { id: 'n-free', loc: 'misc', nodeType: 'weekly-digest' },
  { id: 'n-sys', loc: 'boot', nodeType: 'system' },
  { id: 'n-chatmsg', loc: 'talk', nodeType: 'chat-message' },
  // a branch with no node of its own whose only descendants are not `info`
  { id: 'n-deep-task', loc: 'ops:run', nodeType: 'task' },
  // a branch with nothing but instruction nodes below it
  { id: 'n-only-sys', loc: 'sysonly:a', nodeType: 'system' },
  { id: 'n-only-sys-2', loc: 'sysonly:b', nodeType: 'system' },
];

/** What the server returns for a filter: the types named, else every type when asked, else knowledge's default (info). */
const visible = (n: Fx, vars: Record<string, unknown>) => {
  const named = (vars.nodeTypes as string[] | null | undefined) ?? null;
  if (named) return named.includes(n.nodeType);
  if (vars.allNodeTypes === true) return true;
  return n.nodeType === 'info';
};

function server() {
  const request = vi.fn(async (_doc: string, vars: Record<string, unknown> = {}): Promise<unknown> => {
    if ('after' in vars && 'parentLoc' in vars) {
      const parent = vars.parentLoc as string;
      const prefix = parent === '' ? '' : `${parent}:`;
      const seen = new Map<string, boolean>();
      // the segment read lists every type but comment, so a system or chat-message node has a segment with hasNode
      for (const n of NODES.filter((x) => x.loc.startsWith(prefix))) {
        const rest = n.loc.slice(prefix.length);
        const seg = rest.split(':')[0];
        const own = !rest.includes(':');
        seen.set(seg, (seen.get(seg) ?? false) || own);
      }
      return { memoryLocSegments: { hasMore: false, endCursor: null, items: [...seen].map(([segment, hasNode]) => ({ segment, hasNode, memoryId: MEM })) } };
    }
    if (typeof vars.locPrefix === 'string') {
      const limit = (vars.limit as number | undefined) ?? 1;
      const offset = (vars.offset as number | undefined) ?? 0;
      const rows = NODES.filter((n) => n.loc.startsWith(vars.locPrefix as string) && visible(n, vars)).slice(offset, offset + limit);
      return { findNodes: { hits: rows.map((n) => ({ node: { id: n.id, nodeType: n.nodeType } })) } };
    }
    if (Array.isArray(vars.locs)) {
      const wanted = new Set(vars.locs as string[]);
      return {
        findNodes: {
          hits: NODES.filter((n) => wanted.has(n.loc) && visible(n, vars)).map((n) => ({
            node: { id: n.id, loc: n.loc, name: n.loc, description: null, nodeType: n.nodeType, tags: [], seq: null, isRunnable: null, memoryId: MEM, commentSummary: null },
          })),
        },
      };
    }
    if (typeof vars.childrenOf === 'string') {
      const prefix = vars.childrenOf === '' ? '' : `${vars.childrenOf}:`;
      const rows = NODES.filter((n) => n.loc.startsWith(prefix) && !n.loc.slice(prefix.length).includes(':') && visible(n, vars)).slice(vars.offset as number, (vars.offset as number) + (vars.limit as number));
      return {
        findNodes: { hits: rows.map((n) => ({ node: { id: n.id, loc: n.loc, name: n.loc, description: null, nodeType: n.nodeType, tags: [], seq: null, isRunnable: null, memoryId: MEM, commentSummary: null } })) },
      };
    }
    throw new Error('unexpected read');
  });
  return { request } as unknown as Parameters<typeof readSegmentsPage>[0] & { request: typeof request };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const locsOf = (rows: Array<{ loc: string }>) => rows.map((r) => r.loc).sort();

describe('portal#3363: the Knowledge tree reaches every node type', () => {
  it('shows the node for task, parent, record and free-form segments, not only info', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    for (const [loc, nodeType] of [['notes', 'info'], ['jobs', 'task'], ['area', 'parent'], ['rec', 'record'], ['misc', 'weekly-digest']] as const) {
      expect(page.rows.find((r) => r.loc === loc), loc).toMatchObject({ hasNode: true, nodeType });
    }
  });

  it('keeps a branch whose only descendants are not info', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    expect(page.rows.find((r) => r.loc === 'ops')).toMatchObject({ hasNode: false });
  });

  it('still hides the instruction class, and a branch holding only instruction nodes', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    expect(locsOf(page.rows)).not.toContain('boot');
    expect(locsOf(page.rows)).not.toContain('sysonly');
    // a chat message is not the instruction class: it is a node like any other
    expect(page.rows.find((r) => r.loc === 'talk')).toMatchObject({ hasNode: true, nodeType: 'chat-message' });
  });

  it('asks every locs read and every below-probe for every type, and names none', async () => {
    const s = server();
    await readSegmentsPage(s, MEM, '', null, 'knowledge');
    const reads = s.request.mock.calls.map(([, v]) => v as Record<string, unknown>).filter((v) => Array.isArray(v.locs) || typeof v.locPrefix === 'string');
    expect(reads.length).toBeGreaterThan(0);
    for (const v of reads) {
      expect(v.allNodeTypes).toBe(true);
      expect(v.nodeTypes ?? null).toBeNull();
    }
  });

  it('the Instructions view is unchanged: it names system and never asks for every type', async () => {
    const s = server();
    const page = await readSegmentsPage(s, MEM, '', null, 'instructions');
    expect(locsOf(page.rows)).toEqual(['boot', 'sysonly']);
    for (const [, v] of s.request.mock.calls) expect((v as Record<string, unknown>).allNodeTypes ?? null).toBeNull();
  });

  it('the children read lists task, parent and free-form children and leaves out the instruction class', async () => {
    const got = await readChildrenPage(server(), MEM, '', 0, 'knowledge');
    expect(locsOf(got.children)).toEqual(['area', 'jobs', 'misc', 'notes', 'rec', 'talk']);
  });

  it('the children read pages by the raw rows, so a left-out row never looks like the end', async () => {
    const many: Fx[] = Array.from({ length: 22 }, (_, i) => ({ id: `m${i}`, loc: `m${String(i).padStart(2, '0')}`, nodeType: i % 2 ? 'system' : 'task' }));
    const saved = NODES.splice(0, NODES.length, ...many);
    try {
      const got = await readChildrenPage(server(), MEM, '', 0, 'knowledge');
      expect(got.hasMore).toBe(true);
      expect(got.children.every((c) => c.nodeType === 'task')).toBe(true);
    } finally {
      NODES.splice(0, NODES.length, ...saved);
    }
  });

  it('the next page starts after the raw rows consumed, so a left-out row is not read twice', async () => {
    const many: Fx[] = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, loc: `p${String(i).padStart(2, '0')}`, nodeType: i === 3 ? 'system' : 'task' }));
    const saved = NODES.splice(0, NODES.length, ...many);
    try {
      const first = await readChildrenPage(server(), MEM, '', 0, 'knowledge');
      expect(first.children).toHaveLength(19);
      expect(first.nextOffset).toBe(20);
      const second = await readChildrenPage(server(), MEM, '', first.nextOffset, 'knowledge');
      expect(second.children.map((c) => c.loc)).toEqual(['p20', 'p21', 'p22', 'p23', 'p24', 'p25', 'p26', 'p27', 'p28', 'p29']);
      expect(second.hasMore).toBe(false);
    } finally {
      NODES.splice(0, NODES.length, ...saved);
    }
  });

  describe('the Knowledge below-probe reads a few pages for a Knowledge node', () => {
    const run = async (extra: Fx[], bare: string) => {
      const saved = NODES.splice(0, NODES.length, ...extra);
      try {
        const s = server();
        const page = await readSegmentsPage(s, MEM, '', null, 'knowledge');
        const probes = s.request.mock.calls.filter(([, v]) => typeof (v as Record<string, unknown>).locPrefix === 'string').length;
        return { kept: page.rows.some((r) => r.loc === bare), probes };
      } finally {
        NODES.splice(0, NODES.length, ...saved);
      }
    };
    const sys = (n: number, prefix: string): Fx[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, loc: `${prefix}:s${String(i).padStart(3, '0')}`, nodeType: 'system' }));

    it('finds a Knowledge node on the second page and keeps the branch', async () => {
      const r = await run([...sys(25, 'big'), { id: 'big-t', loc: 'big:t', nodeType: 'task' }], 'big');
      expect(r.kept).toBe(true);
      expect(r.probes).toBe(2);
    });

    it('stops at the page cap and keeps the branch rather than guess it empty', async () => {
      const r = await run(sys(150, 'huge'), 'huge');
      expect(r.kept).toBe(true);
      expect(r.probes).toBe(5);
    });

    it('hides a branch whose last page holds no Knowledge node', async () => {
      const r = await run(sys(25, 'quiet'), 'quiet');
      expect(r.kept).toBe(false);
      expect(r.probes).toBe(2);
    });
  });
});
