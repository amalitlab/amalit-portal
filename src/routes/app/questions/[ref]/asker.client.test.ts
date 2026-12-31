/** portal#3765: the asker's page renders a private question as private, with amend and withdraw only before an answer. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const q = (over: Record<string, unknown> = {}) => ({
  id: 'q1', urn: 'hrn:node:acme.com:m:q1', portalUrl: null, code: 'Q7', title: 'Should I tell Dana?', background: 'Details', whyNow: null, priority: null,
  tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 2, private: true, viewerIsDecider: false, viewerMayAnswer: false,
  neededBy: null, defaultAction: null, askedAt: '2026-12-10T10:00:00Z', answeredAt: null,
  options: [{ key: 'A', label: 'Yes', whyChoose: null, whyNot: null, risks: null }], recommendation: null, noRecommendationReason: null, answer: null, answers: [],
  blocks: [], sources: [], specsTouched: [], specsMustChange: [], deciders: [person('u2', 'Dana')], assignee: person('u2', 'Dana'), effectiveAssignee: person('u2', 'Dana'),
  askedBy: { user: person('u1', 'Ada'), worker: null, app: null }, withdrawn: null, viewerId: 'u1', impersonating: false, ...over,
});
const mount = async (question: unknown, over: Record<string, unknown> = {}) => {
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data: { question, failed: false, impersonating: null, ...over }, form: null }) as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
};
const text = (m: Mounted<any>) => m.target.textContent!.replace(/\s+/g, ' ');

describe('the asker’s page', () => {
  it('says it is private, who it was asked of, and shows the question', async () => {
    const m = await mount(q());
    expect(m.target.querySelector('[data-testid=question-private]')).not.toBeNull();
    expect(text(m)).toContain('Private');
    expect(text(m)).toContain('Dana');
    expect(text(m)).toContain('Should I tell Dana?');
  });

  it('offers no answer control: no option buttons, no answer form (condition 2)', async () => {
    const m = await mount(q());
    expect(m.target.querySelector('[data-testid=question-text-form]')).toBeNull();
    expect(m.target.querySelector('form[action="?/answerQuestion"]')).toBeNull();
    expect(m.target.querySelector('[data-testid=question-undo-form]')).toBeNull();
  });

  it('offers amend and withdraw while it has no answer, posting the question’s id', async () => {
    const m = await mount(q());
    expect(m.target.querySelector('form[action="?/amendQuestion"]')).not.toBeNull();
    expect(m.target.querySelector('form[action="?/withdrawQuestion"]')).not.toBeNull();
    expect(m.target.querySelector<HTMLInputElement>('form[action="?/withdrawQuestion"] input[name=ref]')!.value).toBe('q1');
    expect(m.target.querySelector<HTMLInputElement>('form[action="?/amendQuestion"] input[name=revision]')!.value).toBe('2');
  });

  it('offers neither once it has an answer, and says why in words', async () => {
    const m = await mount(q({ answered: true, state: 'DECIDED', answer: { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-12-11T10:00:00Z', via: 'PORTAL', by: person('u2', 'Dana') } }));
    expect(m.target.querySelector('form[action="?/amendQuestion"]')).toBeNull();
    expect(m.target.querySelector('form[action="?/withdrawQuestion"]')).toBeNull();
    expect(text(m)).toMatch(/answered|can no longer/i);
  });

  it('offers neither on a withdrawn question', async () => {
    const m = await mount(q({ state: 'WITHDRAWN', withdrawn: { at: '2026-12-11T10:00:00Z', reason: 'done' } }));
    expect(m.target.querySelector('form[action="?/amendQuestion"]')).toBeNull();
    expect(m.target.querySelector('form[action="?/withdrawQuestion"]')).toBeNull();
  });

  it('a failed read is said, not shown as a missing question', async () => {
    const m = await mount(null, { failed: true });
    expect(m.target.querySelector('[role=alert]')).not.toBeNull();
    expect(text(m)).toMatch(/couldn’t load|could not load/i);
  });

  it('offers Change only to the asker: a decider who opens the page is not offered it (LOCAL, BLIND P2)', async () => {
    const m = await mount(q({ viewerIsDecider: true, viewerMayAnswer: true }));
    expect(m.target.querySelector('form[action="?/amendQuestion"]')).toBeNull();
  });

  it('is for a private question: an ordinary one gets no Change form here', async () => {
    const m = await mount(q({ private: false }));
    expect(m.target.querySelector('form[action="?/amendQuestion"]')).toBeNull();
  });

  it('says it is settled only when it was answered, not for any other state that is not open (BLIND P2)', async () => {
    const m = await mount(q({ state: 'STALE', answered: false }));
    expect(m.target.querySelector('[data-testid=question-settled]')).toBeNull();
  });

  it('says in one line who can read it (UX P3)', async () => {
    const m = await mount(q());
    expect(m.target.querySelector('[data-testid=question-private-note]')!.textContent).toMatch(/only you and dana can read/i);
  });

  it('has a way back to Waiting on me, and the failed-read text is plain (UX P3)', async () => {
    const m = await mount(q());
    expect(m.target.querySelector('a[href="/app/questions"]')).not.toBeNull();
    const f = await mount(null, { failed: true });
    expect(text(f)).not.toMatch(/loading failure|missing question/i);
  });
});
