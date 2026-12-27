import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import AgentChat from './AgentChat.svelte';

// portal#176 (QAHT = b): the send posts text only (`sendChatMessage` takes no attachment), so the chat composer
// must offer no way to attach a file, and no chip can sit clipped to the input after a send.
const loc = 'chats:mine';
const chat = { id: 'c1', loc, title: 'Personal', conversationName: null, stageName: null,
  messageCount: 0, createdAt: '', lastMessageAt: null, scope: 'private', createdBy: null };
function stub() {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.includes('/list')) return new Response(JSON.stringify({ chats: [chat] }));
    if (path.includes('/resume')) return new Response(JSON.stringify({ chat, messages: [] }));
    throw new Error(`Unexpected fetch: ${path}`);
  }));
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('portal#176: the chat composer does not imply a file is sent', () => {
  it('offers no attach control and no file input, even when a memory could take the upload', async () => {
    stub();
    window.history.replaceState({}, '', `/app/apps/app?tab=chats&chat=agent+chat&agentChat=${encodeURIComponent(loc)}`);
    // uploadMemoryId was the prop that switched the control on; the cast keeps this pin valid after the prop is gone.
    const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app', uploadMemoryId: 'memory-1' } as never);
    await vi.waitFor(() => expect(document.body.textContent).toContain('Personal'));
    await tick(6);
    expect(document.querySelector('[aria-label="Attach a file"]')).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(document.querySelector('[aria-label="Remove attachment"]')).toBeNull();
    m.unmount();
  });
});
