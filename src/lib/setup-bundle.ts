/**
 * The setup bundle's per-project folder, and the one way a person's value is written into its config.yml.
 * The folder was renamed from `.hadron` to `.amalit` in #3542. The constant builds every path and line the bundle writes in
 * code; the static assets (`hadron-instructions.md`, `config.sample.yml`) spell the folder out and are pinned by their own tests.
 */

/** The folder the bundle writes at the project root. The tools still read a `.hadron` folder when there is no `.amalit` one. */
export const SETUP_BUNDLE_DIR = '.amalit';

/**
 * A value as a YAML double-quoted string, for every person-chosen value in the bundle's config.yml. JSON.stringify writes
 * the quote, the backslash and the control characters as escapes YAML reads back the same; the three line separators it
 * leaves raw (U+0085, U+2028, U+2029) and DEL are escaped here, since YAML folds or rejects them.
 */
export function yamlDoubleQuoted(value: string): string {
  return JSON.stringify(value).replace(/[\u007f\u0085\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
