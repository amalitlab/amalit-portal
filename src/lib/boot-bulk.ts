/**
 * portal#3711: compile and approve boot prompts in bulk. Pure: row keys, the shape of a row, the states a row can end in, and the
 * words for them. Nothing here fetches; `$lib/server/boot-bulk` does, and re-reads every row it acts on.
 *
 * This is the bulk version of the per-prompt actions on the Agent, App and worker pages, not a second set of rules: a compile never
 * approves, an approval is one `approveNode(nodeRef, revision)` per row with the revision the person saw, and the page never approves
 * for an agent (hrn:node:hadronmemory.com:specs:cor:agt:040:18, hrn:node:hadronmemory.com:specs:cor:dmo:120:02).
 */
import { t } from '$lib/i18n/t';
import type { Serve } from '$lib/boot-install';

export type BulkKind = 'agent' | 'app' | 'worker';

/** The server's own three states for a node's approval, plus unknown when the read did not say. */
export type BulkApproval = 'never' | 'approved' | 'changed' | 'unknown';

export interface BulkRow {
  /** Opaque to the page; the server re-derives the row from it and from nothing else the browser sent. */
  key: string;
  kind: BulkKind;
  agent: { id: string; urn: string | null; name: string };
  /** Null for an Agent's own prompt. */
  app: { id: string; urn: string | null; name: string } | null;
  /** Null unless the row is a customised worker's prompt. */
  worker: { id: string; urn: string | null; name: string } | null;
  pointer: string | null;
  compiled: { id: string; urn: string | null; loc: string; revision: number; approval: BulkApproval; approvedRevision: number | null } | null;
  serve: Serve;
  /**
   * Null when the row can be compiled and approved here. Otherwise why it is left out: its pointer names another node than the
   * compiled prompt, or a node another row's pointer names too, so a compile here could move or rewrite what others are served;
   * the existing pages handle those.
   */
  leftOut: 'pointer-elsewhere' | 'pointer-shared' | null;
}

export function rowKey(kind: BulkKind, ids: { agent: string; app?: string; worker?: string }): string {
  if (kind === 'agent') return `agent:${ids.agent}`;
  if (kind === 'app') return `app:${ids.app}:${ids.agent}`;
  return `worker:${ids.app}:${ids.worker}`;
}

/** The compiled prompt's fixed address for each kind of row (`boot-install` writes the same ones). */
export function compiledLoc(kind: BulkKind, workerId: string | null): string {
  return kind === 'worker' ? `boot:workers:${workerId}:compiled` : 'boot:compiled';
}

export const APPROVAL_LABELS: Record<BulkApproval, () => string> = {
  never: () => t('boot.bulk.state.never', 'Never approved'),
  approved: () => t('boot.bulk.state.approved', 'Approved'),
  changed: () => t('boot.bulk.state.changed', 'Approved, then changed'),
  unknown: () => t('boot.bulk.state.unknown', 'Not known'),
};

/** The server's answer for a node's approval as one of the three states the filter uses ("superseded" is not one). */
export function approvalOf(state: string | null | undefined): BulkApproval {
  if (state === 'APPROVED') return 'approved';
  if (state === 'NOT_APPROVED') return 'never';
  if (state === 'SUPERSEDED') return 'changed';
  return 'unknown';
}

export type RowOutcome =
  | { key: string; state: 'built'; revision: number; text: string }
  | { key: string; state: 'no-change'; revision: number; text: string }
  | { key: string; state: 'approved'; revision: number; text: string }
  | { key: string; state: 'refused'; status: number; text: string }
  /** Not attempted: not offered to this person, not in the list any more, or left out of the bulk action. */
  | { key: string; state: 'skipped'; text: string }
  /** The prompt changed after the review: shown again, never approved, never retried with the new revision. */
  | { key: string; state: 'changed'; text: string }
  /** A read before the act failed: nothing was sent for this row, and it can be tried again. */
  | { key: string; state: 'unread'; text: string }
  /** The answer was lost: whether it happened is not known, so the row is read again before anything is retried. */
  | { key: string; state: 'unconfirmed'; text: string };

export const skippedNotOffered = (): string =>
  t('boot.bulk.skipped.not-offered', 'Not offered to you: this prompt is not in your list, so nothing was sent for it.');
export const skippedLeftOut = (): string =>
  t('boot.bulk.skipped.left-out', 'Left out: its pointer names another node. Compile it from its own page.');
export const skippedShared = (): string =>
  t('boot.bulk.skipped.shared', 'Left out: it shares its prompt with another row. Compile it from its own page.');
export const skippedNoPrompt = (): string =>
  t('boot.bulk.skipped.no-prompt', 'Left out: there is no compiled prompt to approve yet.');

/** Run `fn` over `items` with at most `size` in flight; results come back in the order of `items`, and one failure never stops the rest. */
export async function mapPool<T, R>(items: readonly T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker));
  return out;
}

/** How many compiles run at once: each one stands alone and may take up to 30 seconds on the server. */
export const COMPILE_CONCURRENCY = 3;
/** Approvals are quick; a few at a time keeps one slow answer from holding the rest. */
export const APPROVE_CONCURRENCY = 4;
/** The most rows one request acts on: the page lists at most this many, and a forged larger list is refused whole. */
export const MAX_SELECTED = 100;

/**
 * portal#3730: "changed since the last compile", read from `compiledPromptPartChanges` (amalit-server#9124). `changed` means a compile now
 * would take another revision of the source or of an included rule; a pinned include is not changed by a newer revision. `unknown` is the
 * server's own word for "could not tell" (a part the person cannot read, no usable compile record) and is never shown as unchanged. A
 * prompt the server gave no entry for has no value at all: the cell is blank, which is not any of the three.
 */
export type PartChange = 'changed' | 'unchanged' | 'unknown';

/** Anything the server did not say plainly is unknown, so a new or damaged value can never read as unchanged. */
export function partChangeOf(state: string | null | undefined): PartChange {
  if (state === 'CHANGED') return 'changed';
  if (state === 'UNCHANGED') return 'unchanged';
  return 'unknown';
}

export const PART_CHANGE_LABELS: Record<PartChange, () => string> = {
  changed: () => t('boot.bulk.change.changed', 'Changed'),
  unchanged: () => t('boot.bulk.change.unchanged', 'Unchanged'),
  unknown: () => t('boot.bulk.change.unknown', 'Unknown'),
};

/** The server takes at most this many prompts in one call (and at most 5000 recorded parts between them); more is refused. */
export const CHANGES_CHUNK = 50;
/** How many of those calls run at once. */
export const CHANGES_CONCURRENCY = 3;
/** The server's refusal for a call over either cap: the page answers it by asking for fewer, never by showing a result. */
export const CHANGES_TOO_LARGE = 'BOOT_PROMPT_CHANGES_LIST_TOO_LARGE';

/** One part the last compile recorded: the source (order 0), an include or a replacing node, with where it sits in the prompt. */
export interface PartState {
  order: number;
  /** The `order` of the part that includes this one; null for a top-level part. */
  parent: number | null;
  kind: string;
  /** There is no node id here on purpose: the page never needs it, and a part the person cannot read should not hand its id to the browser. Null revision: the server gave none, and the page shows none rather than inventing one. */
  revNo: number | null;
  change: PartChange;
  /** What the page itself read for this part's node; absent when it could not read it (the server says nothing more about those). */
  node: { urn: string | null; loc: string } | null;
}

/** The parts of one compiled prompt, for the "Parts" view. `failed` also covers an answer the page cannot read whole, which is never shown as fewer parts. */
export type PartsView =
  /** `namesComplete` is false when a read of the parts' names failed, so some "Not named here" may name something on a retry. */
  | { state: 'parts'; nodeId: string; change: PartChange; revNo: number | null; parts: PartState[]; namesComplete: boolean }
  /** The server gave no entry: the prompt cannot be read by this person, or names no compiled prompt. Said once, without a reason. */
  | { state: 'none'; nodeId: string }
  | { state: 'too-large'; nodeId: string }
  | { state: 'failed'; nodeId: string };

export const partKindLabel = (kind: string): string => {
  // The server's own kind words are not translated text; an unfamiliar one is shown as written.
  const known: Record<string, () => string> = {
    source: () => t('boot.bulk.part.source', 'Source'),
    include: () => t('boot.bulk.part.include', 'Include'),
    replacement: () => t('boot.bulk.part.replacement', 'Replacement'),
  };
  return (known[kind] ?? (() => kind))();
};

export interface PartNode { part: PartState; children: PartNode[] }

/**
 * The parts as the tree the compile recorded: a part sits under the part whose `order` is its `parent`. A part whose parent is not in
 * the list is shown at the top rather than dropped, and a loop in the parents (the server never sends one) cannot hang the page: each
 * part is placed once, and what a loop leaves unplaced is shown at the top too.
 */
export function partTree(parts: readonly PartState[]): PartNode[] {
  const byOrder = new Map<number, PartState>();
  for (const p of parts) if (!byOrder.has(p.order)) byOrder.set(p.order, p);
  const nodes = new Map<PartState, PartNode>(parts.map((p) => [p, { part: p, children: [] }]));
  const roots: PartNode[] = [];
  const reachesRoot = (p: PartState): boolean => {
    const seen = new Set<PartState>([p]);
    let at = p;
    while (at.parent !== null) {
      const up = byOrder.get(at.parent);
      if (!up) return true;
      if (seen.has(up)) return false;
      seen.add(up);
      at = up;
    }
    return true;
  };
  for (const p of parts) {
    const up = p.parent === null ? null : byOrder.get(p.parent);
    if (!up || up === p || !reachesRoot(p)) roots.push(nodes.get(p)!);
    else nodes.get(up)!.children.push(nodes.get(p)!);
  }
  return roots;
}
