/**
 * Splits a memory URN into the org and slug the clone dialog composes a target from (portal#3585, lifted out of the
 * memory layout so its scheme handling has a test). The URN may carry any of the three schemes and either type word
 * (`mem`, or the legacy `memory`): `ama:mem:`, `hrn:mem:`, `urn:memory:` all read alike.
 */

/** An org URN without its scheme and type word: `ama:org:acme` → `acme`. */
export const bareOrg = (urn: string) => urn.replace(/^(?:ama|hrn|urn):[a-z]+:/, '');

export function memParts(urn: string): { org: string; slug: string } {
  const bare = urn.replace(/^(?:ama|hrn|urn):mem(?:ory)?:/, '');
  const i = bare.indexOf('::');
  if (i >= 0) return { org: bare.slice(0, i), slug: bare.slice(i + 2) };
  // Legacy single-`:` URN (hrn:memory:org:slug) — org is the second-to-last
  // segment (mirrors the settings page's legacy parsing). Avoids composing a
  // malformed `::slug-copy` target the server would reject (PR #528 review).
  const parts = bare.split(':');
  return parts.length >= 2
    ? { org: parts[parts.length - 2] ?? '', slug: parts[parts.length - 1] ?? '' }
    : { org: '', slug: bare };
}
