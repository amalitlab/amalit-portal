/**
 * Code-unit string order, the comparison the server uses to settle which
 * conversation opens (hrn:node:hadronmemory.com:specs:cor:cht:020:02): `chat-10`
 * comes before `chat-2`, a capital before any lowercase letter. Not
 * localeCompare, which is locale-dependent and would not agree with it.
 */
export const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
