import { describe, expect, it } from 'vitest';
import type { ActionResult } from '@sveltejs/kit';
import { readStartResultForm } from './startResultForm';

describe('readStartResultForm', () => {
  it('reads the posted intent from a success that carries a form', () => {
    const r: ActionResult = { type: 'success', status: 200, data: { form: { data: { intent: 'clear' } } } };
    expect(readStartResultForm(r)).toEqual({ answered: true, intent: 'clear' });
  });

  it('counts a failure that carries a form as answered', () => {
    const r: ActionResult = { type: 'failure', status: 400, data: { form: { data: { intent: 'save' } } } };
    expect(readStartResultForm(r)).toEqual({ answered: true, intent: 'save' });
  });

  it('is answered with no intent when the form has no data', () => {
    const r: ActionResult = { type: 'success', status: 200, data: { form: {} } };
    expect(readStartResultForm(r)).toEqual({ answered: true, intent: undefined });
  });

  it('is not answered when a success carries no form', () => {
    expect(readStartResultForm({ type: 'success', status: 200 })).toEqual({ answered: false, intent: undefined });
    expect(readStartResultForm({ type: 'success', status: 200, data: {} })).toEqual({ answered: false, intent: undefined });
  });

  it('is not answered for an error or a redirect', () => {
    expect(readStartResultForm({ type: 'error', error: new Error('x') }).answered).toBe(false);
    expect(readStartResultForm({ type: 'redirect', status: 303, location: '/' }).answered).toBe(false);
  });

  it('ignores a non-string intent', () => {
    const r: ActionResult = { type: 'success', status: 200, data: { form: { data: { intent: 7 } } } };
    expect(readStartResultForm(r).intent).toBeUndefined();
  });
});
