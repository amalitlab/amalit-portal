/**
 * portal#3711: compile and approve boot prompts in bulk. The reads and writes behind `/app/boot-prompts`; every function takes its
 * GraphQL client, so the tests drive a fake one and the route passes the signed-in person's own.
 *
 * What this never does (hrn:node:hadronmemory.com:specs:cor:agt:040:18, hrn:node:hadronmemory.com:specs:cor:dmo:120:02,
 * hrn:node:hadronmemory.com:specs:cor:dmo:120:03):
 * - approve for an agent, or use or ask for a grant: every write goes out under the person's own credential, and the server judges each
 *   row (`BOOT_PROMPT_APPROVAL_FORBIDDEN`);
 * - call `approveMemoryNodes` (no revision check, and it approves everything else in the memory): approval is one `approveNode(nodeRef,
 *   revision)` per row, with the revision the person was shown, and `REVISION_MISMATCH` shows the row again and is never retried;
 * - trust anything the browser sent beyond which rows and which revision: every action re-reads the list and acts only on a row that is
 *   in it, so a forged key for a prompt the person only reads is skipped before anything is sent.
 *
 * The list is paged by what it lists (agents and apps per organisation, workers per App, nodes in batches), and the "may manage" check
 * for Agents is one request of aliased `effectiveAccess` reads per batch, never one request per Agent.
 */
import { extractGqlErrorCode, extractGqlErrorExtensions } from '$lib/gql-error';
import { compileRefusalStatus, compileRefusalText } from '$lib/boot-compile';
import { approvalRefusalStatus, approveRefusalText } from '$lib/node-approval';
import { t } from '$lib/i18n/t';
import {
  APPROVE_CONCURRENCY, CHANGES_CHUNK, CHANGES_CONCURRENCY, CHANGES_TOO_LARGE, COMPILE_CONCURRENCY, MAX_SELECTED, approvalOf, compiledLoc, mapPool,
  partChangeOf, rowKey, skippedLeftOut, skippedNoPrompt, skippedNotOffered, skippedShared, type BulkKind, type BulkRow, type PartChange, type PartState,
  type PartsView, type RowOutcome,
} from '$lib/boot-bulk';
import { APPROVE_NODE_MUTATION } from './queries';

/** More rows than a request may carry: the one refusal the page words as "too many"; anything else that fails is not that. */
export class TooManyRowsError extends Error {
  constructor() {
    super(`Too many rows: the page lists at most ${MAX_SELECTED}.`);
    this.name = 'TooManyRowsError';
  }
}

const changedText = (): string =>
  t('boot.bulk.changed', 'This prompt changed after you read it, so nothing was approved. It is listed again; review the new revision before approving it.');
const leftOutText = (row: BulkRow): string => (row.leftOut === 'pointer-shared' ? skippedShared() : skippedLeftOut());

export interface BulkClient { request: (document: string, variables?: Record<string, unknown>) => Promise<any> }
export interface BulkScope { userId: string; orgIds: string[] }

const PAGE = 50;
const ACCESS_BATCH = 40;
const NODE_BATCH = 50;

export const BULK_AGENTS = /* GraphQL */ `
  query BulkAgents($orgRef: ID, $filter: AgentFilter, $limit: Int, $offset: Int) {
    agents(orgRef: $orgRef, filter: $filter, limit: $limit, offset: $offset) { total items { id urn name bootPromptRef bootPromptServe { refusal served { compiledNodeId servedRevSeq pointerLevel } } } }
  }
`;
export const BULK_APPS = /* GraphQL */ `
  query BulkApps($orgRef: ID, $filter: AppFilter, $limit: Int, $offset: Int) {
    apps(orgRef: $orgRef, filter: $filter, limit: $limit, offset: $offset) {
      total
      items { id urn name viewerManages appAgents { agent { id urn name bootPromptRef } bootPromptRef bootPromptServe { refusal served { compiledNodeId servedRevSeq pointerLevel } } } }
    }
  }
`;
export const BULK_WORKERS = /* GraphQL */ `
  query BulkWorkers($appRef: ID!, $limit: Int, $offset: Int) {
    workers(appRef: $appRef, limit: $limit, offset: $offset) { total items { id urn name displayName agent { id urn name bootPromptRef } bootPromptRef bootPromptServe { refusal served { compiledNodeId servedRevSeq pointerLevel } } } }
  }
`;
export const BULK_NODES = /* GraphQL */ `
  query BulkNodes($refs: [ID!]) {
    nodeBatch(refs: $refs) { omitted unavailable nodes { id memoryId urn loc revision approvalStatus { state approval { revision } } } }
  }
`;
/** Raw: the compiled text as written, never rendered. */
export const BULK_REVIEW = /* GraphQL */ `
  query BulkReview($ref: ID!, $nodeRef: ID!, $limit: Int) {
    node(ref: $ref, raw: true) { id urn revision content approvalStatus { state approval { revision } } }
    nodeRevisions(nodeRef: $nodeRef, limit: $limit) { revNo content }
  }
`;
/** `setPointer: false`: a compile here only writes a new revision; it never moves what the workers are served. */
export const BULK_COMPILE_AGENT = /* GraphQL */ `
  mutation BulkCompileAgent($agentRef: String!, $setPointer: Boolean!) {
    compileAgentBootPrompt(agentRef: $agentRef, setPointer: $setPointer) { revNo pointerSet node { id urn revision approvalStatus { state } } }
  }
`;
/** An App-level compile always sets the pointer; the only protection is that a row whose pointer is elsewhere is left out. */
export const BULK_COMPILE_APP = /* GraphQL */ `
  mutation BulkCompileApp($appRef: String!, $agentRef: String!) {
    compileAppAgentBootPrompt(appRef: $appRef, agentRef: $agentRef) { revNo pointerSet node { id urn revision approvalStatus { state } } }
  }
`;
export const BULK_COMPILE_WORKER = /* GraphQL */ `
  mutation BulkCompileWorker($workerRef: ID!, $setPointer: Boolean!) {
    compileWorkerBootPrompt(workerRef: $workerRef, setPointer: $setPointer) { revNo pointerSet node { id urn revision approvalStatus { state } } }
  }
`;

type Ref = { id: string; urn?: string | null; name?: string | null };
type Pointered = { bootPromptRef: string | null; bootPromptServe: BulkRow['serve'] };

async function paged<T>(client: BulkClient, document: string, field: string, variables: Record<string, unknown>): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = [];
  try {
    for (let offset = 0; ; offset += PAGE) {
      const data = await client.request(document, { ...variables, limit: PAGE, offset });
      const page = data?.[field] as { total: number; items: T[] } | null;
      if (!page) return { items, complete: false };
      items.push(...page.items);
      if (items.length >= page.total || page.items.length === 0) return { items, complete: true };
    }
  } catch {
    return { items, complete: false };
  }
}

/** One request of aliased `effectiveAccess` reads per batch: the ids ride as variables, never in the document. */
async function managedAgents(client: BulkClient, userId: string, agentIds: string[]): Promise<{ managed: Set<string>; complete: boolean }> {
  const managed = new Set<string>();
  let complete = true;
  for (let i = 0; i < agentIds.length; i += ACCESS_BATCH) {
    const chunk = agentIds.slice(i, i + ACCESS_BATCH);
    const doc = `query BulkAccess($user: ID!, ${chunk.map((_, j) => `$r${j}: ID!`).join(', ')}) { ${chunk.map((_, j) => `a${j}: effectiveAccess(user: $user, resource: $r${j}) { canManage }`).join(' ')} }`;
    try {
      const data = await client.request(doc, { user: userId, ...Object.fromEntries(chunk.map((id, j) => [`r${j}`, id])) });
      chunk.forEach((id, j) => { if (data?.[`a${j}`]?.canManage === true) managed.add(id); });
    } catch {
      // Fail closed: an access read that did not answer offers nothing, and the list says it is not complete.
      complete = false;
    }
  }
  return { managed, complete };
}

/**
 * The memory an install's compiled prompt lives in (`installMemory`), one aliased read per 30 installs, never one request per install.
 * A node an install or worker points at must live there: a pointer at any other node (another Agent's prompt, or anything else the
 * loc happens to match) is left out, however that node came to be named. An install whose memory cannot be read is unknown, never assumed.
 */
async function readInstallMemories(client: BulkClient, pairs: Array<{ app: string; agent: string }>): Promise<{ byPair: Map<string, string | null>; complete: boolean }> {
  const byPair = new Map<string, string | null>();
  let complete = true;
  const unique = [...new Map(pairs.map((p) => [`${p.app}:${p.agent}`, p])).values()];
  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const doc = `query BulkInstallMemory(${chunk.map((_, j) => `$a${j}: String!, $g${j}: String!`).join(', ')}) { ${chunk.map((_, j) => `m${j}: installMemory(appRef: $a${j}, agentRef: $g${j}) { id }`).join(' ')} }`;
    try {
      const data = await client.request(doc, Object.fromEntries(chunk.flatMap((p, j) => [[`a${j}`, p.app], [`g${j}`, p.agent]])));
      chunk.forEach((p, j) => byPair.set(`${p.app}:${p.agent}`, data?.[`m${j}`]?.id ?? null));
    } catch {
      complete = false;
    }
  }
  return { byPair, complete };
}

type ListedNode = { id: string; memoryId: string | null; urn: string | null; loc: string; revision: number; approvalStatus: { state: string; approval: { revision: number } | null } | null };

async function readNodes(client: BulkClient, refs: string[]): Promise<{ byId: Map<string, ListedNode>; complete: boolean }> {
  const byId = new Map<string, ListedNode>();
  let complete = true;
  for (let i = 0; i < refs.length; i += NODE_BATCH) {
    try {
      const data = await client.request(BULK_NODES, { refs: refs.slice(i, i + NODE_BATCH) });
      for (const n of (data?.nodeBatch?.nodes ?? []) as ListedNode[]) byId.set(n.id, n);
    } catch {
      complete = false;
    }
  }
  return { byId, complete };
}

/** Every compiled boot prompt the person manages, as rows. `complete` is false when a read failed, so the page says the list may be short. */
export async function listBulkRows(client: BulkClient, scope: BulkScope): Promise<{ rows: BulkRow[]; complete: boolean }> {
  let complete = true;
  const note = (ok: boolean) => { if (!ok) complete = false; };

  const agents = new Map<string, Ref & Pointered>();
  for (const v of [...scope.orgIds.map((orgRef) => ({ orgRef })), { filter: { ownedByMe: true } }]) {
    const r = await paged<Ref & Pointered>(client, BULK_AGENTS, 'agents', v);
    note(r.complete);
    r.items.forEach((a) => agents.set(a.id, a));
  }
  const withPrompt = [...agents.values()].filter((a) => a.bootPromptRef);
  const access = await managedAgents(client, scope.userId, withPrompt.map((a) => a.id));
  note(access.complete);

  const apps = new Map<string, Ref & { viewerManages: boolean; appAgents: Array<{ agent: (Ref & { bootPromptRef?: string | null }) | null } & Pointered> }>();
  for (const v of [...scope.orgIds.map((orgRef) => ({ orgRef })), { filter: { ownedByMe: true } }]) {
    const r = await paged<Ref & { viewerManages: boolean; appAgents: Array<{ agent: (Ref & { bootPromptRef?: string | null }) | null } & Pointered> }>(client, BULK_APPS, 'apps', v);
    note(r.complete);
    r.items.forEach((p) => apps.set(p.id, p));
  }
  const managedApps = [...apps.values()].filter((p) => p.viewerManages === true);

  type Draft = Omit<BulkRow, 'compiled' | 'leftOut'> & { workerId: string | null; agentPointer?: string | null };
  const drafts: Draft[] = [];
  const asRef = (r: Ref, fallback: string) => ({ id: r.id, urn: r.urn ?? null, name: r.name ?? fallback });
  for (const a of withPrompt) {
    if (!access.managed.has(a.id)) continue;
    drafts.push({ key: rowKey('agent', { agent: a.id }), kind: 'agent', agent: asRef(a, a.id), app: null, worker: null, pointer: a.bootPromptRef, serve: a.bootPromptServe, workerId: null });
  }
  for (const p of managedApps) {
    for (const i of p.appAgents) {
      if (!i.agent || !i.bootPromptRef) continue;
      drafts.push({ key: rowKey('app', { app: p.id, agent: i.agent.id }), kind: 'app', agent: asRef(i.agent, i.agent.id), app: asRef(p, p.id), worker: null, pointer: i.bootPromptRef, serve: i.bootPromptServe, workerId: null });
    }
    const w = await paged<Ref & Pointered & { displayName: string; agent: (Ref & { bootPromptRef?: string | null }) | null }>(client, BULK_WORKERS, 'workers', { appRef: p.id });
    note(w.complete);
    for (const x of w.items) {
      if (!x.bootPromptRef) continue;
      drafts.push({ key: rowKey('worker', { app: p.id, worker: x.id, agent: x.agent?.id ?? '' }), kind: 'worker', agent: asRef(x.agent ?? { id: '' }, ''), app: asRef(p, p.id), worker: asRef({ id: x.id, urn: x.urn, name: x.displayName }, x.id), pointer: x.bootPromptRef, serve: x.bootPromptServe, workerId: x.id, agentPointer: x.agent?.bootPromptRef ?? null });
    }
  }

  // A pointer is shared when another row would be compiled or approved through the same node. An install's or worker's pointer that names
  // an Agent's own prompt (any Agent the page can see, the person's or not, from the lists and from the install's own Agent) has the loc
  // of a proper compiled prompt, but compiling it here would move or rewrite a prompt that belongs to another row. Two Agents on one node
  // are shared too. Left out, with their own reason.
  const agentPointers = new Set<string>(withPrompt.map((a) => a.bootPromptRef!));
  for (const p of managedApps) for (const i of p.appAgents) if (i.agent?.bootPromptRef) agentPointers.add(i.agent.bootPromptRef);
  for (const d of drafts) if (d.kind === 'worker' && d.agentPointer) agentPointers.add(d.agentPointer);
  const agentUses = new Map<string, number>();
  withPrompt.forEach((a) => agentUses.set(a.bootPromptRef!, (agentUses.get(a.bootPromptRef!) ?? 0) + 1));
  const uses = new Map<string, number>();
  drafts.forEach((d) => uses.set(d.pointer!, (uses.get(d.pointer!) ?? 0) + 1));
  const shared = (d: { kind: BulkKind; pointer: string | null }) =>
    d.kind === 'agent' ? (agentUses.get(d.pointer!) ?? 0) > 1 : agentPointers.has(d.pointer!) || (uses.get(d.pointer!) ?? 0) > 1;

  const nodes = await readNodes(client, [...new Set(drafts.map((d) => d.pointer!))]);
  note(nodes.complete);
  const installMemory = await readInstallMemories(client, drafts.filter((d) => d.kind !== 'agent' && d.app && d.agent.id).map((d) => ({ app: d.app!.id, agent: d.agent.id })));
  note(installMemory.complete);
  // An install's or worker's prompt lives in the install's memory. An Agent's own row is judged by its loc and the sharing rule above.
  const livesInOwnMemory = (d: { kind: BulkKind; app: { id: string } | null; agent: { id: string } }, n: ListedNode): boolean => {
    if (d.kind === 'agent') return true;
    const memory = d.app && d.agent.id ? installMemory.byPair.get(`${d.app.id}:${d.agent.id}`) : null;
    return !!memory && n.memoryId === memory;
  };
  const rows: BulkRow[] = [];
  for (const d of drafts) {
    const n = nodes.byId.get(d.pointer!) ?? null;
    // A pointer that names a node nobody here can read is not a prompt this page can show; the read is incomplete, not the row.
    if (!n) { complete = false; continue; }
    const { workerId, agentPointer: _agentPointer, ...row } = d;
    rows.push({
      ...row,
      compiled: { id: n.id, urn: n.urn, loc: n.loc, revision: n.revision, approval: approvalOf(n.approvalStatus?.state), approvedRevision: n.approvalStatus?.approval?.revision ?? null },
      leftOut: n.loc !== compiledLoc(row.kind as BulkKind, workerId) ? 'pointer-elsewhere' : shared(d) ? 'pointer-shared' : !livesInOwnMemory(d, n) ? 'pointer-elsewhere' : null,
    });
  }
  return { rows, complete };
}

/** The distinct keys asked for; a request for more than the page ever lists is refused whole, before anything is read. */
function uniqueKeys(keys: string[]): string[] {
  if (keys.length > MAX_SELECTED) throw new TooManyRowsError();
  return [...new Set(keys)];
}

const levelOf = (row: BulkRow): 'Agent' | 'App' | 'worker' => (row.kind === 'agent' ? 'Agent' : row.kind === 'app' ? 'App' : 'worker');

/** Compile the selected rows, a few at a time. Each stands alone: a refusal changes nothing for that row and stops nobody. */
export async function compileRows(client: BulkClient, scope: BulkScope, keys: string[]): Promise<RowOutcome[]> {
  const picked = uniqueKeys(keys).map((key) => ({ key }));
  if (picked.length === 0) return [];
  const { rows } = await listBulkRows(client, scope);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return mapPool(picked, COMPILE_CONCURRENCY, async ({ key }): Promise<RowOutcome> => {
    const row = byKey.get(key);
    if (!row) return { key, state: 'skipped', text: skippedNotOffered() };
    if (row.leftOut) return { key, state: 'skipped', text: leftOutText(row) };
    try {
      const data = row.kind === 'agent'
        ? await client.request(BULK_COMPILE_AGENT, { agentRef: row.agent.id, setPointer: false })
        : row.kind === 'app'
          ? await client.request(BULK_COMPILE_APP, { appRef: row.app!.id, agentRef: row.agent.id })
          : await client.request(BULK_COMPILE_WORKER, { workerRef: row.worker!.id, setPointer: false });
      const r = (data?.compileAgentBootPrompt ?? data?.compileAppAgentBootPrompt ?? data?.compileWorkerBootPrompt) as { revNo: number; pointerSet?: boolean; node: { id: string; revision: number; approvalStatus: { state: string } | null } } | undefined;
      if (!r || !Number.isInteger(r.revNo) || r.revNo < 1) throw new Error('unknown outcome');
      // The answer must be for this row's own prompt, and a pointer only moved where the App-level compile always moves it.
      if (r.node?.id !== row.compiled?.id || (row.kind !== 'app' && (r as { pointerSet?: boolean }).pointerSet !== false)) {
        return { key, state: 'unconfirmed', text: t('boot.bulk.compile-mismatch', 'The server answered for a different prompt or moved a pointer. Nothing is claimed for this row: reload the page and check it.') };
      }
      // The same text is a new revision that keeps its approval: nothing to review.
      if (r.node?.revision === r.revNo && r.node.approvalStatus?.state === 'APPROVED') {
        return { key, state: 'no-change', revision: r.revNo, text: t('boot.bulk.no-change', 'No change: revision {n} has the same text and stays approved.', { n: r.revNo }) };
      }
      return { key, state: 'built', revision: r.revNo, text: t('boot.bulk.built', 'Built revision {n}. It is not approved yet, and nothing served has changed.', { n: r.revNo }) };
    } catch (e) {
      const code = extractGqlErrorCode(e);
      const status = compileRefusalStatus(code);
      const text = compileRefusalText(code, extractGqlErrorExtensions(e)?.position, row.compiled?.approvedRevision ?? null, levelOf(row));
      return status === 500 ? { key, state: 'unconfirmed', text } : { key, state: 'refused', status, text };
    }
  });
}

export interface ReviewEntry {
  key: string;
  row: BulkRow;
  nodeId: string;
  /** The revision shown, and the one an approval is pinned to. */
  revision: number;
  approvedRevision: number | null;
  /** The approved text, or null when there is none (never approved) or it could not be read. */
  before: string | null;
  /** True when `before` is null because the approved text could not be read, not because nothing was approved. */
  beforeUnreadable: boolean;
  after: string;
}

/** What the person is asked to approve, read raw: the current text of every selected prompt beside its last approved one. */
export async function reviewRows(client: BulkClient, scope: BulkScope, keys: string[]): Promise<{ entries: ReviewEntry[]; skipped: RowOutcome[] }> {
  const picked = uniqueKeys(keys).map((key) => ({ key }));
  if (picked.length === 0) return { entries: [], skipped: [] };
  const { rows } = await listBulkRows(client, scope);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const skipped: RowOutcome[] = [];
  const todo: Array<{ key: string; row: BulkRow }> = [];
  for (const { key } of picked) {
    const row = byKey.get(key);
    if (!row) skipped.push({ key, state: 'skipped', text: skippedNotOffered() });
    else if (row.leftOut) skipped.push({ key, state: 'skipped', text: leftOutText(row) });
    else if (!row.compiled) skipped.push({ key, state: 'skipped', text: skippedNoPrompt() });
    else if (row.compiled.approval === 'approved') skipped.push({ key, state: 'skipped', text: t('boot.bulk.skipped.approved', 'Nothing to approve: its current revision is already approved.') });
    else todo.push({ key, row });
  }
  const read = await mapPool(todo, APPROVE_CONCURRENCY, async ({ key, row }): Promise<ReviewEntry | RowOutcome> => {
    try {
      const data = await client.request(BULK_REVIEW, { ref: row.compiled!.id, nodeRef: row.compiled!.id, limit: 50 });
      const n = data?.node as { id: string; revision: number; content: string; approvalStatus: { state: string; approval: { revision: number } | null } | null } | null;
      if (!n || n.id !== row.compiled!.id) return { key, state: 'skipped', text: skippedNotOffered() };
      if (n.approvalStatus?.state === 'APPROVED') return { key, state: 'skipped', text: t('boot.bulk.skipped.approved', 'Nothing to approve: its current revision is already approved.') };
      const approvedRevision = n.approvalStatus?.approval?.revision ?? null;
      const snapshot = approvedRevision === null ? null : (data.nodeRevisions as Array<{ revNo: number; content: string }>).find((r) => r.revNo === approvedRevision) ?? null;
      return {
        key, row, nodeId: n.id, revision: n.revision, approvedRevision, after: n.content,
        before: snapshot?.content ?? null, beforeUnreadable: approvedRevision !== null && snapshot === null,
      };
    } catch {
      return { key, state: 'unread', text: t('boot.bulk.review-failed', 'Couldn’t read this prompt for review. Nothing was sent for it, so you can try again.') };
    }
  });
  const entries: ReviewEntry[] = [];
  for (const r of read) ('state' in r ? skipped.push(r) : entries.push(r));
  return { entries, skipped };
}

export interface ApprovePick { key: string; nodeId: string; revision: number }

/** One `approveNode(nodeRef, revision)` per row, with the revision the person was shown. */
export async function approveRows(client: BulkClient, scope: BulkScope, picks: ApprovePick[]): Promise<RowOutcome[]> {
  // The first pick for a key stands; a repeat is the same click twice, not a second approval.
  const once = uniqueKeys(picks.map((p) => p.key)).map((key) => picks.find((p) => p.key === key)!);
  if (once.length === 0) return [];
  const { rows } = await listBulkRows(client, scope);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return mapPool(once, APPROVE_CONCURRENCY, async ({ key, nodeId, revision }): Promise<RowOutcome> => {
    const row = byKey.get(key);
    // The node must be this row's own prompt: a forged pair is never sent, even for a prompt the person manages elsewhere.
    if (!row || !row.compiled || row.compiled.id !== nodeId) return { key, state: 'skipped', text: skippedNotOffered() };
    if (row.leftOut) return { key, state: 'skipped', text: leftOutText(row) };
    // The listed revision is what is current now. A pick for any other one is for text the person did not see: never sent.
    if (revision !== row.compiled.revision) return { key, state: 'changed', text: changedText() };
    try {
      await client.request(APPROVE_NODE_MUTATION, { nodeRef: nodeId, revision });
      return { key, state: 'approved', revision, text: t('boot.bulk.approved', 'Revision {n} approved.', { n: revision }) };
    } catch (e) {
      const code = extractGqlErrorCode(e);
      if (code === 'REVISION_MISMATCH') {
        return { key, state: 'changed', text: changedText() };
      }
      const status = approvalRefusalStatus(code);
      if (status === 500) return { key, state: 'unconfirmed', text: t('boot.bulk.approve-unconfirmed', 'Couldn’t confirm the approval. Reload the page to check before trying again.') };
      return { key, state: 'refused', status, text: approveRefusalText(code) };
    }
  });
}

/** Asked only where signing is on: `Node.signatureStatus` is not in the schema otherwise, and selecting it would fail the whole read. */
export const BULK_SIGNATURES = /* GraphQL */ `
  query BulkSignatures($refs: [ID!]) {
    nodeBatch(refs: $refs) { nodes { id revision signatureStatus { state } } }
  }
`;

/** Per node id: whether the CURRENT revision carries a current signature. A node the read did not answer for is absent, never "unsigned". */
export async function readSignedNodes(client: BulkClient, nodeIds: string[]): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  for (let i = 0; i < nodeIds.length; i += NODE_BATCH) {
    try {
      const data = await client.request(BULK_SIGNATURES, { refs: nodeIds.slice(i, i + NODE_BATCH) });
      for (const n of (data?.nodeBatch?.nodes ?? []) as Array<{ id: string; signatureStatus: { state: string } | null }>) {
        if (n.signatureStatus) out.set(n.id, n.signatureStatus.state === 'CURRENT');
      }
    } catch {
      // Fail honest: no answer leaves the row without a signing claim.
    }
  }
  return out;
}

/**
 * portal#3730: "changed since the last compile", from `compiledPromptPartChanges` (amalit-server#9124). Read-only: it compiles and writes
 * nothing, and it returns no source text and no node name. Send node ids, never URNs (each URN costs the server its own lookup).
 */
export const BULK_ROW_CHANGES = /* GraphQL */ `
  query BulkRowChanges($nodeRefs: [ID!]!) {
    compiledPromptPartChanges(nodeRefs: $nodeRefs) { nodeId change }
  }
`;
export const BULK_PART_CHANGES = /* GraphQL */ `
  query BulkPartChanges($nodeRefs: [ID!]!) {
    compiledPromptPartChanges(nodeRefs: $nodeRefs) { nodeId revNo change parts { order parent kind nodeId revNo change } }
  }
`;
/** What the page itself may read about a part's node: the server's answer names none, and a node the person cannot read is simply absent. */
export const BULK_PART_NODES = /* GraphQL */ `
  query BulkPartNodes($refs: [ID!]) {
    nodeBatch(refs: $refs) { nodes { id urn loc } }
  }
`;

type ChangesAnswer =
  | { kind: 'answer'; entries: Array<{ nodeId?: unknown; revNo?: unknown; change?: unknown; parts?: unknown }> }
  /** The server does not have the field yet (a deployment older than amalit-server#9124): its typed "unknown field" answer. */
  | { kind: 'unserved' }
  | { kind: 'too-large' }
  | { kind: 'failed' };

/** The server's own validation answer for a field it does not have, naming that field: nothing else counts as "not served". */
function isUnserved(e: unknown): boolean {
  const message = String((e as { message?: unknown } | null)?.message ?? '');
  return extractGqlErrorCode(e) === 'GRAPHQL_VALIDATION_FAILED' && message.includes('compiledPromptPartChanges');
}

async function askChanges(client: BulkClient, document: string, refs: string[]): Promise<ChangesAnswer> {
  try {
    const data = await client.request(document, { nodeRefs: refs });
    const list = data?.compiledPromptPartChanges;
    return Array.isArray(list) ? { kind: 'answer', entries: list } : { kind: 'failed' };
  } catch (e) {
    if (isUnserved(e)) return { kind: 'unserved' };
    if (extractGqlErrorCode(e) === CHANGES_TOO_LARGE) return { kind: 'too-large' };
    return { kind: 'failed' };
  }
}

const WORST: Record<PartChange, number> = { changed: 2, unknown: 1, unchanged: 0 };

/**
 * One value per compiled prompt the server answered for. `served` is false when the server does not offer the read, and also when there was
 * nothing to ask about (no prompts); either way the page shows no column: the page then shows no
 * column, and nothing further is sent. A prompt the server gave no entry for has no value (blank, never "unchanged"); a read that failed,
 * or a single prompt too large for any call, is `unknown`, because the page could not tell.
 *
 * Ids go out in calls of at most 50. A call the server refuses as too large is asked again in halves, down to one prompt; the first call
 * is the probe for the field and runs alone.
 */
export async function readRowChanges(client: BulkClient, nodeIds: string[]): Promise<{ served: boolean; changes: Map<string, PartChange> }> {
  const unique = [...new Set(nodeIds.filter((id) => typeof id === 'string' && id !== ''))];
  const changes = new Map<string, PartChange>();
  if (unique.length === 0) return { served: false, changes };
  let served = true;

  const settle = async (refs: string[]): Promise<void> => {
    // A call queued behind one that found the field missing is not made.
    if (!served) return;
    const r = await askChanges(client, BULK_ROW_CHANGES, refs);
    if (r.kind === 'unserved') { served = false; return; }
    if (r.kind === 'too-large' && refs.length > 1) {
      const half = Math.ceil(refs.length / 2);
      await settle(refs.slice(0, half));
      if (served) await settle(refs.slice(half));
      return;
    }
    if (r.kind === 'answer') {
      const asked = new Set(refs);
      for (const e of r.entries) {
        // Only a prompt this call asked about; an entry for any other id is not ours to show.
        if (typeof e?.nodeId !== 'string' || !asked.has(e.nodeId)) continue;
        const next = partChangeOf(typeof e.change === 'string' ? e.change : null);
        const prev = changes.get(e.nodeId);
        if (!prev || WORST[next] > WORST[prev]) changes.set(e.nodeId, next);
      }
      return;
    }
    // A failed read, or one prompt too large for any call: the page could not tell, which is not "unchanged".
    for (const id of refs) changes.set(id, 'unknown');
  };

  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += CHANGES_CHUNK) chunks.push(unique.slice(i, i + CHANGES_CHUNK));
  await settle(chunks[0]!);
  if (served) await mapPool(chunks.slice(1), CHANGES_CONCURRENCY, settle);
  return served ? { served, changes } : { served: false, changes: new Map() };
}

/**
 * The parts of one compiled prompt, with what the page can read about each part's node. The server judges who may see what: a prompt the
 * person cannot read gets no entry (`none`), and a part they cannot read is `unknown` with no node.
 */
export async function readPartsOf(client: BulkClient, nodeId: string): Promise<{ served: boolean; view: PartsView }> {
  const r = await askChanges(client, BULK_PART_CHANGES, [nodeId]);
  if (r.kind === 'unserved') return { served: false, view: { state: 'failed', nodeId } };
  if (r.kind === 'too-large') return { served: true, view: { state: 'too-large', nodeId } };
  if (r.kind === 'failed') return { served: true, view: { state: 'failed', nodeId } };
  const entry = r.entries.find((e) => e?.nodeId === nodeId);
  if (!entry) return { served: true, view: { state: 'none', nodeId } };

  type RawPart = { order?: unknown; parent?: unknown; kind?: unknown; nodeId?: unknown; revNo?: unknown; change?: unknown };
  // An answer the page cannot read whole is a failed read, never a shorter list of parts: a dropped part could have been the changed one.
  if (!Array.isArray(entry.parts) || (entry.parts as RawPart[]).some((p) => !p || typeof p.order !== 'number' || typeof p.nodeId !== 'string' || typeof p.kind !== 'string' || (p.parent != null && typeof p.parent !== 'number'))) {
    return { served: true, view: { state: 'failed', nodeId } };
  }
  const raw = entry.parts as RawPart[];
  const nodes = new Map<string, { urn: string | null; loc: string }>();
  let namesComplete = true;
  const ids = [...new Set(raw.map((p) => p.nodeId).filter((id): id is string => typeof id === 'string'))];
  for (let i = 0; i < ids.length; i += NODE_BATCH) {
    try {
      const data = await client.request(BULK_PART_NODES, { refs: ids.slice(i, i + NODE_BATCH) });
      for (const n of (data?.nodeBatch?.nodes ?? []) as Array<{ id: string; urn: string | null; loc: string }>) nodes.set(n.id, { urn: n.urn ?? null, loc: n.loc });
    } catch {
      // The names are a courtesy: without them the part still shows its kind, revision and state, and the view says some may be missing.
      namesComplete = false;
    }
  }
  const parts: PartState[] = raw
    .map((p) => ({
      order: p.order as number,
      parent: typeof p.parent === 'number' ? p.parent : null,
      kind: p.kind as string,
      revNo: typeof p.revNo === 'number' ? p.revNo : null,
      change: partChangeOf(typeof p.change === 'string' ? p.change : null),
      node: nodes.get(p.nodeId as string) ?? null,
    }))
    .sort((a, b) => a.order - b.order);
  return {
    served: true,
    view: { state: 'parts', nodeId, change: partChangeOf(typeof entry.change === 'string' ? entry.change : null), revNo: typeof entry.revNo === 'number' ? entry.revNo : null, parts, namesComplete },
  };
}
