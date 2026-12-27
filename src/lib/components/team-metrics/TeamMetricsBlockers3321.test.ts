import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TeamMetricsPanel from './TeamMetricsPanel.svelte';
import type { MetricsCount, TeamMetrics, TeamMetricsView } from '$lib/team-metrics/types';

// amalit-portal#3321: blockers per started project with task links, last activity, and the projects not started.
// The null rule is the one the merged schema has: only `projects` and `projectsNotStarted` are null for a
// reader who may not read the tasks; a blocker list is never null, and a null lastActivityAt means no counted event.
const count = (total: number): MetricsCount => ({ total, ids: [], truncated: false, named: [] });
type Ref = NonNullable<NonNullable<TeamMetrics['projects']>['items'][number]['blockers']['entries'][number]['blocked']>;
const ref = (id: string, handle: string, name: string | null, assignee: string | null): Ref => ({
  id, handle, name, assignee: assignee ? { id: `u-${id}`, kind: 'WORKER', name: assignee, urn: null } : null,
});
const project = { handle: 'AT0.1', noProject: false, taskId: 'proj1', title: 'Metrics' };
const row = (o: { blockers?: Partial<TeamMetrics['projects'] & object> | unknown; lastActivityAt?: string | null; entries?: unknown[]; total?: number; truncated?: boolean } = {}) => ({
  project,
  children: [{ status: 'STARTED', tasks: count(1) }],
  blockers: { total: o.total ?? (o.entries?.length ?? 0), truncated: o.truncated ?? false, entries: (o.entries ?? []) as never },
  lastActivityAt: o.lastActivityAt === undefined ? null : o.lastActivityAt,
});
const base = (m: Partial<TeamMetrics> = {}): TeamMetrics => ({
  appId: 'app1', asOf: '2026-12-27T10:00:00Z', window: { since: '2026-12-20T00:00:00Z', until: '2026-12-27T00:00:00Z' },
  startedOwned: { all: count(0), ownersTruncated: false, byOwner: [] },
  projects: { truncated: false, items: [row()] },
  projectsNotStarted: { total: 0, truncated: false, items: [] },
  flow: { completed: count(0), started: count(0) },
  workers: { active: count(0), idle: count(0), overdue: count(0), inop: count(0) },
  ...m,
});
const html = (m: Partial<TeamMetrics>) => render(TeamMetricsPanel, { props: { view: { kind: 'ok', metrics: base(m) } as TeamMetricsView, appId: 'app1' } }).body;

describe('blockers of a started project', () => {
  const entries = [{ blocked: ref('tb1', 'AT0.5', 'Ship it', 'Ana'), blocker: ref('tk1', 'AT0.9', 'Fix CI', 'Bo') }];

  it('each task of a blocker entry links to its task page, with its assignee', () => {
    const h = html({ projects: { truncated: false, items: [row({ entries })] } });
    expect(h).toContain('href="/app/apps/app1/tasks/tb1"');
    expect(h).toContain('href="/app/apps/app1/tasks/tk1"');
    expect(h).toContain('Ship it');
    expect(h).toContain('Fix CI');
    expect(h).toContain('Ana');
    expect(h).toContain('Bo');
  });

  it('a task without a readable name shows its handle, still linked, and one without an assignee says unassigned', () => {
    const h = html({ projects: { truncated: false, items: [row({ entries: [{ blocked: ref('tb2', 'AT0.6', null, null), blocker: ref('tk2', 'AT0.10', null, 'Bo') }] })] } });
    expect(h).toMatch(/<a [^>]*href="\/app\/apps\/app1\/tasks\/tb2"[^>]*>[^<]*AT0\.6/);
    expect(h).toMatch(/<a [^>]*href="\/app\/apps\/app1\/tasks\/tk2"[^>]*>[^<]*AT0\.10/);
    expect(h).toContain('unassigned');
    expect(h).not.toContain('Not visible to you');
  });

  it('a project with no blockers says so, and never says not visible', () => {
    const h = html({});
    expect(h).toContain('metrics-no-blockers');
    expect(h).toContain('No blockers');
    expect(h).not.toContain('Not visible to you');
  });

  it('a cut list says N of the exact total, counted in blockers and not tasks', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ blocked: ref(`b${i}`, `AT0.b${i}`, null, null), blocker: ref(`k${i}`, `AT0.k${i}`, null, null) }));
    const h = html({ projects: { truncated: false, items: [row({ entries: many, total: 450, truncated: true })] } });
    expect(h).toContain('metrics-blockers-truncated');
    expect(h).toContain('200 of 450 blockers');
    expect(h).not.toMatch(/450 blocked tasks/);
  });

  it('an uncut list does not claim to be cut', () => {
    const h = html({ projects: { truncated: false, items: [row({ entries })] } });
    expect(h).not.toContain('metrics-blockers-truncated');
  });
});

describe('last activity of a started project', () => {
  it('shows the server instant in UTC', () => {
    const h = html({ projects: { truncated: false, items: [row({ lastActivityAt: '2026-12-26T08:30:00Z' })] } });
    expect(h).toContain('metrics-last-activity');
    expect(h).toContain('Dec 26, 2026');
    expect(h).toContain('UTC');
  });

  it('null says there is no activity, shows no time, and is never not visible', () => {
    const h = html({});
    expect(h).toContain('No activity');
    expect(h).not.toContain('Not visible to you');
  });

  it('the help does not promise any change', () => {
    const h = html({});
    expect(h).not.toMatch(/any change/i);
    expect(h).toMatch(/edits, warnings and alarms/i);
  });
});

describe('projects not started', () => {
  const item = (handle: string, ageSeconds: number, createdAt = '2026-01-01T00:00:00Z') => ({ project: { handle, noProject: false, taskId: `id-${handle}`, title: `Title ${handle}` }, createdAt, ageSeconds });

  it('null reads Not visible to you, and is its own section', () => {
    const h = html({ projectsNotStarted: null });
    expect(h).toContain('metrics-notstarted-null');
    expect(h.match(/Not visible to you/g)?.length).toBe(1);
  });

  it('a roster-only reader gets four not-visible panels: tasks, projects, not started and flow', () => {
    const h = html({ startedOwned: null, projects: null, projectsNotStarted: null, flow: null });
    expect(h.match(/Not visible to you/g)?.length).toBe(4);
  });

  it('no items reads as none, not as not visible', () => {
    const h = html({});
    expect(h).toContain('metrics-notstarted-empty');
    expect(h).not.toContain('Not visible to you');
  });

  it('lists each project apart from the started ones, linked, with the server age and never one recomputed from createdAt', () => {
    // createdAt is 360 days before asOf, but the server says 3 days: the page shows the server's.
    const h = html({ projectsNotStarted: { total: 1, truncated: false, items: [item('AT0.7', 3 * 86400)] } });
    expect(h).toContain('metrics-notstarted-row');
    expect(h).toContain('href="/app/apps/app1/tasks/id-AT0.7"');
    expect(h).toContain('3 days');
    expect(h).not.toMatch(/36\d days/);
  });

  it('a cut list says N of the exact total', () => {
    const items = Array.from({ length: 200 }, (_, i) => item(`AT0.${i}`, 60));
    const h = html({ projectsNotStarted: { total: 450, truncated: true, items } });
    expect(h).toContain('metrics-notstarted-truncated');
    expect(h).toContain('200 of 450');
  });
});
