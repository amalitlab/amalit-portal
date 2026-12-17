/**
 * portal#3335: the personal-data access record, as hadron-server#6672 ships it
 * (hrn:node:hadronmemory.com:hadron-dev-team-shared:spec-drafts:agt:pii-access-record).
 */
export type ListEntryKind = 'PATH' | 'TOOL';
export interface ListEntry {
  kind: ListEntryKind;
  pattern: string;
}
export interface PiiList {
  revision: number;
  entries: ListEntry[];
}
export interface Reviewer {
  userId: string;
  /** Null when the person has no name or the caller may not see it (hadron-server 0.96.0). */
  name: string | null;
}
export type RecordKind = 'ACCESS' | 'GAP' | 'LIST_CHANGE' | 'REVIEWERS_CHANGE';
export interface RecordActor {
  id: string;
  kind: 'PERSON' | 'WORKER';
  name: string | null;
  erased: boolean;
}
export interface PiiRecord {
  id: string;
  kind: RecordKind;
  recordedAt: string;
  actor: RecordActor;
  harness: string | null;
  toolName: string | null;
  path: string | null;
  listRevision: number | null;
  missedCount: number | null;
  gapFirstAt: string | null;
  gapLastAt: string | null;
  entries: ListEntry[] | null;
  reviewerUserIds: string[] | null;
  sessionId: string | null;
}
export interface RecordPage {
  items: PiiRecord[];
  hasMore: boolean;
  endCursor: string | null;
}

/** portal#3415: a deleted App that still has a record. Read by its id, never a URN, which may name a newer App. */
export interface DeletedApp {
  appId: string;
  name: string;
  deletedAt: string;
}
export interface DeletedAppsPage {
  items: DeletedApp[];
  hasMore: boolean;
  endCursor: string | null;
}

/** A read the server may refuse: `not-found` is APP_NOT_FOUND (a person who may not see it), never "empty". */
export type PiiRead<T> = { kind: 'ok'; value: T } | { kind: 'not-found' } | { kind: 'failed' };

/** The most a list holds, and the most reviewers an App names (the server's bounds). */
export const MAX_LIST_ENTRIES = 200;
export const MAX_REVIEWERS = 20;
