import { afterEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import PersonaScript from './PersonaScript.svelte';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('a scripted persona turn is authored text, rendered inert', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({
      chatId: 'c1', personaName: 'P', pass: true, issues: [], stageTransitions: [], conversationsVisited: [],
      totalTurns: 1, endedAtStep: null, skippedMessages: 0,
      turns: [{ step: 1, role: 'assistant', message: AUTHORED_MARKDOWN }],
    }),
  })));
  const m = mountComponent(PersonaScript, { agentId: 'agent-1', appId: 'app-1' } as never);
  try {
    [...m.target.querySelectorAll('button')].find((b) => b.textContent?.includes('Scripted persona'))!.click();
    flushSync();
    for (const [id, value] of [['ps-persona', 'Ada'], ['ps-opening', 'Hello']]) {
      const el = m.target.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    flushSync();
    m.target.querySelector('form')!.requestSubmit();
    await tick(8);
    flushSync();
    const body = renderedBody(m.target);
    expect(inertProblems(body)).toEqual([]);
    expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
  } finally { m.unmount(); }
});
