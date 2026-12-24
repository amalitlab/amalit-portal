import { gqlClient } from '$lib/server/api';
import { parseServerSort, sortDirection, sortField } from '$lib/table/server-sort';
import { USAGE_SORT_COLUMNS } from '$lib/table/server-sort-columns';
import { USAGE_EVENTS_QUERY } from '$lib/server/queries';
import type { UsageEvent } from '$lib/components/table/usageEvent';
import { isCapped } from '$lib/server/capped';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 200;

// #266 Usage tab — per-memory usage events. The server's `memoryRef` filter
// (hadron-server #249) is FK-precise and access-scoped: the server decides what a
// memory the caller can't read answers (a gate refusal, identical for an id, a
// URN and a missing memory, per hadron-server#4822), so no extra guard is needed here.
export const load: PageServerLoad = async ({ params, locals, url }) => {
  // portal#3340: the server sorts the whole list, then returns the first PAGE_SIZE rows of that order.
  const sort = parseServerSort(url.searchParams, USAGE_SORT_COLUMNS);
  const data = await gqlClient(locals.token).request<{ usageEvents: UsageEvent[] }>(
    USAGE_EVENTS_QUERY,
    { memoryRef: params.id, limit: PAGE_SIZE, ...(sort ? { sort: [{ field: sortField(sort, USAGE_SORT_COLUMNS), direction: sortDirection(sort) }] } : {}) },
  );

  return { sort, events: data.usageEvents, eventsCapped: isCapped(data.usageEvents.length, PAGE_SIZE) };
};
