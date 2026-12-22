import { afterEach, expect, it, vi } from 'vitest';
import { startNewChat } from '$lib/test/startNewChat';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import AgentChat from './AgentChat.svelte';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('an agent chat message is authored text, rendered inert', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input).replace(/\?.*/, '');
    if (url.includes('/api/agent-chat/list')) return json({ chats: [] });
    if (url.includes('/api/agent-chat/start')) {
      return json({ chatId: 'chats:c1', conversationName: 'c', stageName: 's', welcomeMessage: AUTHORED_MARKDOWN, welcomeError: null, scope: 'private' });
    }
    return json({ messages: [], hasOlder: false });
  }));
  const m = mountComponent(AgentChat, { agentId: 'a1', appId: 'app-1' } as never);
  try {
    await tick(4);
    startNewChat();
    const body = await vi.waitFor(() => renderedBody(m.target), { timeout: 4000, interval: 25 });
    expect(inertProblems(body)).toEqual([]);
    expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
  } finally { m.unmount(); }
});
