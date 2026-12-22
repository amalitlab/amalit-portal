import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { postTeamChatMessageSchema } from '$lib/forms/team-chat-message-schema';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import type { TeamChatMessage } from '$lib/types';
import TeamChatThread from './TeamChatThread.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const message: TeamChatMessage = {
  nodeId: 'm1', seq: 1, body: AUTHORED_MARKDOWN, at: '2026-09-24T12:00:00.000Z', authorUserId: 'u1', authorWorkerId: null,
  authorName: 'holger', sessionId: null, replyToSeq: null, mentions: [], urn: null, teamTags: null,
};

describe('a team chat message is authored text, rendered inert', () => {
  it('keeps the formatting and drops the form, the styling, the overlay and the id', async () => {
    setStubPage('https://example.test/app/apps/a1', { appId: 'a1' });
    const postForm = await superValidate(zod4(postTeamChatMessageSchema), { errors: false });
    const m = mountComponent(TeamChatThread as never, { messages: [message], total: 1, postForm, workerUrns: null } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    const body = renderedBody(m.target);
    expect(inertProblems(body)).toEqual([]);
    expect(body.textContent).toContain('covering text');
    expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
  });
});
