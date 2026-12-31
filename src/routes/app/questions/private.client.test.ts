/** portal#3765: on "Waiting on me" a private question carries a Private marker beside who asked it. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const row = (over: Record<string, unknown> = {}) => ({
  id: 'q1', urn: 'hrn:node:acme.com:m:q1', portalUrl: 'https://us.amalit.ai/app/u/hrn:node:acme.com:m:q1', code: 'Q1', title: 'Should Dana know?',
  background: null, whyNow: null, priority: null, tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 3, private: false,
  viewerIsDecider: true, viewerMayAnswer: true, neededBy: null, defaultAction: null, askedAt: '2026-12-10T10:00:00Z', answeredAt: null,
  options: [], recommendation: null, noRecommendationReason: null, answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  deciders: [{ id: 'u1', name: 'Ada', handle: 'ada' }], assignee: null, effectiveAssignee: null,
  askedBy: { user: null, worker: { id: 'w1', handle: 'beryl', name: 'Beryl' }, app: null }, withdrawn: null,
  viewerId: 'u1', impersonating: false, appId: 'a1', app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team' }, ...over,
});
const mount = async (items: unknown[]) => {
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data: { waiting: { kind: 'ok', items, total: items.length }, impersonating: null }, form: null }) as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
};

describe('Private on Waiting on me (#3765)', () => {
  it('marks a private question, and only that one, and still names who asked', async () => {
    const m = await mount([row({ id: 'q1', private: true }), row({ id: 'q2', title: 'Ordinary' })]);
    const [a, b] = [...m.target.querySelectorAll('tbody tr')];
    expect(a.querySelector('[data-testid=waiting-private]')).not.toBeNull();
    expect(a.textContent).toContain('Beryl');
    expect(b.querySelector('[data-testid=waiting-private]')).toBeNull();
  });

  it('carries the marker into the opened card', async () => {
    const m = await mount([row({ private: true })]);
    m.target.querySelector<HTMLButtonElement>('button[data-testid=waiting-answer]')!.click();
    await tick(4);
    expect(m.target.querySelector('[data-testid=waiting-panel] [data-testid=question-private]')).not.toBeNull();
  });
});
