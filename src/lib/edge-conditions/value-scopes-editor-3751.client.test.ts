/**
 * portal#3751, BLIND F1: the four value words through the edge-condition editor itself, not only the serializer. A stored condition on
 * each word opens in the builder as an ordinary clause (the word in the field, nothing marked unknown or invalid), and the builder's
 * output for it is the same condition. The edge editor has no client-side scope check, so this pins that nothing grows one.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import ConditionBuilder from './ConditionBuilder.svelte';
import { deserialize, serialize } from './serializer.js';
import { parseConditionField } from '$lib/flow/edge-form';
import { mountComponent } from '$lib/test/mountComponent';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe.each(['app.plan', 'task.source', 'channel.topic', 'user.weight', 'task.user.age', 'channel.user.age'])('the edge editor with a condition on %s', (path) => {
  const json = { '==': [{ var: path }, 'x'] };

  it('opens it as an ordinary clause: the word is in the field and nothing is marked unknown or invalid', () => {
    const back = deserialize(json);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const m = mountComponent(ConditionBuilder, { value: back.ui });
    cleanup = m.unmount;
    flushSync();
    const field = [...m.target.querySelectorAll('input[type="text"]')].map((i) => (i as HTMLInputElement).value);
    expect(field).toContain(path);
    expect(m.target.querySelector('[role="alert"]')).toBeNull();
    expect(m.target.textContent).not.toMatch(/unknown|not valid|isn.t valid|UNKNOWN_SCOPE|not available/i);
  });

  it('hands the form the same condition back: the hidden field the action reads parses to it', () => {
    const back = deserialize(json);
    expect(back.ok && parseConditionField(JSON.stringify(serialize(back.ui)))).toEqual({ ok: true, value: json });
  });
});
