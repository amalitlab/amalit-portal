/**
 * portal#3594 (hadron-server#7038 / amalit-server#7905) — the team report's people list: what the page
 * says for each answer the server can give. The server's own words are kept: the order (oldest open
 * task first), the totals and the cut flags are shown, never recomputed here.
 */
import { describe, expect, it } from 'vitest';
import { personName, personTasksNote, personUrn, peopleNote, rosterPeopleView } from './roster-people';
import type { TeamRosterPerson } from './types';

const task = (over: Partial<TeamRosterPerson['tasks'][number]> = {}): TeamRosterPerson['tasks'][number] => ({
  id: 't1', handle: 'AT0.1.1', title: 'Fix it', status: 'STARTED', blocked: false, ageSeconds: 3_600, since: '2026-12-22T10:00:00Z', ...over,
});
const person = (over: Partial<TeamRosterPerson> = {}): TeamRosterPerson => ({
  userId: 'u1', handle: 'ada', name: 'Ada Lovelace', formerMember: false, openTaskCount: 1, tasks: [task()], tasksTruncated: false, ...over,
});

describe('rosterPeopleView: which answer the server gave', () => {
  it('an absent field shows nothing (an older answer, or a reader the page cannot tell apart)', () => {
    expect(rosterPeopleView({})).toEqual({ kind: 'hidden' });
  });

  it('[] with a null total is a reader who may not read the tasks: nothing shown, not "no one"', () => {
    expect(rosterPeopleView({ people: [], peopleTotal: null, peopleTruncated: false })).toEqual({ kind: 'hidden' });
  });

  it('[] with a total of 0 is a reader who may read, and nobody holds an open task', () => {
    expect(rosterPeopleView({ people: [], peopleTotal: 0, peopleTruncated: false })).toEqual({ kind: 'empty' });
  });

  it('a list keeps the server order and its own total and cut flag', () => {
    const a = person({ userId: 'a' });
    const b = person({ userId: 'b' });
    expect(rosterPeopleView({ people: [b, a], peopleTotal: 120, peopleTruncated: true })).toEqual({
      kind: 'list', people: [b, a], total: 120, truncated: true,
    });
  });
});

describe('the people cut is said, never silent', () => {
  it('names how many of how many people are shown, oldest first', () => {
    const view = rosterPeopleView({ people: [person()], peopleTotal: 120, peopleTruncated: true });
    expect(peopleNote(view)).toBe('Showing 1 of 120 people with an open task, the oldest first.');
  });

  it('says how many people there are even when nothing was cut, since the table scrolls inside its own frame', () => {
    expect(peopleNote(rosterPeopleView({ people: [person()], peopleTotal: 1, peopleTruncated: false }))).toBe('1 person has an open task.');
    expect(peopleNote(rosterPeopleView({ people: [person(), person({ userId: 'u2' })], peopleTotal: 2, peopleTruncated: false }))).toBe(
      'All 2 people with an open task are listed, the oldest first.',
    );
  });

  it('has no people note when there is no list', () => {
    expect(peopleNote(rosterPeopleView({ people: [], peopleTotal: 0, peopleTruncated: false }))).toBeNull();
  });

  it('a person cut to 20 tasks says how many of how many', () => {
    const p = person({ openTaskCount: 31, tasks: Array.from({ length: 20 }, (_, i) => task({ id: `t${i}` })), tasksTruncated: true });
    expect(personTasksNote(p)).toBe('Showing 20 of 31 open tasks, the oldest first.');
  });

  it('a person whose tasks are all shown has no note', () => {
    expect(personTasksNote(person())).toBeNull();
  });
});

describe('a person as named on the page', () => {
  it('the name, else the handle, else a neutral word; never the user id as a name', () => {
    expect(personName(person())).toBe('Ada Lovelace');
    expect(personName(person({ name: null }))).toBe('ada');
    expect(personName(person({ name: null, handle: null }))).toBe('Unnamed person');
  });

  it('shows the ama:user URN of a person with a handle, and none for a handle-less one', () => {
    expect(personUrn(person())).toBe('ama:user:ada');
    expect(personUrn(person({ handle: null }))).toBeNull();
  });
});
