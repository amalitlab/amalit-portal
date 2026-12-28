/**
 * portal#3727: a comment is kept in the memory of the node it is on, so it reads THAT memory's switch for authored remote images. The
 * component is told the answer (`images`) by the page that read it; told nothing, or anything but exactly true, it shows the text
 * written and makes no request.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import type { Comment, Discussion } from '$lib/comments';
import NodeDiscussion from './NodeDiscussion.svelte';

const REMOTE = 'https://tracker.example/beacon.png?who=reader';
const RAW = 'https://tracker.example/raw.gif';
const BODY = `see ![remote](${REMOTE}) and <img src="${RAW}" alt="raw"> and ![stored](/api/assets/abc/content) done`;

const comment = (over: Partial<Comment> = {}): Comment => ({
  id: 'c1', urn: 'hrn:node:acme.com:specs:comments:c1',
  target: { id: 'node-1', urn: 'hrn:node:acme.com:specs:a', name: 'A', nodeType: 'info', revSeq: 3 },
  threadRootId: null, isTopLevel: true, anchorRevision: 3, anchorApprovalHash: 'a'.repeat(64), anchorIsCurrent: true, quote: null,
  body: BODY, state: 'OPEN', deleted: false, deletedAt: null, deletedBy: null, editedAt: null, editedBy: null, resolvedAt: null, resolvedBy: null,
  author: { kind: 'USER', worker: null, user: { id: 'user-2', name: null, handle: 'bo', urn: null }, agent: null, app: null },
  provenanceUser: null, createdAt: '2026-10-05T18:00:00.000Z', updatedAt: null, revSeq: 1, viewerIsAuthor: false,
  ...over,
});
const discussion: Discussion = {
  ok: true,
  threads: [{ root: comment(), replies: [comment({ id: 'c2', urn: 'hrn:node:acme.com:specs:comments:c2', isTopLevel: false, threadRootId: 'c1', body: `reply ![r](${REMOTE})` })], replyCount: 1, mine: { c1: false, c2: false } }],
  total: 2,
  permissions: { canWrite: true, canManage: false },
};
const requests = (t: HTMLElement) => [...t.querySelectorAll('img, [src], [srcset]')].map((e) => e.outerHTML).filter((h) => h.includes('tracker.example') || h.includes('/api/assets/'));

const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); document.body.innerHTML = ''; });
async function mountWith(extra: Record<string, unknown>) {
  const m = mountComponent(NodeDiscussion, { endpoint: '/app/memories/m/nodes/n/comments', shownRevision: 3, initial: discussion, ...extra } as never);
  mounted.push(m);
  await tick();
  return m.target;
}

describe('a node comment follows the memory switch (#3727)', () => {
  it.each([
    ['told nothing', {}],
    ['told off', { images: false }],
    ['told something that is not exactly true', { images: 'true' }],
    ['told a number', { images: 1 }],
  ])('%s: no request, every image is the text written, in the comment and in its reply', async (_n, extra) => {
    const target = await mountWith(extra);
    expect(requests(target)).toEqual([]);
    expect(target.textContent).toContain(`![remote](${REMOTE})`);
    expect(target.textContent).toContain(`<img src="${RAW}"`);
    expect(target.textContent).toContain('![stored](/api/assets/abc/content)');
    expect(target.textContent).toContain(`reply ![r](${REMOTE})`);
  });

  it('told on: the images render', async () => {
    const target = await mountWith({ images: true });
    const srcs = [...target.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toEqual(expect.arrayContaining([REMOTE, RAW, '/api/assets/abc/content']));
  });
});
