/**
 * Whether authored remote images show as images or as the text written (portal#3727, slice 2 of #3723; QAKO = memory, QAKQ = kind;
 * server side amalit-server#9155, spec hrn:node:hadronmemory.com:specs:cor:dmo:060:01).
 *
 * An `<img>` in authored text is a request to an address the author typed, so on text others can write it is a tracking beacon.
 * Each memory has a switch for it; the server says which value is in effect (`Memory.authoredRemoteImages`). This is the one place
 * the portal turns that answer into a yes or a no, and it fails closed: an image shows only when EVERY memory the text came from
 * gave a well-formed answer that says on. Not read, malformed, absent, or a memory missing from the list is text.
 */

/** The switch as the server reports it: the value in effect, and whether anyone set it (false: the class default is in effect). */
export type AuthoredImageSetting = { enabled: boolean; isSet: boolean };

/** The answer read strictly, or `null` for anything that is not exactly that shape: a failed read, a server without the field, a refusal. */
export function readAuthoredImageSetting(value: unknown): AuthoredImageSetting | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { enabled, isSet } = value as Record<string, unknown>;
  return typeof enabled === 'boolean' && typeof isSet === 'boolean' ? { enabled, isSet } : null;
}

/**
 * True only when at least one memory is named and every one of them says images are on. Text included from another memory is
 * judged by BOTH memories (pass both); where the page cannot tell included text apart, pass nothing it can vouch for and the answer
 * is no.
 */
export function imagesAllowedBy(...settings: unknown[]): boolean {
  return settings.length > 0 && settings.every((setting) => readAuthoredImageSetting(setting)?.enabled === true);
}

/**
 * Whether any of these texts contains something that would be an image: `![alt](…)` or `![alt][ref]`, or an `<img` tag. A reader's hint, not a
 * guard: it only decides whether to say "images are shown as text" on a page, so a code sample that merely looks like an image can raise
 * the note, and that is harmless. What shows as an image is decided by the renderers, never by this.
 */
export function mentionsAnImage(...texts: unknown[]): boolean {
  return texts.some((text) => typeof text === 'string' && /!\[[^\]]*\][([]|<img[\s/>]/i.test(text));
}
