/**
 * portal#3711: every document the bulk page sends is valid against the pinned SDL (`schema/schema.graphql`), so a field the server does
 * not have fails here, not in front of the person approving. The aliased access read is built the way the module builds it.
 */
import { readFileSync } from 'node:fs';
import { buildSchema, parse, validate } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  BULK_AGENTS, BULK_APPS, BULK_COMPILE_AGENT, BULK_COMPILE_APP, BULK_COMPILE_WORKER, BULK_NODES, BULK_REVIEW, BULK_SIGNATURES, BULK_WORKERS, listBulkRows,
} from './boot-bulk';
import { APPROVE_NODE_MUTATION } from './queries';

const schema = buildSchema(readFileSync('schema/schema.graphql', 'utf8'));
const errorsOf = (doc: string) => validate(schema, parse(doc)).map((e) => e.message);

describe('the bulk page documents against the pinned SDL', () => {
  it.each([
    ['BulkAgents', BULK_AGENTS], ['BulkApps', BULK_APPS], ['BulkWorkers', BULK_WORKERS], ['BulkNodes', BULK_NODES], ['BulkSignatures', BULK_SIGNATURES], ['BulkReview', BULK_REVIEW],
    ['BulkCompileAgent', BULK_COMPILE_AGENT], ['BulkCompileApp', BULK_COMPILE_APP], ['BulkCompileWorker', BULK_COMPILE_WORKER],
    ['ApproveNode', APPROVE_NODE_MUTATION],
  ])('%s is valid', (_name, doc) => {
    expect(errorsOf(doc)).toEqual([]);
  });

  it('the aliased access read is valid, for one agent and for a full batch', async () => {
    const docs: string[] = [];
    const client = {
      request: async (doc: string) => {
        if (/query BulkAccess/.test(doc)) docs.push(doc);
        if (/query BulkAgents/.test(doc)) return { agents: { total: 41, items: Array.from({ length: 41 }, (_, i) => ({ id: `a${i}`, urn: null, name: `A${i}`, bootPromptRef: `n${i}`, bootPromptServe: null })) } };
        if (/query BulkApps/.test(doc)) return { apps: { total: 0, items: [] } };
        if (/query BulkNodes/.test(doc)) return { nodeBatch: { nodes: [], omitted: [], unavailable: [] } };
        return {};
      },
    };
    await listBulkRows(client, { userId: 'u1', orgIds: [] });
    expect(docs.length).toBe(2); // 41 agents, batches of 40
    for (const d of docs) expect(errorsOf(d)).toEqual([]);
  });

  it('a selection the schema does not have is caught (the check can fail)', () => {
    expect(errorsOf(BULK_AGENTS.replace('bootPromptRef', 'bootPromptRefs')).length).toBeGreaterThan(0);
  });
});
