/**
 * portal#3756 (amalit-server#9655): "Waiting on me" shows the narrower awaiting-me list, so a question assigned to someone else
 * is counted, with a link, instead of vanishing; the link lists those questions.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const row = (over: Record<string, unknown> = {}) => ({
  id: 'q1', urn: 'hrn:node:acme.com:m:q1', portalUrl: 'https://us.amalit.ai/app/u/hrn:node:acme.com:m:q1', code: 'Q1', title: 'Ship the migration?',
  background: null, whyNow: null, priority: 'URGENT', tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 3,
  viewerIsDecider: true, viewerMayAnswer: true, neededBy: null, defaultAction: null, askedAt: '2026-12-10T10:00:00Z', answeredAt: null,
  options: [], recommendation: null, noRecommendationReason: null, answer: null, answers: [],
  blocks: [], sources: [], specsTouched: [], specsMustChange: [], deciders: [person('u1', 'Ada')], assignee: null, effectiveAssignee: null,
  askedBy: { user: null, worker: { id: 'w1', handle: 'beryl', name: 'Beryl' }, app: null }, withdrawn: null,
  viewerId: 'u1', impersonating: false, appId: 'a1', app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team' },
  ...over,
});
const ok = (items: unknown[], assignedToOthers = 0, total = items.length) => ({ kind: 'ok', items, total, assignedToOthers });
const mount = async (waiting: unknown, others = false) => {
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data: { waiting, others, impersonating: null }, form: null }) as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
};
const text = (m: Mounted<any>) => m.target.textContent!.replace(/\s+/g, ' ');
const linkTo = (m: Mounted<any>, href: string) => m.target.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);

describe('waiting on me: the questions assigned to someone else', () => {
  it('counts them with a link that lists them, in the status region', async () => {
    const m = await mount(ok([row()], 3));
    const a = linkTo(m, '/app/questions?others=1');
    expect(a?.textContent?.trim()).toBe('3 assigned to others');
    expect(a?.closest('[role=status]')).not.toBeNull();
  });
  it('says one in the singular, and many as "n assigned to others" (#3775)', async () => {
    const m = await mount(ok([row()], 1));
    expect(linkTo(m, '/app/questions?others=1')?.textContent?.trim()).toBe('1 assigned to someone else');
  });
  it('shows the link on an empty list too, so a question nobody answers does not vanish', async () => {
    const m = await mount(ok([], 2));
    expect(text(m)).toContain('Nothing is waiting on you.');
    expect(linkTo(m, '/app/questions?others=1')?.textContent).toContain('2 assigned to others');
  });
  it('shows no link when none is assigned to others, or the server sent no count', async () => {
    expect(linkTo(await mount(ok([row()], 0)), '/app/questions?others=1')).toBeNull();
    expect(linkTo(await mount({ kind: 'ok', items: [row()], total: 1 }), '/app/questions?others=1')).toBeNull();
  });
});

describe('the list of questions assigned to others', () => {
  const others = () => mount(ok([row({ effectiveAssignee: person('u9', 'Bob') })], 0, 1), true);
  it('has its own heading and a way back, and shows who each is assigned to', async () => {
    const m = await others();
    expect(m.target.querySelector('h1')!.textContent?.trim()).toBe('Assigned to others');
    expect(linkTo(m, '/app/questions')?.textContent?.trim()).toBe('Back to waiting on me');
    const heads = [...m.target.querySelectorAll('thead th')].map((th) => th.textContent!.replace(/[^\p{L} ]/gu, '').trim());
    expect(heads).toContain('Assigned to');
    expect(m.target.querySelector('tbody')!.textContent).toContain('Bob');
  });
  it('does not offer itself again, and the waiting list has no such column', async () => {
    const m = await others();
    expect(linkTo(m, '/app/questions?others=1')).toBeNull();
    const w = await mount(ok([row()], 2));
    expect([...w.target.querySelectorAll('thead th')].map((th) => th.textContent)).not.toContain('Assigned to');
  });
  it('a list emptied by answering says nothing else is assigned to others, not that nothing waits on you', async () => {
    const m = await mount({ kind: 'ok', items: [row({ effectiveAssignee: person('u9', 'Bob') })], total: 0, assignedToOthers: 0 }, true);
    expect(text(m)).toContain('Nothing else is assigned to others.');
    expect(text(m)).not.toContain('waiting on you');
  });
  it('an empty one says nothing is assigned to others', async () => {
    const m = await mount(ok([], 0, 0), true);
    expect(text(m)).toContain('Nothing is assigned to others.');
    expect(text(m)).not.toContain('Nothing is waiting on you.');
  });
});
