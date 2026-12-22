import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TasksRosterPeople from './TasksRosterPeople.svelte';
import type { TeamRosterPerson } from '$lib/agent-tasks/types';

const task = (over: Partial<TeamRosterPerson['tasks'][number]> = {}): TeamRosterPerson['tasks'][number] => ({
  id: 't1', handle: 'AT0.1.1', title: 'Fix the widget', status: 'STARTED', blocked: false, ageSeconds: 93_600, since: '2026-12-21T08:00:00Z', ...over,
});
const person = (over: Partial<TeamRosterPerson> = {}): TeamRosterPerson => ({
  userId: 'u1', handle: 'ada', name: 'Ada Lovelace', formerMember: false, openTaskCount: 1, tasks: [task()], tasksTruncated: false, ...over,
});
const html = (roster: Record<string, unknown>) =>
  render(TasksRosterPeople, { props: { roster, basePath: '/app/apps/a1' } }).body;
/** Svelte's hydration markers are comments; "nothing rendered" is no element and no text. */
const visible = (roster: Record<string, unknown>) => html(roster).replace(/<!--.*?-->/g, '').trim();

describe('the People section of the team report', () => {
  it('shows each person once: name, then the URN, with their open tasks and the age of each', () => {
    const body = html({ people: [person()], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('Ada Lovelace');
    expect(body).toContain('hrn:user:ada');
    expect(body).toContain('Fix the widget');
    expect(body).toContain('AT0.1.1');
    expect(body).toContain('1d 2h'); // 93600 s
    expect(body).toContain('href="/app/apps/a1/tasks/AT0.1.1"');
  });

  it('marks a former member', () => {
    expect(html({ people: [person({ formerMember: true })], peopleTotal: 1, peopleTruncated: false })).toContain('Former member');
    expect(html({ people: [person()], peopleTotal: 1, peopleTruncated: false })).not.toContain('Former member');
  });

  it('marks a blocked task', () => {
    const body = html({ people: [person({ tasks: [task({ blocked: true })] })], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('Blocked');
  });

  it('says both cuts: people and a person’s tasks', () => {
    const body = html({
      people: [person({ openTaskCount: 31, tasksTruncated: true })], peopleTotal: 80, peopleTruncated: true,
    });
    expect(body).toContain('Showing 1 of 80 people with an open task, the oldest first.');
    expect(body).toContain('Showing 1 of 31 open tasks, the oldest first.');
  });

  it('an empty list says nobody holds an open task', () => {
    expect(html({ people: [], peopleTotal: 0, peopleTruncated: false })).toContain('No one holds an open task.');
  });

  it('an absent field and a reader who may not read the tasks render nothing at all', () => {
    expect(visible({})).toBe('');
    expect(visible({ people: [], peopleTotal: null, peopleTruncated: false })).toBe('');
  });

  it('never prints an email or the raw user id', () => {
    const body = html({ people: [person({ name: null, handle: null })], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('Unnamed person');
    expect(body).not.toContain('u1<');
    expect(body).not.toMatch(/@\w+\.\w+/);
  });

  it('a task with no handle links by id', () => {
    const body = html({ people: [person({ tasks: [task({ handle: null, id: 'abc' })] })], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('href="/app/apps/a1/tasks/abc"');
  });
});
