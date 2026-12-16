// portal#3407: mounts the real Waiting on me page in the app shell's own row and content classes, for
// scripts/test-waiting-on-me-layout.mjs. Synthetic rows only; one title is long enough to need several lines.
import { mount } from 'svelte';
import Page from '../../../routes/app/questions/+page.svelte';
import { APP_SHELL_ROW, APP_SHELL_CONTENT } from '$lib/layout/app-shell';

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const row = (n: number, title: string) => ({
  id: `q${n}`, urn: `hrn:node:acme.com:m:q${n}`, portalUrl: `https://hadronmemory.com/app/u/hrn:node:acme.com:m:q${n}`, code: `Q${n}`, title,
  background: null, whyNow: null, priority: 'URGENT', tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 3,
  viewerIsDecider: true, viewerMayAnswer: true, neededBy: '2026-12-20T10:00:00Z', defaultAction: null, askedAt: '2026-12-10T10:00:00Z', answeredAt: null,
  options: ['A', 'B'].map((key) => ({ key, label: `Option ${key}`, whyChoose: null, whyNot: null, risks: null })),
  recommendation: { key: 'B', reason: 'cheapest', by: null }, noRecommendationReason: null, answer: null, answers: [],
  blocks: [], sources: [], specsTouched: [], specsMustChange: [], deciders: [person('u1', 'Ada'), person('u2', 'Bob')], assignee: null, effectiveAssignee: null,
  askedBy: { user: null, worker: { id: 'w1', handle: 'beryl', name: 'Beryl' }, app: null }, withdrawn: null,
  viewerId: 'u1', impersonating: false, appId: 'a1', app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team' },
});
const TITLES = [
  'Ship the migration?',
  'Should the release wait for the migration to finish on every region before we announce it to the customers who asked?',
  'Supercalifragilisticexpialidocious-unbroken-title-without-any-spaces-that-keeps-going',
];

export function mountWaiting(target: HTMLElement) {
  const shell = document.createElement('div');
  shell.className = APP_SHELL_ROW;
  const content = document.createElement('div');
  content.className = APP_SHELL_CONTENT;
  shell.append(content);
  target.append(shell);
  const items = TITLES.map((t, i) => row(i + 1, t));
  return mount(Page as never, { target: content, props: { data: { waiting: { kind: 'ok', items, total: items.length }, impersonating: null }, form: null } as never });
}
