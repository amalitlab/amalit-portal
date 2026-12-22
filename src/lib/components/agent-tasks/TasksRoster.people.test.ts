import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TasksRoster from './TasksRoster.svelte';
import type { TeamRosterPerson } from '$lib/agent-tasks/types';

const person: TeamRosterPerson = {
  userId: 'u1', handle: 'ada', name: 'Ada Lovelace', formerMember: false, openTaskCount: 1, tasksTruncated: false,
  tasks: [{ id: 't1', handle: 'AT0.1.1', title: 'Fix the widget', status: 'STARTED', blocked: false, ageSeconds: 3_600, since: '2026-12-22T10:00:00Z' }],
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
