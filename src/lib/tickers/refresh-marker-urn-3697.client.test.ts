/**
 * portal#3697: a Worker is keyed by its id, never by URN text. A URN changes on rename with no alias, and a freed slug may name a
 * different Worker, so the #1462 marker must not tie a page to a worker because the URN TEXT matches.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { REFRESH_MARKER_KEY, setRefreshMarker, takeRefreshMarker } from '$lib/tickers/refresh-marker';
import { refreshScope } from '$lib/test/refreshScope';

const URN = 'hrn:worker:a.com:team:gil';

afterEach(() => sessionStorage.clear());

describe('the apply-refresh marker compares workers by id (#3697)', () => {
  it('is taken for the worker’s id spelling', () => {
    setRefreshMarker(refreshScope('u-1', 'w-A'));
    expect(takeRefreshMarker({ viewer: 'u-1', worker: 'w-A' })).toBe(true);
  });

  it('is not taken for a page at URN text, even the URN the worker had when the marker was written', () => {
    // Red first: it was taken, by `sameUrn(ctx.worker, marker.workerUrn)`. After a rename the slug may name another Worker.
    setRefreshMarker(refreshScope('u-1', 'w-A', { workerUrn: URN } as never));
    expect(takeRefreshMarker({ viewer: 'u-1', worker: URN })).toBe(false);
  });

  it('stores no URN text', () => {
    setRefreshMarker(refreshScope('u-1', 'w-A', { workerUrn: URN } as never));
    expect(sessionStorage.getItem(REFRESH_MARKER_KEY)).not.toContain('hrn:worker');
  });

  it('is still taken for the route spelling the apply was made at', () => {
    setRefreshMarker(refreshScope('u-1', URN, { workerId: 'w-A' }));
    expect(takeRefreshMarker({ viewer: 'u-1', worker: URN })).toBe(true);
  });
});
