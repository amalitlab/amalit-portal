import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import type { Comment, Discussion } from '$lib/comments';
import NodeDiscussion from './NodeDiscussion.svelte';

const comment = (over: Partial<Comment> = {}): Comment => ({
  id: 'c1',
  urn: 'hrn:node:acme.com:specs:comments:c1',
  target: { id: 'node-1', urn: 'hrn:node:acme.com:specs:a', name: 'A', nodeType: 'info', revSeq: 3 },
  threadRootId: null,
  isTopLevel: true,
  anchorRevision: 3,
  anchorApprovalHash: 'a'.repeat(64),
  anchorIsCurrent: true,
  quote: null,
  body: AUTHORED_MARKDOWN,
  state: 'OPEN',
  deleted: false,
  deletedAt: null,
  deletedBy: null,
  editedAt: null,
  editedBy: null,
  resolvedAt: null,
  resolvedBy: null,
  author: { kind: 'USER', worker: null, user: { id: 'user-2', name: null, handle: 'bo', urn: null }, agent: null, app: null },
  provenanceUser: null,
  createdAt: '2026-10-05T18:00:00.000Z',
  updatedAt: null,
  revSeq: 1,
  viewerIsAuthor: false,
  ...over,
});

const discussion: Discussion = {
  ok: true,
  threads: [{ root: comment(), replies: [], replyCount: 0, mine: { c1: false } }],
  total: 1,
  permissions: { canWrite: true, canManage: false },
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a node comment is authored text, rendered inert', () => {
  it('keeps the formatting and drops the form, the styling, the overlay and the id', async () => {
    const m = mountComponent(NodeDiscussion, { endpoint: '/app/memories/m/nodes/n/comments', shownRevision: 3, initial: discussion });
    try {
      await tick();
      const body = renderedBody(m.target);
      expect(inertProblems(body)).toEqual([]);
      expect(body.textContent).toContain('covering text');
      expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
    } finally {
      m.unmount();
    }
  });
});
