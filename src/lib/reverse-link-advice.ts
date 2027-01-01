import { canonicalUrnScheme, hasUrnType } from '$lib/urn/scheme';
import { isFlatV2 } from '$lib/urn/parse-urn';

/**
 * portal#3310: the advice a link write's response carries when the link it made has a link of the same name pointing
 * the other way (amalit-server `reverseEdgeWarning.ts`; hrn:node:hadronmemory.com:specs:cor:agt:110:02). It rides `extensions.warnings` beside the task
 * and include advice, as `{ path, code, text, remedy, edgeUrn? }`, and only for a write that committed.
 *
 * `edge.create.reverse-exists` names the existing link by URN (an unreadable or malformed one shows none: never an
 * empty chip). `edge.create.reverse-more` is fixed text with no URN and no count. The server puts at most five items
 * on one operation, the fifth being the more line once there are more than five; this reader holds to the same bound.
 * The text and the remedy are the server's own and shown as sent, so they are not translated.
 */
export const REVERSE_EXISTS = 'edge.create.reverse-exists';
export const REVERSE_MORE = 'edge.create.reverse-more';
/** Items per operation, the more line included. */
export const REVERSE_ADVICE_CAP = 5;
const MAX_TEXT = 1024;

export type ReverseLinkAdvice = { code: typeof REVERSE_EXISTS | typeof REVERSE_MORE; text: string; remedy: string | null; edgeUrn: string | null };

const str = (x: unknown): string | null => (typeof x === 'string' && x.length > 0 && x.length <= MAX_TEXT ? x : null);

/** A flat v2 edge URN, or null: a value that is not one is not shown as an address. */
function edgeUrn(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > MAX_TEXT || !hasUrnType(x, 'edge')) return null;
  return isFlatV2(canonicalUrnScheme(x)) ? x : null;
}

/**
 * The link advice of one response: only for a root key whose write answered (data present, no error under it), the
 * same provenance rule as the node advice. Never throws; a malformed entry is skipped.
 */
export function readReverseLinkAdvice(response: unknown): ReverseLinkAdvice[] {
  if (!response || typeof response !== 'object' || response instanceof Error) return [];
  const r = response as { data?: unknown; extensions?: unknown; errors?: unknown };
  if (!r.data || typeof r.data !== 'object' || Array.isArray(r.data)) return [];
  const raw = r.extensions && typeof r.extensions === 'object' ? (r.extensions as { warnings?: unknown }).warnings : undefined;
  if (!Array.isArray(raw)) return [];
  const errors = Array.isArray(r.errors) ? r.errors : [];
  // An unpathed error cannot safely be attributed to a different operation.
  if (errors.some((e) => !e || typeof e !== 'object' || !Array.isArray(e.path) || !e.path.length || typeof e.path[0] !== 'string')) return [];
  const answered = new Set(Object.entries(r.data).filter(([path, v]) => v != null && !errors.some((e) => e.path[0] === path)).map(([path]) => path));
  const named: ReverseLinkAdvice[] = [];
  const seen = new Set<string>();
  let more: ReverseLinkAdvice | null = null;
  for (const w of raw) {
    if (!w || typeof w !== 'object') continue;
    const e = w as Record<string, unknown>;
    if (typeof e.path !== 'string' || !answered.has(e.path)) continue;
    const text = str(e.text);
    if (!text) continue;
    if (e.code === REVERSE_MORE) more ??= { code: REVERSE_MORE, text, remedy: str(e.remedy), edgeUrn: null };
    else if (e.code === REVERSE_EXISTS) {
      const urn = edgeUrn(e.edgeUrn);
      // Deliberate (#3811): entries with no usable URN share the empty key and collapse to the first. Nothing tells them
      // apart (no chip, the server's own text), so at most a repeated line is lost; the request capture does the same.
      const key = urn ?? '';
      if (seen.has(key)) continue; // the same existing link, named by two writes of one save
      seen.add(key);
      named.push({ code: REVERSE_EXISTS, text, remedy: str(e.remedy), edgeUrn: urn });
    }
  }
  // Past the bound the server's own more line stands in for the rest; with none sent, the first five are shown.
  return more ? [...named.slice(0, REVERSE_ADVICE_CAP - 1), more] : named.slice(0, REVERSE_ADVICE_CAP);
}
