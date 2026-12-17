/**
 * portal#3335 — the personal-data access section, mounted: who gets an editor, what a refusal does to the
 * person's edits, and who is offered the door to the record.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { beginEnhanced } from '$lib/test/stubs/app-forms';
import AppPiiAccess from './AppPiiAccess.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });

const ok = <T,>(value: T) => ({ kind: 'ok' as const, value });
function panel(over: Record<string, unknown> = {}) {
  return {
    list: ok({ revision: 2, entries: [{ kind: 'PATH', pattern: '**/*.csv' }, { kind: 'TOOL', pattern: 'Read' }] }),
    reviewers: ok([{ userId: 'u1', name: 'Ada' }]),
    manages: 'yes', recordReadable: true, impersonating: null, ...over,
  };
}
function mountIt(p: unknown) {
  const m = mountComponent(AppPiiAccess as never, { appId: 'app-1', panel: p });
  mounted.push(m as never);
  flushSync();
  return m.target;
}
const forms = (t: HTMLElement) => [...t.querySelectorAll('form')];
const say = (t: HTMLElement, id: string) => t.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() ?? '';

describe('who gets what', () => {
  it('#3408: a reviewer with a null name shows the id in the row and in the Remove button name', () => {
    const t = mountIt(panel({ reviewers: ok([{ userId: 'u7', name: null }]) }));
    const li = t.querySelector('input[name="userRef"]')!.closest('li')!;
    expect(li.querySelector('p')!.textContent!.trim()).toBe('u7');
    expect(li.querySelector('button')!.getAttribute('aria-label')).toBe('Remove u7');
  });
  it('#3408 QA, #3423: a long id in the reviewer row wraps, and an ordinary name keeps its words whole', () => {
    const t = mountIt(panel({ reviewers: ok([{ userId: 'u'.repeat(40), name: null }]) }));
    const p = t.querySelector('input[name="userRef"]')!.closest('li')!.querySelector('p')!;
    expect(p.classList.contains('break-words')).toBe(true);
    expect(p.classList.contains('break-all')).toBe(false);
    // break-words only holds inside the flex row while the name's column may shrink.
    expect(p.parentElement!.classList.contains('min-w-0')).toBe(true);
  });
  it('a manager gets both blocks, each its own form, with the helper sentences', () => {
    const t = mountIt(panel());
    expect(forms(t).map((f) => f.getAttribute('action'))).toEqual([
      '/app/apps/app-1?tab=settings&section=pii-access&/setPiiAccessList',
      '/app/apps/app-1?tab=settings&section=pii-access&/setSecurityReviewers',
    ]);
    const text = t.textContent!;
    expect(text).toContain('Saving replaces the whole list.');
    expect(text).toContain('A list can be shortened but never emptied.');
    expect(text).toContain('Each save is a row of the access record');
    expect(text).toContain('Saving replaces all reviewers. Saving none names nobody.');
    expect(text).toContain("A reviewer is a member of the App's organization or, for an App a person owns, its owner or a member of the App.");
    expect(say(t, 'pii-count')).toBe('2 of 200');
    // Every control is told apart by its row, and the two Save buttons by their form.
    expect([...t.querySelectorAll('select[name="kind"]')].map((e) => e.getAttribute('aria-label'))).toEqual(['Kind, entry 1', 'Kind, entry 2']);
    expect([...t.querySelectorAll('input[name="pattern"]')].map((e) => e.getAttribute('aria-label'))).toEqual(['Pattern, entry 1', 'Pattern, entry 2']);
    expect([...t.querySelectorAll('form li button')].map((e) => e.getAttribute('aria-label')).filter((n) => /entry|Ada/.test(n ?? ''))).toEqual(['Remove entry 1', 'Remove entry 2', 'Remove Ada']);
    expect(forms(t).map((f) => document.getElementById(f.getAttribute('aria-labelledby')!)!.textContent)).toEqual(['Access list', 'Security reviewers']);
    expect([...t.querySelectorAll<HTMLInputElement>('input[name="pattern"]')].map((i) => i.value)).toEqual(['**/*.csv', 'Read']);
    expect(t.querySelector('input[name="userRef"]')).toHaveProperty('value', 'u1');
  });
  it('a reader who does not manage sees the list read-only and no reviewers block', () => {
    const t = mountIt(panel({ manages: 'no', reviewers: null }));
    expect(forms(t)).toHaveLength(0);
    expect(t.querySelector('[data-testid="pii-reviewers-block"]')).toBeNull();
    expect(t.textContent).toContain('**/*.csv');
  });
  it('a manager acting as someone else gets no editor', () => {
    expect(forms(mountIt(panel({ impersonating: 'Ada' })))).toHaveLength(0);
  });
  it('the door to the record shows only when the server will read it to this person', () => {
    expect(mountIt(panel()).querySelector('[data-testid="pii-record-link"]')?.getAttribute('href')).toBe('/app/apps/app-1/personal-data-record');
    expect(mountIt(panel({ manages: 'no', reviewers: null, recordReadable: false })).querySelector('[data-testid="pii-record-link"]')).toBeNull();
  });
  it('a person the server does not admit sees one plain line and nothing else', () => {
    const t = mountIt(panel({ list: { kind: 'not-found' }, reviewers: null, manages: 'no', recordReadable: false }));
    expect(say(t, 'pii-not-shown')).toBe('Not shown to you.');
    expect(forms(t)).toHaveLength(0);
  });
  it('an App with no list says nothing is recorded until one is set', () => {
    const t = mountIt(panel({ list: ok({ revision: 0, entries: [] }) }));
    expect(say(t, 'pii-list-unset')).toContain('nothing is recorded until one is set');
  });
});

describe('the list form', () => {
  it('the last entry cannot be removed, and a blank list cannot be saved', () => {
    const t = mountIt(panel({ list: ok({ revision: 1, entries: [{ kind: 'TOOL', pattern: 'Read' }] }) }));
    const remove = t.querySelector<HTMLButtonElement>('form li button')!;
    expect(remove.disabled).toBe(true);
    const input = t.querySelector<HTMLInputElement>('input[name="pattern"]')!;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(forms(t)[0].querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    expect(say(t, 'pii-save-why')).toBe('Add at least one entry to save.');
    expect(forms(t)[0].querySelector('button[type="submit"]')!.getAttribute('aria-describedby')).toBe('pii-save-why');
  });
  it('the browser never cuts a pattern: no maxlength, which counts UTF-16 units and drops the rest silently', () => {
    const t = mountIt(panel());
    expect([...t.querySelectorAll('input[name="pattern"]')].map((i) => i.getAttribute('maxlength'))).toEqual([null, null]);
  });
  it('a refusal is said beside the list and the person\'s edits stay in the form', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    const t = mountIt(panel());
    const input = t.querySelectorAll<HTMLInputElement>('input[name="pattern"]')[0];
    input.value = 'secrets/**';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const deliver = await beginEnhanced(forms(t)[0]);
    await deliver({ type: 'failure', status: 400, data: { piiAccess: { block: 'list', ok: false, code: 'PII_ACCESS_PATTERN_INVALID', message: 'One of the patterns is not valid.' } } });
    await tick();
    expect(say(t, 'pii-list-say')).toBe('One of the patterns is not valid.');
    expect(t.querySelectorAll<HTMLInputElement>('input[name="pattern"]')[0].value).toBe('secrets/**');
  });
  it('the refusal of one block is not said beside the other', async () => {
    const t = mountIt(panel());
    const deliver = await beginEnhanced(forms(t)[1]);
    await deliver({ type: 'failure', status: 400, data: { piiAccess: { block: 'reviewers', ok: false, code: 'SECURITY_REVIEWER_NOT_ELIGIBLE', message: 'Someone chosen cannot be a security reviewer.' } } });
    await tick();
    expect(say(t, 'pii-reviewers-say')).toContain('cannot be a security reviewer');
    expect(say(t, 'pii-list-say')).toBe('');
  });
  it('saving the reviewers does not discard unsaved edits to the list', async () => {
    const m = mountComponent(AppPiiAccess as never, { appId: 'app-1', panel: panel() });
    mounted.push(m as never);
    flushSync();
    const t = m.target;
    const input = t.querySelectorAll<HTMLInputElement>('input[name="pattern"]')[0];
    input.value = 'unsaved/**';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    // The reviewers save succeeds; the section re-reads and hands over a fresh panel with the same list.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ piiAccessPanel: panel({ reviewers: ok([{ userId: 'u1', name: 'Ada' }]) }) }) })));
    const deliver = await beginEnhanced(forms(t)[1]);
    await deliver({ type: 'success', status: 200, data: { piiAccess: { block: 'reviewers', ok: true, message: 'Reviewers saved.' } } });
    await tick();
    await vi.waitFor(() => expect(say(t, 'pii-reviewers-say')).toBe('Reviewers saved.'));
    expect(t.querySelectorAll<HTMLInputElement>('input[name="pattern"]')[0].value).toBe('unsaved/**');
  });
  it('a save in flight keeps its button focusable (aria-disabled, not disabled), and a second press is dropped', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    const t = mountIt(panel());
    const save = forms(t)[1].querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const deliver = await beginEnhanced(forms(t)[1]);
    flushSync();
    expect(save.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    let cancelled = false;
    await beginEnhanced(forms(t)[1], { onCancel: () => { cancelled = true; } }).catch(() => {});
    expect(cancelled).toBe(true);
    await deliver({ type: 'success', status: 200, data: { piiAccess: { block: 'reviewers', ok: true, message: 'Reviewers saved.' } } });
    flushSync();
    expect(save.getAttribute('aria-disabled')).toBe('false');
  });
});
