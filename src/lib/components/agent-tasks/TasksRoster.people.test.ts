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

/** portal#3602 item 3: with a worker on the roster, the People section sits under the worker grid and leaves its row alone. */
describe('the People section sits under the worker grid', () => {
  const strip = (html: string) => html.replace(/<!--.*?-->/g, '');

  it('renders the worker grid, then the People section, then the person', () => {
    const body = page({ workers: [worker], people: [person], peopleTotal: 1, peopleTruncated: false });
    const section = body.indexOf('<section');
    expect(section).toBeGreaterThan(-1);
    const grid = body.slice(0, section); // everything above the People section is the worker grid
    expect(grid).toContain('Dara Workerson');
    expect(grid).toContain('ama:worker:acme.com:team:dara'); // the canonical spelling (#3577)
    expect(grid.indexOf('<tbody')).toBeLessThan(grid.indexOf('Dara Workerson')); // the worker is a body row
    expect(grid).not.toContain('Ada Lovelace');
    expect(body.slice(section)).toContain('>People<');
    expect(body.slice(section)).toContain('Ada Lovelace');
    expect(body.slice(section)).not.toContain('Dara Workerson');
  });

  it('leaves the worker grid byte-for-byte the same with and without people', () => {
    const withPeople = strip(page({ workers: [worker], people: [person], peopleTotal: 1, peopleTruncated: false }));
    const without = strip(page({ workers: [worker] }));
    expect(without).not.toContain('>People<');
    expect(withPeople.slice(0, withPeople.indexOf('<section'))).toBe(without);
  });
});
