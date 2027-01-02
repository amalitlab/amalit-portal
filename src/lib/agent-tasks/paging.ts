/**
 * portal#3092: the board reads one server page at a time, 50 roots
 * (hrn:node:hadronmemory.com:specs:cor:api:120:04), by offset until keyset paging lands (hadron-server#2753).
 * A page number is a position in the list as it is now, so no view depends on a page staying the same
 * while tasks are created. Shared by the loader and the view, which cannot import a server module.
 */
export const BOARD_PAGE_SIZE = 50;

/**
 * portal#3826: a task page's Sub tasks table reads this many direct children at a time, by offset. The size is shown
 * beside the total, so it is a number the reader can check against `amalit team task list --parent <handle>`.
 */
export const SUBTASK_PAGE_SIZE = 10;

/** The server's text filter takes 1 to 200 characters after trimming (else BAD_USER_INPUT). */
export const SUBTASK_SEARCH_MAX = 200;
