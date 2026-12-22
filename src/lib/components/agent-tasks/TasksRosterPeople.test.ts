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

/** The markup of the <div> carrying `marker`, to its own closing tag (balanced), and nothing after it. */
function elementAround(body: string, marker: string): string {
  const at = body.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const start = body.lastIndexOf('<div', at);
  const tag = /<(\/?)div\b/g;
  tag.lastIndex = start;
  let depth = 0;
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return body.slice(start, body.indexOf('>', m.index) + 1);
  }
  throw new Error('unbalanced markup around ' + marker);
}

describe('the People section of the team report', () => {
  it('shows each person once: name, then the URN, with their open tasks and the age of each', () => {
    const body = html({ people: [person()], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('Ada Lovelace');
    expect(body).toContain('ama:user:ada');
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

  it('never prints the raw user id, and names a nameless, handle-less person neutrally', () => {
    const body = html({ people: [person({ userId: 'user-id-3594-distinct', name: null, handle: null })], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('Unnamed person'); // the channel is open: this person is rendered
    expect(body).not.toContain('user-id-3594-distinct');
  });

  it('keeps the server order of several people, ties included', () => {
    const mk = (id: string, name: string, age: number) => person({ userId: id, handle: id, name, tasks: [task({ id: `t-${id}`, ageSeconds: age })] });
    const body = html({ people: [mk('a', 'Alpha Person', 900), mk('b', 'Bravo Person', 500), mk('c', 'Charlie Person', 500)], peopleTotal: 3, peopleTruncated: false });
    const at = (n: string) => body.indexOf(n);
    expect(at('Alpha Person')).toBeGreaterThan(-1);
    expect(at('Alpha Person')).toBeLessThan(at('Bravo Person'));
    expect(at('Bravo Person')).toBeLessThan(at('Charlie Person'));
  });

  it('Oldest is the greatest age among the listed tasks, and each row carries its own age', () => {
    const body = html({
      people: [person({ openTaskCount: 2, tasks: [task({ id: 'a', title: 'Newer task', ageSeconds: 100 }), task({ id: 'b', title: 'Older task', ageSeconds: 900 })] })],
      peopleTotal: 1, peopleTruncated: false,
    });
    expect(body).toContain('assigned 1m 40s ago');
    expect(body).toContain('assigned 15m ago');
    expect(body).toMatch(/>15m<\/span>/); // the Oldest cell: the max (900 s), not the first or the min
    expect(body).not.toMatch(/>1m 40s<\/span>/);
  });

  it('says how long ago the task was assigned, not "old" after a state word', () => {
    const body = html({ people: [person()], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('assigned 1d 2h ago');
    expect(body).not.toContain('old</span>');
  });

  it('folds the count, the oldest age and the tasks into the person cell for a phone, and hides the three columns there', () => {
    const body = html({ people: [person()], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('data-people-phone-summary');
    expect(body).toContain('1 open · oldest 1d 2h');
    expect(body).toContain('max-sm:hidden'); // the Open tasks, Oldest and Tasks cells
  });

  // portal#3602 item 1: the phone summary carries the tasks, not only the count line.
  it('lists the person\'s tasks inside the phone summary as well as in the Tasks column', () => {
    const body = html({ people: [person()], peopleTotal: 1, peopleTruncated: false });
    const summary = elementAround(body, 'data-people-phone-summary');
    expect(summary).toContain('Fix the widget');
    expect(summary).toContain('AT0.1.1');
    expect(body.split('Fix the widget').length - 1).toBe(2); // the phone summary and the Tasks column
  });

  // portal#3602 item 2: exactly the three cells folded into the Person cell are hidden on a phone, and the Person cell is not.
  it('hides the Open tasks, Oldest and Tasks cells below sm, and never the Person cell', () => {
    const body = html({ people: [person()], peopleTotal: 1, peopleTruncated: false });
    const cells = [...body.matchAll(/<td\b[^>]*class="([^"]*)"/g)].map((m) => m[1]);
    expect(cells).toHaveLength(4); // Person, Open tasks, Oldest, Tasks
    expect(cells.filter((c) => c.includes('max-sm:hidden'))).toHaveLength(3);
    expect(cells[0]).not.toContain('max-sm:hidden');
    const heads = [...body.matchAll(/<th\b[^>]*class="([^"]*)"/g)].map((m) => m[1]);
    expect(heads).toHaveLength(4);
    expect(heads.filter((c) => c.includes('max-sm:hidden'))).toHaveLength(3);
    expect(heads[0]).not.toContain('max-sm:hidden'); // the Person header stays
  });

  // portal#3602 item 4: the URN chip of a person with a handle, and the raw user id still never shown.
  it('shows the hrn:user URN of a person with a handle, never the user id', () => {
    const body = html({ people: [person({ userId: 'user-id-3602-distinct', handle: 'ada', name: 'Ada Lovelace' })], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('hrn:user:ada');
    expect(body).not.toContain('user-id-3602-distinct');
  });

  it('a task with no handle links by id', () => {
    const body = html({ people: [person({ tasks: [task({ handle: null, id: 'abc' })] })], peopleTotal: 1, peopleTruncated: false });
    expect(body).toContain('href="/app/apps/a1/tasks/abc"');
  });
});
