import { gqlClient } from '$lib/server/api';
import { MEMORY_VECTOR_INDEX_QUERY } from '$lib/server/queries';
import type { MemoryVectorIndex, VectorIndexRead } from '$lib/vector-health';

/**
 * portal#3360, portal#3372: the read of `Memory.vectorIndex`, shared by the settings loader and the endpoint the page
 * calls after a retry or a scan. The server answers `null` for anyone who may not manage the memory, and that stays `ok`
 * with a null value. A read that FAILED is a different fact and never collapses into it: it is `unavailable`, and the page
 * says index health could not be loaded. The failure is contained here, so the rest of the page still loads.
 */
export async function readMemoryVectorIndex(token: string | null | undefined, ref: string): Promise<VectorIndexRead> {
  try {
    const d = await gqlClient(token).request<{ memory: { vectorIndex: MemoryVectorIndex | null } | null }>(
      MEMORY_VECTOR_INDEX_QUERY,
      { ref },
    );
    return d?.memory ? { status: 'ok', value: d.memory.vectorIndex ?? null } : { status: 'unavailable' };
  } catch (e) {
    console.warn(`[memory-settings] vector index read failed for ${ref}:`, e);
    return { status: 'unavailable' };
  }
}
