import { composeNodeUrn } from './compose-node-urn';
import { formatUrn, hasSchemePrefix, parseUrn, splitNodeUrn } from './parse-urn';
import { canonicalUrnScheme } from './scheme';

/**
 * #1164 — the Move dialog's Location mode. The destination `target` URN stays
 * the single authoritative value (it is what the form submits); Location is
 * just a view of its loc segment while the target is in the node's own memory.
 * Both directions go through composeNodeUrn, so a legacy ownership-chain
 * memory keeps its `::` form instead of being flattened.
 */

/** Everything composeNodeUrn puts before the loc for this memory. */
function memoryPrefix(memoryUrn: string): string {
  return composeNodeUrn(memoryUrn, 'x').slice(0, -1);
}

/** The loc of `target` when it lives in `memoryUrn`; null for any other memory. */
export function locOfSameMemoryTarget(memoryUrn: string, target: string): string | null {
  if (!memoryUrn) return null;
  const prefix = memoryPrefix(memoryUrn);
  // A target typed or stored under another scheme word is the same node (portal#3577): compare the canonical spelling.
  const canonical = canonicalUrnScheme(target);
  return canonical.startsWith(prefix) ? canonical.slice(prefix.length) : null;
}

/**
 * #3298 — a URN of some other kind (`hrn:mem:`, `hrn:memory:`, `hrn:agent:` …).
 * It is neither a node URN nor a loc, so it must never be composed into one.
 */
export function isNonNodeUrn(raw: string): boolean {
  return /^(?:ama|hrn|urn):(?!node:)[a-z][a-z-]*:/i.test(raw.trim());
}

/**
 * #3298 — the ONE test for "this is already a full node URN", used by every move
 * input (the action, the full-URN field, Settings, Location). A string that is
 * already a URN is the destination as written; nothing may compose a memory
 * prefix in front of it (hrn:node:hadronmemory.com:specs:cor:urn:010:02: a reference's meaning comes from the
 * reference itself, never from request context).
 */
export function isFullNodeUrn(raw: string): boolean {
  const value = raw.trim();
  if (isNonNodeUrn(value)) return false;
  try {
    const prefixed = hasSchemePrefix(value);
    // An unprefixed loc is ambiguous; only the legacy :: hierarchy can qualify
    // without a type prefix (portal#1529 compatibility ruling).
    if (!prefixed && !value.includes('::')) return false;
    splitNodeUrn(value);
    // Grammar validation alone needs a type. Add it only to the validation copy
    // of a legacy input; never replace the submitted ownership identity.
    return parseUrn(prefixed ? value : formatUrn('node', value)).type === 'node';
  } catch {
    return false;
  }
}

/**
 * Looks like a URN (a scheme prefix, or the legacy `::` hierarchy) whether or not
 * it parses. Such a string is never a bare loc: composing this memory's prefix
 * in front of it is the #3298 defect, so it is either a valid destination or
 * refused.
 */
function isUrnShaped(raw: string): boolean {
  const value = raw.trim();
  return value.includes('::') || /^(?:ama|hrn|urn):/i.test(value);
}

/** Why a typed destination is refused before it is sent, or null when it is not. */
export function moveTargetProblem(raw: string): string | null {
  const value = raw.trim();
  if (!value || isFullNodeUrn(value) || !isUrnShaped(value)) return null;
  return isNonNodeUrn(value)
    ? 'That is not a node URN. Enter a node URN (ama:node:<root>:<memory>:<loc>) or a loc in this memory.'
    : 'That is not a valid node URN. Enter a node URN (ama:node:<root>:<memory>:<loc>, lowercase) or a loc in this memory.';
}

/**
 * The destination for a Location typed in the node's own memory; '' when blank.
 * A full URN (or any URN) is the destination as written: it may be another
 * memory, and the dialog then shows the full URN (#3298).
 */
export function resolveMoveLocationInput(memoryUrn: string, location: string): string {
  const loc = location.trim();
  if (!loc) return '';
  // A URN, valid or not, is never composed under this memory's prefix; an invalid
  // one is refused by moveTargetProblem.
  if (isFullNodeUrn(loc) || isUrnShaped(loc)) return loc;
  return memoryUrn ? composeNodeUrn(memoryUrn, loc) : '';
}
