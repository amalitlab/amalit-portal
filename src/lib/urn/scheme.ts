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
 * The scheme word of a URN, with its colon (`ama:`, `hrn:`, `urn:`), or null when the value has none.
 */
export function schemeWordOf(value: string): string | null {
  return SCHEME_PREFIX.exec(value)?.[0] ?? null;
}

/**
 * Show a received URN in the scheme it arrived in (portal#3624: the portal never rewrites a URN it received).
 * The scheme word is matched case-insensitively (`SCHEME_PREFIX`) and put back as written, so a received `HRN:` is shown
 * as `HRN:`; a received `AMA:` is shown as the canonical lowercase `ama:` (the scheme is already the canonical one, so
 * nothing is put back). That is what the portal does today, pinned in `ama-emission-3624.client.test.ts`; the corpus does not say
 * whether a scheme prefix is case-insensitive on input, so it is not a rule (portal#3627).
 * `shown` is the parsed, canonical `ama:` form of `received`. The scheme is put back only when nothing else was
 * normalized: a legacy type word (`memory`) or a v1 `::` separator was rewritten, and `urn:mem:` or `hrn:node:a::b`
 * with a changed body would be a string the received one never was. Then the canonical form stands, as it is valid.
 */
export function withReceivedScheme(received: string, shown: string): string {
  const word = schemeWordOf(received);
  if (!word || word.toLowerCase() === 'ama:' || !shown.startsWith('ama:')) return shown;
  return received.slice(word.length) === shown.slice('ama:'.length) ? word + shown.slice('ama:'.length) : shown;
}
