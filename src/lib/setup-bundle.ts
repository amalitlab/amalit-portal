/**
 * The setup bundle's per-project folder, and the one way a person's value is written into its config.yml.
 * The folder was renamed from `.hadron` to `.amalit` in #3542; one constant means the next rename is one line.
 */

/** The folder the bundle writes at the project root. The tools still read a `.hadron` folder when there is no `.amalit` one. */
export const SETUP_BUNDLE_DIR = '.amalit';

/** A value as a YAML double-quoted string: backslash and quote escaped, a line break written as `\n`, so no value can end the string early. */
export function yamlDoubleQuoted(value: string): string {
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  return `"${escaped}"`;
}
