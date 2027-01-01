/**
 * portal#3751, UX seat (Uma): a picker label carries no parenthesised instruction (UI ground rule 5); the instruction is helper text,
 * shown once, under the field, when the author has picked a starter and still has the value's name to type. One word for the person.
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import VariablePicker from './VariablePicker.svelte';
import { KNOWN_VARIABLES, VALUE_WORD_SCOPES } from './known-variables';
import { entryConditionScopeMessage } from '$lib/flow/conversation-entry-condition-form';

const html = (value: string) => render(VariablePicker, { props: { value } }).body;

describe('the value-word starters', () => {
  it('carry no parenthesised instruction in their labels', () => {
    for (const scope of VALUE_WORD_SCOPES) {
      const label = KNOWN_VARIABLES.find((v) => v.path === `${scope}.`)!.label;
      expect(label, scope).not.toMatch(/[()]/);
    }
  });

  it('say user, as the start-condition refusal does', () => {
    expect(KNOWN_VARIABLES.find((v) => v.path === 'user.')!.label).toMatch(/\buser\b/);
    expect(entryConditionScopeMessage()).toMatch(/\buser\b/);
  });

  it('tell the author what to do once, as helper text, when a starter is picked', () => {
    expect(html('app.')).toContain('Type the value’s name after the dot.');
    expect(html('user.')).toContain('Type the value’s name after the dot.');
  });

  it('show no such helper for a finished path or an older variable', () => {
    expect(html('user.weight')).not.toContain('after the dot');
    expect(html('chat.stage')).not.toContain('after the dot');
    expect(html('')).not.toContain('after the dot');
  });
});

describe('the start-condition refusal tells the reader what to do', () => {
  it('names the way out as well as the reason', () => {
    expect(entryConditionScopeMessage()).toMatch(/use one of (the|those)|instead/i);
  });
});
