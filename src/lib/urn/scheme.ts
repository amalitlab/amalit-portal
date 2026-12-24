/**
 * The URN scheme words the portal reads (portal#3577).
 *
 * The library emits `ama:` and still reads `hrn:` and `urn:` forever, and the
 * server's store may hold rows in any of the three until its owner migrates
 * them. So every place that asks "does this look like a URN of kind K" reads all
 * three. Write the check through this module, never as a literal `hrn:`.
 *
 * `normalizeUrnForLookup` keeps the scheme it is given, so code that compares
 * two normalized URNs must also compare their schemes: use `sameUrn`.
 */
import { normalizeScheme } from '@amalit/urn-lib-js';

/** The alternation, for building a larger expression: `new RegExp(`^${SCHEME}:node:`)`. */
export const SCHEME = '(?:ama|hrn|urn)';

const SCHEME_PREFIX = new RegExp(`^${SCHEME}:`, 'i');

/** `ama:`, `hrn:` or `urn:` — any of the three schemes. */
export function hasUrnScheme(value: string): boolean {
  return SCHEME_PREFIX.test(value);
}

/** The value without its scheme word and colon, or unchanged when it has none. */
export function stripUrnScheme(value: string): string {
  return value.replace(SCHEME_PREFIX, '');
}

/**
 * Does the value start with `<scheme>:<type>:` in any of the three schemes?
 * `type` is a literal type word or a list of them.
 */
export function hasUrnType(value: string, type: string | readonly string[]): boolean {
  const types = typeof type === 'string' ? [type] : type;
  const rest = stripUrnScheme(value);
  return rest !== value && types.some((t) => rest.startsWith(`${t}:`));
}

/** The URN with its scheme rewritten to the canonical `ama:` (a value with no scheme is unchanged). */
export function canonicalUrnScheme(value: string): string {
  return normalizeScheme(value);
}

/** Two URNs that differ only in scheme word are the same URN. */
export function sameUrn(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && canonicalUrnScheme(a) === canonicalUrnScheme(b);
}

/**
 * The URN with the scheme word the `received` value was written in (portal#3624: the portal never rewrites a URN it
 * received). `shown` is the parsed, canonical form of `received`; when `received` had no scheme, or already `ama:`,
 * `shown` is returned as is.
 */
export function inSchemeOf(received: string, shown: string): string {
  const word = SCHEME_PREFIX.exec(received)?.[0];
  if (!word || word.toLowerCase() === 'ama:') return shown;
  return shown.replace(/^ama:/, word);
}
