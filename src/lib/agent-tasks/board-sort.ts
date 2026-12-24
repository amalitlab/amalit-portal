// portal#3340: the task board's columns the server sorts (`AgentTaskSortField`), by column id. Priority, Blocked,
// Project, Owner, Assignee, Tags and Id have no server field (computed or joined in the portal) and stay sorted in the
// browser, within the page the server sent.
import type { ServerSort, SortColumns } from '$lib/table/server-sort';

export const BOARD_SORT_COLUMNS: SortColumns = {
  status: 'status',
  title: 'title',
  startBy: 'startBy',
  finishBy: 'finishBy',
  updated: 'updatedAt',
  created: 'createdAt',
};

/** The board's order when the reader chose none: updated, newest first. Sent explicitly: the server's own default is newest CREATED. */
export const BOARD_DEFAULT_SORT: ServerSort = { id: 'updated', desc: true };

export const isBoardDefaultSort = (sort: ServerSort | null | undefined) => !sort || (sort.id === BOARD_DEFAULT_SORT.id && sort.desc === BOARD_DEFAULT_SORT.desc);
