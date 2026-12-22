import { describe, expect, it, vi } from 'vitest';
import { writable } from 'svelte/store';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';

vi.mock('sveltekit-superforms', () => ({
  superForm: (initial: { data: unknown }) => ({
    form: writable(initial.data), errors: writable({}), message: writable(null), submitting: writable(false),
    enhance: () => ({ destroy() {} }),
  }),
}));
vi.mock('sveltekit-superforms/adapters', async (orig) => ({ ...(await orig<Record<string, unknown>>()), zod4Client: () => ({}) }));

import ChatThread from './ChatThread.svelte';

const base = { basePath: '/app/memories/m', memoryUrn: null, sendForm: { data: { _kind: 'sendChatMessage', content: '' } } as never };

describe('a memory chat message is authored text, rendered inert', () => {
  it('keeps the formatting and drops the form, the styling, the overlay and the id', async () => {
    const m = mountComponent(ChatThread, {
      ...base,
      messages: [{ id: 'a', author: 'ada', content: AUTHORED_MARKDOWN, createdAt: '2026-08-14T09:00:00Z', nodeData: { loc: 'c:messages:1' } }],
    } as never);
    try {
      await tick();
      const body = renderedBody(m.target);
      expect(inertProblems(body)).toEqual([]);
      expect(body.textContent).toContain('covering text');
      expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
      expect(body.querySelector('code')?.textContent).toBe('code');
    } finally {
      m.unmount();
    }
  });
});
