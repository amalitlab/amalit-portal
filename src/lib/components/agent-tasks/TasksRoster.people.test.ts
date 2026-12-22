import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TasksRoster from './TasksRoster.svelte';
import type { TeamRosterEntry, TeamRosterPerson } from '$lib/agent-tasks/types';

const person: TeamRosterPerson = {
  userId: 'u1', handle: 'ada', name: 'Ada Lovelace', formerMember: false, openTaskCount: 1, tasksTruncated: false,
  tasks: [{ id: 't1', handle: 'AT0.1.1', title: 'Fix the widget', status: 'STARTED', blocked: false, ageSeconds: 3_600, since: '2026-12-22T10:00:00Z' }],
};
const worker: TeamRosterEntry = {
  worker: { id: 'w1', kind: 'WORKER', name: 'Dara Workerson', urn: 'hrn:worker:acme.com:team:dara' },
  role: 'engineer', state: 'AVAILABLE', family: 'claude', freeFamilies: ['claude'], launchableFamilies: [], unavailableFamilies: [],
  unavailableReason: null, unavailableUntil: null, bound: true, liveSession: true, lastActiveAt: null, lastAssignedAt: null,
  reportsTo: null, reportsToRetired: false, startedTasks: [], pendingTasks: [], waitingOn: [], waitingSince: null, unreactedChildTask: null, alarms: [],
};
const page = (value: Record<string, unknown>) =>
  render(TasksRoster, { props: { roster: { kind: 'ok', value: { asOf: '2026-12-22T11:00:00Z', workers: [], ...value } }, refs: {}, basePath: '/app/apps/a1' } }).body;

/** portal#3594 (LOCAL F1): the People section is mounted on the Roster view, and only when the server answered. */
describe('the Roster view mounts the People section', () => {
  it('shows it under the workers when the server sent people', () => {
    const body = page({ people: [person], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('>People<');
    expect(body).toContain('Ada Lovelace');
  });

  it('shows it for an empty answer a reader may see', () => {
    expect(page({ people: [], peopleTotal: 0, peopleTruncated: false })).toContain('No one holds an open task.');
  });

  it('says nothing about people for a reader who may not read the tasks, or an answer without the field', () => {
    const shown = page({ people: [person], peopleTotal: 1, peopleTruncated: false }); // the channel is open
    expect(shown).toContain('>People<');
    expect(page({ people: [], peopleTotal: null, peopleTruncated: false })).not.toContain('>People<');
    expect(page({})).not.toContain('>People<');
  });
});

/** portal#3602 item 3: with a worker on the roster, the People section sits under the worker grid and the worker row is unchanged. */
describe('the People section sits under the worker grid', () => {
  it('renders the worker row, then People, then the person', () => {
    const body = page({ workers: [worker], people: [person], peopleTotal: 1, peopleTruncated: false });
    const at = (n: string) => body.indexOf(n);
    expect(at('Dara Workerson')).toBeGreaterThan(-1);
    expect(at('hrn:worker:acme.com:team:dara')).toBeGreaterThan(-1);
    expect(at('Dara Workerson')).toBeLessThan(at('>People<'));
    expect(at('>People<')).toBeLessThan(at('Ada Lovelace'));
  });

  it('keeps the worker row when the server sent no people', () => {
    const body = page({ workers: [worker] });
    expect(body).toContain('Dara Workerson');
    expect(body).not.toContain('>People<');
  });
});
