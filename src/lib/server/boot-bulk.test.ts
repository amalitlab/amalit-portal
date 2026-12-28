/**
 * portal#3711: the bulk compile and approve of boot prompts, against a fake GraphQL world that answers each operation by its name.
 * The acceptance cases of the issue are the tests: a prompt the person may read but does not manage is not offered and is refused if
 * forged; a prompt changed after the review is refused while the others are approved; a compile refused in the middle stops nobody;
 * a row whose pointer names another node is left out; the same text is "no change" and stays approved; the list is paged and never
 * costs a query per agent.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { TooManyRowsError, approveRows, compileRows, listBulkRows, reviewRows, type BulkScope } from './boot-bulk';

type Approval = { revision: number } | null;
interface FakeNode { id: string; memoryId: string; urn: string; loc: string; revision: number; content: string; state: string; approval: Approval; approvedContent: string | null }
interface World {
  agents: Array<{ id: string; name: string; org: string | null; pointer: string | null; manage: boolean }>;
  apps: Array<{ id: string; name: string; manages: boolean; installs: Array<{ agent: string; pointer: string | null }> }>;
  workers: Record<string, Array<{ id: string; name: string; agent: string; pointer: string | null }>>;
  nodes: Map<string, FakeNode>;
  /** Per compile target ("agent:a1", "app:p1:a1", "worker:w1"): what the compile answers. */
  compile: Map<string, { refuse?: string; sameText?: boolean; throws?: boolean; answer?: (r: any) => any }>;
  approveRefusals: Map<string, string>;
  calls: Array<{ op: string; vars: Record<string, unknown>; doc: string }>;
  /** Runs after the list was read and before an approval is answered: a change that lands in between. */
  onApprove?: (vars: Record<string, unknown>) => void;
  /** Makes the review read of a node fail. */
  reviewFails?: boolean;
  installMemoryFails?: boolean;
  noInstallMemory?: Set<string>;
}

const SCOPE: BulkScope = { userId: 'u1', orgIds: ['org1'] };
const node = (id: string, loc: string, revision: number, state: string, approvedRev: number | null, content = `text of ${id} r${revision}`, memoryId = `m:${id}`): FakeNode => ({
  id, memoryId, urn: `hrn:node:example.com:boot:${id}`, loc, revision, content, state, approval: approvedRev === null ? null : { revision: approvedRev },
  approvedContent: approvedRev === null ? null : `text of ${id} r${approvedRev}`,
});

let world: World;
function fresh(): World {
  return {
    agents: [], apps: [], workers: {}, nodes: new Map(), compile: new Map(), approveRefusals: new Map(), calls: [],
  };
}
const opOf = (doc: string) => /(?:query|mutation)\s+(\w+)/.exec(doc)?.[1] ?? '';
const gqlError = (code: string, extensions: Record<string, unknown> = {}) =>
  Object.assign(new Error(code), { response: { errors: [{ message: `server prose for ${code}`, extensions: { code, ...extensions } }] } });

const client = {
  async request(doc: string, vars: Record<string, unknown> = {}): Promise<any> {
    const op = opOf(doc);
    world.calls.push({ op, vars, doc });
    switch (op) {
      case 'BulkAgents': {
        const all = world.agents.filter((a) => (vars.orgRef ? a.org === vars.orgRef : a.org === null && (vars.filter as { ownedByMe?: boolean })?.ownedByMe));
        const page = all.slice(vars.offset as number, (vars.offset as number) + (vars.limit as number));
        return { agents: { total: all.length, items: page.map((a) => ({ id: a.id, urn: `hrn:agent:example.com:${a.id}`, name: a.name, bootPromptRef: a.pointer, bootPromptServe: null })) } };
      }
      case 'BulkApps': {
        const all = vars.orgRef ? world.apps : [];
        const page = all.slice(vars.offset as number, (vars.offset as number) + (vars.limit as number));
        return { apps: { total: all.length, items: page.map((p) => ({
          id: p.id, urn: `hrn:app:example.com:${p.id}`, name: p.name, viewerManages: p.manages,
          appAgents: p.installs.map((i) => ({ agent: { id: i.agent, urn: `hrn:agent:example.com:${i.agent}`, name: `Agent ${i.agent}`, bootPromptRef: world.agents.find((a) => a.id === i.agent)?.pointer ?? null }, bootPromptRef: i.pointer, bootPromptServe: null })),
        })) } };
      }
      case 'BulkWorkers': {
        const all = world.workers[vars.appRef as string] ?? [];
        return { workers: { total: all.length, items: all.map((w) => ({ id: w.id, urn: `hrn:worker:example.com:${w.id}`, name: w.name, agent: { id: w.agent, bootPromptRef: world.agents.find((a) => a.id === w.agent)?.pointer ?? null }, bootPromptRef: w.pointer, bootPromptServe: null })) } };
      }
      case 'BulkInstallMemory': {
        if (world.installMemoryFails) throw new Error('install memory read failed');
        const out: Record<string, unknown> = {};
        Object.keys(vars).filter((k) => /^a\d+$/.test(k)).forEach((k) => {
          const i = k.slice(1);
          out[`m${i}`] = world.noInstallMemory?.has(`${vars[`a${i}`]}:${vars[`g${i}`]}`) ? null : { id: `im:${vars[`a${i}`]}:${vars[`g${i}`]}` };
        });
        return out;
      }
      case 'BulkAccess': {
        const out: Record<string, unknown> = {};
        Object.keys(vars).filter((k) => /^r\d+$/.test(k)).forEach((k) => {
          const a = world.agents.find((x) => x.id === vars[k]);
          out[`a${k.slice(1)}`] = { canManage: !!a?.manage };
        });
        return out;
      }
      case 'BulkNodes': {
        const refs = vars.refs as string[];
        const nodes = refs.map((r) => world.nodes.get(r)).filter(Boolean) as FakeNode[];
        return { nodeBatch: { omitted: [], unavailable: refs.filter((r) => !world.nodes.has(r)), nodes: nodes.map((n) => ({
          id: n.id, memoryId: n.memoryId, urn: n.urn, loc: n.loc, revision: n.revision, approvalStatus: { state: n.state, approval: n.approval },
        })) } };
      }
      case 'BulkReview': {
        if (world.reviewFails) throw new Error('read failed');
        const n = world.nodes.get(vars.ref as string)!;
        return { node: { id: n.id, urn: n.urn, revision: n.revision, content: n.content, approvalStatus: { state: n.state, approval: n.approval } },
          nodeRevisions: n.approval && n.approval.revision < n.revision ? [{ revNo: n.approval.revision, content: n.approvedContent }] : [] };
      }
      case 'BulkCompileAgent':
      case 'BulkCompileApp':
      case 'BulkCompileWorker': {
        const target = op === 'BulkCompileAgent' ? `agent:${vars.agentRef}` : op === 'BulkCompileApp' ? `app:${vars.appRef}:${vars.agentRef}` : `worker:${vars.workerRef}`;
        const plan = world.compile.get(target) ?? {};
        if (plan.throws) throw new TypeError('socket hang up');
        if (plan.refuse) throw gqlError(plan.refuse, plan.refuse.startsWith('BOOT_PROMPT_INCLUDE_') ? { position: 9 } : {});
        const id = (op === 'BulkCompileAgent' ? world.agents.find((a) => a.id === vars.agentRef)!.pointer
          : op === 'BulkCompileApp' ? world.apps.find((p) => p.id === vars.appRef)!.installs.find((i) => i.agent === vars.agentRef)!.pointer
          : world.workers[Object.keys(world.workers).find((k) => world.workers[k]!.some((w) => w.id === vars.workerRef))!]!.find((w) => w.id === vars.workerRef)!.pointer)!;
        const n = world.nodes.get(id)!;
        n.revision += 1;
        if (plan.sameText) { n.approval = { revision: n.revision }; n.state = 'APPROVED'; } else if (n.state === 'APPROVED') n.state = 'SUPERSEDED';
        n.content = `text of ${n.id} r${n.revision}`;
        const reply = { revNo: n.revision, pointerSet: false, node: { id: n.id, urn: n.urn, revision: n.revision, approvalStatus: { state: n.state } } };
        if (plan.answer) return { [op === 'BulkCompileAgent' ? 'compileAgentBootPrompt' : op === 'BulkCompileApp' ? 'compileAppAgentBootPrompt' : 'compileWorkerBootPrompt']: plan.answer(reply) };
        return { [op === 'BulkCompileAgent' ? 'compileAgentBootPrompt' : op === 'BulkCompileApp' ? 'compileAppAgentBootPrompt' : 'compileWorkerBootPrompt']:
          { revNo: n.revision, pointerSet: false, node: { id: n.id, urn: n.urn, revision: n.revision, approvalStatus: { state: n.state } } } };
      }
      case 'ApproveNode': {
        const refusal = world.approveRefusals.get(vars.nodeRef as string);
        if (refusal) throw gqlError(refusal);
        world.onApprove?.(vars);
        const n = world.nodes.get(vars.nodeRef as string)!;
        if (vars.revision !== n.revision) throw gqlError('REVISION_MISMATCH');
        n.approval = { revision: n.revision }; n.state = 'APPROVED';
        return { approveNode: { nodeId: n.id, approval: { revision: n.revision, approvedAt: 'now' } } };
      }
      default:
        throw new Error(`unexpected operation ${op || doc.slice(0, 40)}`);
    }
  },
};

/** 3 agent prompts the person manages (a1 never approved, a2 approved, a3 approved then changed), one more they only read. */
function seedAgents() {
  world.agents.push(
    { id: 'a1', name: 'Agent one', org: 'org1', pointer: 'n1', manage: true },
    { id: 'a2', name: 'Agent two', org: 'org1', pointer: 'n2', manage: true },
    { id: 'a3', name: 'Agent three', org: 'org1', pointer: 'n3', manage: true },
    { id: 'a9', name: 'Agent nine', org: 'org1', pointer: 'n9', manage: false },
    { id: 'a0', name: 'Agent zero', org: 'org1', pointer: null, manage: true },
  );
  for (const [id, state, appr] of [['n1', 'NOT_APPROVED', null], ['n2', 'APPROVED', 4], ['n3', 'SUPERSEDED', 2], ['n9', 'NOT_APPROVED', null]] as const) {
    world.nodes.set(id, node(id, 'boot:compiled', id === 'n3' ? 5 : 4, state, appr));
  }
}
const names = (calls: World['calls']) => calls.map((c) => c.op);

beforeEach(() => { world = fresh(); });

describe('listBulkRows', () => {
  it('offers only the prompts the person manages, never one they can merely read, and no agent without a prompt', async () => {
    seedAgents();
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.map((r) => r.key).sort()).toEqual(['agent:a1', 'agent:a2', 'agent:a3']);
    expect(rows.find((r) => r.key === 'agent:a3')!.compiled).toMatchObject({ id: 'n3', revision: 5, approval: 'changed', approvedRevision: 2 });
    expect(rows.find((r) => r.key === 'agent:a1')!.compiled).toMatchObject({ approval: 'never', approvedRevision: null });
    expect(rows.find((r) => r.key === 'agent:a2')!.compiled).toMatchObject({ approval: 'approved', approvedRevision: 4 });
  });

  it('is paged and never one query per agent: 130 agents cost a handful of reads, with the access check batched', async () => {
    for (let i = 0; i < 130; i++) {
      world.agents.push({ id: `g${i}`, name: `G${i}`, org: 'org1', pointer: `gn${i}`, manage: true });
      world.nodes.set(`gn${i}`, node(`gn${i}`, 'boot:compiled', 2, 'APPROVED', 2));
    }
    const { rows, complete } = await listBulkRows(client, SCOPE);
    expect(rows).toHaveLength(130);
    expect(complete).toBe(true);
    const c = names(world.calls);
    expect(c.filter((o) => o === 'BulkAgents').length).toBeLessThanOrEqual(4); // org pages + the personal ones
    expect(c.filter((o) => o === 'BulkAccess').length).toBeLessThanOrEqual(5);
    expect(c.filter((o) => o === 'BulkNodes').length).toBeLessThanOrEqual(5);
    expect(world.calls.length).toBeLessThan(25);
  });

  it('a row whose pointer names another node is listed but left out of the bulk action', async () => {
    seedAgents();
    world.nodes.set('n1', node('n1', 'notes:something-else', 4, 'NOT_APPROVED', null));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'agent:a1')).toMatchObject({ leftOut: 'pointer-elsewhere' });
    expect(rows.find((r) => r.key === 'agent:a2')).toMatchObject({ leftOut: null });
  });

  it('App installs and customised workers are rows of their own, only for an App the person manages', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'pn1' }] });
    world.apps.push({ id: 'p2', name: 'App two', manages: false, installs: [{ agent: 'a1', pointer: 'pn2' }] });
    world.workers.p1 = [{ id: 'w1', name: 'Worker one', agent: 'a1', pointer: 'wn1' }, { id: 'w2', name: 'No custom prompt', agent: 'a1', pointer: null }];
    world.nodes.set('pn1', node('pn1', 'boot:compiled', 3, 'NOT_APPROVED', null, undefined, 'im:p1:a1'));
    world.nodes.set('pn2', node('pn2', 'boot:compiled', 3, 'NOT_APPROVED', null, undefined, 'im:p2:a1'));
    world.nodes.set('wn1', node('wn1', 'boot:workers:w1:compiled', 2, 'NOT_APPROVED', null, undefined, 'im:p1:a1'));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.map((r) => r.key).sort()).toEqual(['app:p1:a1', 'worker:p1:w1']);
  });
});

describe('compileRows', () => {
  it('compiles an Agent and a worker with setPointer false, and says built, with the revision, and that nothing is approved', async () => {
    seedAgents();
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [] });
    world.workers.p1 = [{ id: 'w1', name: 'Worker one', agent: 'a1', pointer: 'wn1' }];
    world.nodes.set('wn1', node('wn1', 'boot:workers:w1:compiled', 2, 'NOT_APPROVED', null, undefined, 'im:p1:a1'));
    const out = await compileRows(client, SCOPE, ['agent:a1', 'worker:p1:w1']);
    expect(out.map((o) => o.state)).toEqual(['built', 'built']);
    const compiles = world.calls.filter((c) => c.op.startsWith('BulkCompile'));
    expect(compiles.find((c) => c.op === 'BulkCompileAgent')!.vars).toMatchObject({ agentRef: 'a1', setPointer: false });
    expect(compiles.find((c) => c.op === 'BulkCompileWorker')!.vars).toMatchObject({ workerRef: 'w1', setPointer: false });
    expect(world.calls.some((c) => c.op === 'ApproveNode')).toBe(false);
  });

  it('a compile with the same text is "no change" and the prompt stays approved', async () => {
    seedAgents();
    world.compile.set('agent:a2', { sameText: true });
    const [o] = await compileRows(client, SCOPE, ['agent:a2']);
    expect(o).toMatchObject({ state: 'no-change', revision: 5 });
    expect(world.nodes.get('n2')!.state).toBe('APPROVED');
  });

  it('a compile refused in the middle changes nothing for that prompt and the others finish', async () => {
    seedAgents();
    world.compile.set('agent:a2', { refuse: 'BOOT_PROMPT_INCLUDE_LITERAL_TEMPLATE' });
    const before = world.nodes.get('n2')!.revision;
    const out = await compileRows(client, SCOPE, ['agent:a1', 'agent:a2', 'agent:a3']);
    expect(out.map((o) => o.state)).toEqual(['built', 'refused', 'built']);
    expect(out[1]).toMatchObject({ status: 422 });
    expect((out[1] as { text: string }).text).toContain('literal node whose text holds template syntax');
    expect((out[1] as { text: string }).text).not.toContain('server prose');
    expect(world.nodes.get('n2')!.revision).toBe(before);
  });

  it('after a lost answer the outcome is unconfirmed, never "refused", and nothing is retried', async () => {
    seedAgents();
    world.compile.set('agent:a1', { throws: true });
    const [o] = await compileRows(client, SCOPE, ['agent:a1']);
    expect(o).toMatchObject({ state: 'unconfirmed' });
    expect(world.calls.filter((c) => c.op === 'BulkCompileAgent')).toHaveLength(1);
  });

  it('a row whose pointer names another node is not compiled, and its pointer is untouched', async () => {
    seedAgents();
    world.nodes.set('n1', node('n1', 'notes:something-else', 4, 'NOT_APPROVED', null));
    const [o] = await compileRows(client, SCOPE, ['agent:a1']);
    expect(o).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op.startsWith('BulkCompile'))).toBe(false);
  });

  it('a forged key for a prompt the person does not manage is skipped and nothing is sent for it', async () => {
    seedAgents();
    const out = await compileRows(client, SCOPE, ['agent:a9', 'agent:nope']);
    expect(out.map((o) => o.state)).toEqual(['skipped', 'skipped']);
    expect(world.calls.some((c) => c.op.startsWith('BulkCompile'))).toBe(false);
  });

  it('runs at most three compiles at once', async () => {
    for (let i = 0; i < 8; i++) {
      world.agents.push({ id: `g${i}`, name: `G${i}`, org: 'org1', pointer: `gn${i}`, manage: true });
      world.nodes.set(`gn${i}`, node(`gn${i}`, 'boot:compiled', 2, 'APPROVED', 2));
    }
    let inFlight = 0; let peak = 0;
    const slow = { request: async (d: string, v?: Record<string, unknown>) => {
      if (!opOf(d).startsWith('BulkCompile')) return client.request(d, v);
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      try { return await client.request(d, v); } finally { inFlight--; }
    } };
    await compileRows(slow, SCOPE, Array.from({ length: 8 }, (_, i) => `agent:g${i}`));
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });
});

describe('reviewRows', () => {
  it('shows the approved text beside the current one, and "never approved" has nothing to compare', async () => {
    seedAgents();
    const r = await reviewRows(client, SCOPE, ['agent:a1', 'agent:a3']);
    const a1 = r.entries.find((e) => e.key === 'agent:a1')!;
    const a3 = r.entries.find((e) => e.key === 'agent:a3')!;
    expect(a1).toMatchObject({ nodeId: 'n1', revision: 4, approvedRevision: null, before: null, after: 'text of n1 r4' });
    expect(a3).toMatchObject({ nodeId: 'n3', revision: 5, approvedRevision: 2, before: 'text of n3 r2', after: 'text of n3 r5' });
  });

  it('a prompt that is already approved at the current revision has nothing to approve', async () => {
    seedAgents();
    const r = await reviewRows(client, SCOPE, ['agent:a2']);
    expect(r.entries).toEqual([]);
    expect(r.skipped[0]).toMatchObject({ key: 'agent:a2', state: 'skipped' });
  });

  it('a forged key is skipped, not reviewed', async () => {
    seedAgents();
    const r = await reviewRows(client, SCOPE, ['agent:a9']);
    expect(r.entries).toEqual([]);
    expect(r.skipped[0]).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'BulkReview')).toBe(false);
  });
});

describe('approveRows', () => {
  it('approves each row once, with the revision shown, and never approves a whole memory', async () => {
    seedAgents();
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }, { key: 'agent:a3', nodeId: 'n3', revision: 5 }]);
    expect(out.map((o) => o.state)).toEqual(['approved', 'approved']);
    const approves = world.calls.filter((c) => c.op === 'ApproveNode');
    expect(approves.map((c) => c.vars)).toEqual([{ nodeRef: 'n1', revision: 4 }, { nodeRef: 'n3', revision: 5 }]);
    expect(world.calls.some((c) => c.op === 'ApproveMemoryNodes')).toBe(false);
    expect(world.calls.some((c) => /approveMemoryNodes/i.test(c.doc))).toBe(false);
    expect(world.calls.filter((c) => /approve/i.test(c.doc)).every((c) => /approveNode\(/.test(c.doc))).toBe(true);
  });

  it('a prompt changed after the review is refused as changed without being sent; the others are approved', async () => {
    seedAgents();
    world.nodes.get('n3')!.revision = 6; // someone compiled again after the person read revision 5
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }, { key: 'agent:a3', nodeId: 'n3', revision: 5 }]);
    expect(out.map((o) => o.state)).toEqual(['approved', 'changed']);
    expect(world.calls.filter((c) => c.op === 'ApproveNode' && c.vars.nodeRef === 'n3')).toHaveLength(0);
    expect(world.nodes.get('n3')!.state).not.toBe('APPROVED');
  });

  it('a change that lands between the list and the approval is the server\'s to refuse, and shows as changed, once', async () => {
    seedAgents();
    world.onApprove = () => { world.nodes.get('n1')!.revision = 5; };
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }]);
    expect(out[0]).toMatchObject({ state: 'changed' });
    expect(world.calls.filter((c) => c.op === 'ApproveNode')).toHaveLength(1);
  });

  it('a request that names a node other than the row\'s own prompt is refused before anything is sent', async () => {
    seedAgents();
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n9', revision: 4 }]);
    expect(out[0]).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'ApproveNode')).toBe(false);
  });

  it('a forged key for a prompt the person only reads is skipped and nothing is sent; the server\'s own refusal is shown as refused', async () => {
    seedAgents();
    const forged = await approveRows(client, SCOPE, [{ key: 'agent:a9', nodeId: 'n9', revision: 4 }]);
    expect(forged[0]).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'ApproveNode')).toBe(false);
    world.approveRefusals.set('n1', 'BOOT_PROMPT_APPROVAL_FORBIDDEN');
    const refused = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }]);
    expect(refused[0]).toMatchObject({ state: 'refused', status: 403 });
    expect((refused[0] as { text: string }).text).not.toContain('server prose');
  });

  it('a lost answer is unconfirmed, and no grant is asked for or used', async () => {
    seedAgents();
    const lost = { request: async (d: string, v?: Record<string, unknown>) => { if (opOf(d) === 'ApproveNode') throw new TypeError('socket hang up'); return client.request(d, v); } };
    const out = await approveRows(lost, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }]);
    expect(out[0]).toMatchObject({ state: 'unconfirmed' });
    expect(world.calls.some((c) => /grant/i.test(c.op))).toBe(false);
  });

  it('refuses a request for more rows than the page ever lists, whole', async () => {
    seedAgents();
    const picks = Array.from({ length: 101 }, (_, i) => ({ key: `agent:x${i}`, nodeId: `x${i}`, revision: 1 }));
    await expect(approveRows(client, SCOPE, picks)).rejects.toThrow(/too many/i);
    expect(world.calls).toEqual([]);
  });
});

describe('review findings on 2d76c270', () => {
  it('an App install whose pointer names the Agent\'s own compiled node is left out, though its loc looks right', async () => {
    seedAgents();
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'n1' }] });
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'app:p1:a1')).toMatchObject({ leftOut: 'pointer-shared' });
    expect(rows.find((r) => r.key === 'agent:a1')).toMatchObject({ leftOut: null });
    const [o] = await compileRows(client, SCOPE, ['app:p1:a1']);
    expect(o).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'BulkCompileApp')).toBe(false);
  });

  it('two installs naming one node are both left out', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'x' }, { agent: 'a2', pointer: 'x' }] });
    world.nodes.set('x', node('x', 'boot:compiled', 2, 'NOT_APPROVED', null));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.map((r) => r.leftOut)).toEqual(['pointer-shared', 'pointer-shared']);
  });

  it('approving a left-out row is skipped before anything is sent, even with its own node id', async () => {
    seedAgents();
    world.nodes.set('n1', node('n1', 'notes:something-else', 4, 'NOT_APPROVED', null));
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }]);
    expect(out[0]).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'ApproveNode')).toBe(false);
  });

  it('a compile answer for another node, or one that moved an Agent pointer, claims nothing', async () => {
    seedAgents();
    world.compile.set('agent:a1', { answer: (r) => ({ ...r, node: { ...r.node, id: 'other' } }) });
    world.compile.set('agent:a2', { answer: (r) => ({ ...r, pointerSet: true }) });
    const out = await compileRows(client, SCOPE, ['agent:a1', 'agent:a2', 'agent:a3']);
    expect(out.map((o) => o.state)).toEqual(['unconfirmed', 'unconfirmed', 'built']);
  });

  it('an older revision than the listed one is never sent: the person did not see the current text', async () => {
    seedAgents();
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 3 }]);
    expect(out[0]).toMatchObject({ state: 'changed' });
    expect(world.calls.some((c) => c.op === 'ApproveNode')).toBe(false);
  });
});

describe('review findings on #3713 (portal#3714)', () => {
  it('an install of an Agent the person does not manage, pointing at that Agent\'s node, is left out', async () => {
    seedAgents();
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a9', pointer: 'n9' }] });
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'app:p1:a9')).toMatchObject({ leftOut: 'pointer-shared' });
    const [o] = await compileRows(client, SCOPE, ['app:p1:a9']);
    expect(o).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'BulkCompileApp')).toBe(false);
  });

  it('an install of an Agent in no organisation the person lists, pointing at that Agent\'s node, is left out, known only from the install\'s own Agent', async () => {
    world.agents.push({ id: 'z1', name: 'Far agent', org: 'org-elsewhere', pointer: 'nz', manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'z1', pointer: 'nz' }] });
    world.nodes.set('nz', node('nz', 'boot:compiled', 3, 'NOT_APPROVED', null));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'app:p1:z1')).toMatchObject({ leftOut: 'pointer-shared' });
    const [o] = await compileRows(client, SCOPE, ['app:p1:z1']);
    expect(o).toMatchObject({ state: 'skipped' });
  });

  it('two Agents on one node are both left out, and say it is shared, not elsewhere', async () => {
    seedAgents();
    world.agents.find((a) => a.id === 'a2')!.pointer = 'n1';
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'agent:a1')).toMatchObject({ leftOut: 'pointer-shared' });
    expect(rows.find((r) => r.key === 'agent:a2')).toMatchObject({ leftOut: 'pointer-shared' });
    expect(rows.find((r) => r.key === 'agent:a3')).toMatchObject({ leftOut: null });
  });

  it('duplicate picks are approved once', async () => {
    seedAgents();
    const pick = { key: 'agent:a1', nodeId: 'n1', revision: 4 };
    const out = await approveRows(client, SCOPE, [pick, pick]);
    expect(out).toHaveLength(1);
    expect(world.calls.filter((c) => c.op === 'ApproveNode')).toHaveLength(1);
  });

  it('more than 100 rows is a typed refusal for compile, review and approve alike, before anything is read', async () => {
    seedAgents();
    const keys = Array.from({ length: 101 }, (_, i) => `agent:x${i}`);
    await expect(compileRows(client, SCOPE, keys)).rejects.toBeInstanceOf(TooManyRowsError);
    await expect(reviewRows(client, SCOPE, keys)).rejects.toBeInstanceOf(TooManyRowsError);
    await expect(approveRows(client, SCOPE, keys.map((key) => ({ key, nodeId: 'x', revision: 1 })))).rejects.toBeInstanceOf(TooManyRowsError);
    expect(world.calls).toEqual([]);
  });

  it('a failed list read is an incomplete list, not a refusal of the count', async () => {
    seedAgents();
    const down = { request: async () => { throw new Error('down'); } };
    const r = await listBulkRows(down, SCOPE);
    expect(r).toMatchObject({ rows: [], complete: false });
  });

  it('the worker half: a worker whose pointer names its own Agent\'s node is left out, with no install of that Agent in the App', async () => {
    world.agents.push({ id: 'z1', name: 'Far agent', org: 'org-elsewhere', pointer: 'nz', manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [] });
    world.workers.p1 = [{ id: 'w1', name: 'Worker one', agent: 'z1', pointer: 'nz' }];
    world.nodes.set('nz', node('nz', 'boot:workers:w1:compiled', 3, 'NOT_APPROVED', null, undefined, 'im:p1:z1'));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'worker:p1:w1')).toMatchObject({ leftOut: 'pointer-shared' });
  });

  it('an install whose pointer names a third Agent\'s node, one nothing else here knows, is left out because it is not in the install\'s own memory', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'third' }] });
    world.nodes.set('third', node('third', 'boot:compiled', 3, 'NOT_APPROVED', null, undefined, 'system-memory-of-some-other-agent'));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'app:p1:a1')).toMatchObject({ leftOut: 'pointer-elsewhere' });
    const [o] = await compileRows(client, SCOPE, ['app:p1:a1']);
    expect(o).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'BulkCompileApp')).toBe(false);
  });

  it('an install whose memory cannot be read is left out, and the list says it may be short', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'pn1' }] });
    world.nodes.set('pn1', node('pn1', 'boot:compiled', 3, 'NOT_APPROVED', null, undefined, 'im:p1:a1'));
    world.installMemoryFails = true;
    const down = await listBulkRows(client, SCOPE);
    expect(down.rows.find((r) => r.key === 'app:p1:a1')).toMatchObject({ leftOut: 'pointer-elsewhere' });
    expect(down.complete).toBe(false);
    world.installMemoryFails = false;
    world.noInstallMemory = new Set(['p1:a1']);
    expect((await listBulkRows(client, SCOPE)).rows.find((r) => r.key === 'app:p1:a1')).toMatchObject({ leftOut: 'pointer-elsewhere' });
  });

  it('a worker\'s prompt must live in its install\'s memory too: one that does not is left out', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [] });
    world.workers.p1 = [{ id: 'w1', name: 'Right', agent: 'a1', pointer: 'wn1' }, { id: 'w2', name: 'Wrong', agent: 'a1', pointer: 'wn2' }];
    world.nodes.set('wn1', node('wn1', 'boot:workers:w1:compiled', 2, 'NOT_APPROVED', null, undefined, 'im:p1:a1'));
    world.nodes.set('wn2', node('wn2', 'boot:workers:w2:compiled', 2, 'NOT_APPROVED', null, undefined, 'somewhere-else'));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'worker:p1:w1')).toMatchObject({ leftOut: null });
    expect(rows.find((r) => r.key === 'worker:p1:w2')).toMatchObject({ leftOut: 'pointer-elsewhere' });
  });

  it('in one batch of installs the memory answer is matched to the right install', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false }, { id: 'a2', name: 'A2', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'x1' }, { agent: 'a2', pointer: 'x2' }] });
    // each node sits in the OTHER install's memory: a mixed-up mapping would accept them
    world.nodes.set('x1', node('x1', 'boot:compiled', 2, 'NOT_APPROVED', null, undefined, 'im:p1:a2'));
    world.nodes.set('x2', node('x2', 'boot:compiled', 2, 'NOT_APPROVED', null, undefined, 'im:p1:a1'));
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.map((r) => r.leftOut)).toEqual(['pointer-elsewhere', 'pointer-elsewhere']);
    world.nodes.get('x1')!.memoryId = 'im:p1:a1';
    world.nodes.get('x2')!.memoryId = 'im:p1:a2';
    expect((await listBulkRows(client, SCOPE)).rows.map((r) => r.leftOut)).toEqual([null, null]);
  });

  it('installs are asked for in batches of 30, not one request each and not one request for all', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    const installs = Array.from({ length: 65 }, (_, i) => ({ agent: `g${i}`, pointer: `x${i}` }));
    installs.forEach((i) => world.nodes.set(i.pointer, node(i.pointer, 'boot:compiled', 2, 'NOT_APPROVED', null, undefined, `im:p1:${i.agent}`)));
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs });
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.filter((r) => r.leftOut === null)).toHaveLength(65);
    expect(world.calls.filter((c) => c.op === 'BulkInstallMemory')).toHaveLength(3);
  });

  it('the Agent\'s pointer being unreadable does not open the rule: the memory check still holds', async () => {
    world.agents.push({ id: 'a1', name: 'A1', org: 'org1', pointer: null, manage: false });
    world.apps.push({ id: 'p1', name: 'App one', manages: true, installs: [{ agent: 'a1', pointer: 'n9' }] });
    world.nodes.set('n9', node('n9', 'boot:compiled', 3, 'NOT_APPROVED', null)); // the Agent's own node (its pointer reads as null here)
    const { rows } = await listBulkRows(client, SCOPE);
    expect(rows.find((r) => r.key === 'app:p1:a1')).toMatchObject({ leftOut: 'pointer-elsewhere' });
  });

  it('a review read that fails says it was not read, never "unconfirmed"', async () => {
    seedAgents();
    world.reviewFails = true;
    const r = await reviewRows(client, SCOPE, ['agent:a1']);
    expect(r.entries).toEqual([]);
    expect(r.skipped[0]).toMatchObject({ key: 'agent:a1', state: 'unread' });
  });

  it('a node swapped under a row between the review and the approval is skipped, not approved', async () => {
    seedAgents();
    world.agents.find((a) => a.id === 'a1')!.pointer = 'n9';
    const out = await approveRows(client, SCOPE, [{ key: 'agent:a1', nodeId: 'n1', revision: 4 }]);
    expect(out[0]).toMatchObject({ state: 'skipped' });
    expect(world.calls.some((c) => c.op === 'ApproveNode')).toBe(false);
  });
});
