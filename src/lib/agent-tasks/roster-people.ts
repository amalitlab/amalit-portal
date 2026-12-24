import { t } from '$lib/i18n/t';
import { fmtDuration } from '$lib/team-health/present';
import type { TeamRoster, TeamRosterPerson } from './types';

/**
 * portal#3594 (amalit-server#7905) — the team report's people list.
 *
 * The server answers one of three things, and the page must not blur them:
 *   - the field is ABSENT (an answer that predates it): nothing is said;
 *   - `[]` with a NULL total: the reader may not read the App's tasks, so the answer
 *     discloses nothing, and "no one holds a task" would be a claim the page cannot make;
 *   - `[]` with a total of 0: the reader may read, and nobody holds an open task.
 * The order, the totals and the cut flags are the server's; nothing is recounted, and the table's default sort (Oldest, descending, stable) reproduces the server's order.
 */
export type RosterPeopleView =
  | { kind: 'hidden' }
  | { kind: 'empty' }
  | { kind: 'list'; people: TeamRosterPerson[]; total: number; truncated: boolean };

export function rosterPeopleView(roster: Pick<TeamRoster, 'people' | 'peopleTotal' | 'peopleTruncated'>): RosterPeopleView {
  const people = roster.people;
  if (!people) return { kind: 'hidden' };
  if (people.length === 0) return roster.peopleTotal == null ? { kind: 'hidden' } : { kind: 'empty' };
  return { kind: 'list', people, total: roster.peopleTotal ?? people.length, truncated: roster.peopleTruncated === true };
}

/** How many people are listed, in words, whether or not the list was cut; null when there is no list. */
export function peopleNote(view: RosterPeopleView): string | null {
  if (view.kind !== 'list') return null;
  // QA (portal#3594 F1): the table scrolls inside its own frame, so the count is said above it even when nothing was cut.
  if (!view.truncated && view.total === 1) return t('app.tasks.roster.people.one', '1 person has an open task.');
  if (!view.truncated) return t('app.tasks.roster.people.all', 'All {total} people with an open task are listed, the oldest first.', { total: view.total });
  return t('app.tasks.roster.people.truncated', 'Showing {shown} of {total} people with an open task, the oldest first.', {
    shown: view.people.length,
    total: view.total,
  });
}

/** One person's task cut, in words; null when every open task is shown. */
export function personTasksNote(p: TeamRosterPerson): string | null {
  if (!p.tasksTruncated) return null;
  return t('app.tasks.roster.people.tasks-truncated', 'Showing {shown} of {total} open tasks, the oldest first.', {
    shown: p.tasks.length,
    total: p.openTaskCount,
  });
}

/** The name the reader may see, else the handle; the user id is never shown as a name. */
export function personName(p: TeamRosterPerson): string {
  return p.name || p.handle || t('app.tasks.roster.people.unnamed', 'Unnamed person');
}

/** `ama:user:<handle>`; null for a handle-less person, who has no URN (#998). */
export function personUrn(p: TeamRosterPerson): string | null {
  return p.handle ? `ama:user:${p.handle}` : null;
}

/** The age of the person's oldest listed task, in seconds; null when none is listed. */
export function oldestAgeSeconds(p: TeamRosterPerson): number | null {
  return p.tasks.length ? Math.max(...p.tasks.map((x) => x.ageSeconds)) : null;
}

export const ageLabel = fmtDuration;
