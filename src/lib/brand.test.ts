import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND } from './brand';
import { t } from './i18n/t';

// The product name and the portal and docs origins are written once, in
// brand.ts (#3543). Comments may name them; shipped code may not.

const root = fileURLToPath(new URL('../../', import.meta.url));
const SCANNED_DIRS = ['src', 'static'];
const SKIPPED_DIRS = ['src/lib/gql', 'src/lib/test'];
// Files that may name the product: brand.ts defines it; the manifest cannot import
// it and is held to BRAND by its own test below. The manifest is exempt from the
// name scan only: an origin written there is still caught (#3571).
const MAY_NAME_IT = ['src/lib/brand.ts', 'static/manifest.json'];
const MAY_WRITE_A_HOST = ['src/lib/brand.ts'];
const TESTS = /\.(test|spec)\.[cm]?[jt]s$/;
const TEXT = /\.(?:[cm]?[jt]s|svelte|html|css|md|json|ya?ml|svg|txt|xml|webmanifest)$/;
const BINARY = /\.(?:png|ico|jpe?g|gif|webp|woff2?)$/;

/** Drops comments from script text. Strings are copied whole, so a `//` or
 *  `/*` inside one stays; `https://` in a string is never a comment. A quote
 *  ends at a line break (except a template literal), which bounds the damage
 *  if a regex literal holding a quote throws the walk off. A regex literal is
 *  not recognised either: one ending in `\/\/` reads as a line comment and drops
 *  the rest of its line, so a brand literal later on that line goes unscanned
 *  (#3571). `lineComments` is
 *  false for CSS, which has no `//` comment. */
export function stripScript(src: string, lineComments = true): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && (c === '`' || src[j] !== '\n')) j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (lineComments && c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** Drops comments by file type. Script comments go only inside script (a
 *  `.ts` file, or a `<script>` block), CSS comments only inside style; the text
 *  of a page is never stripped, so `<p>Visit us // Amalit</p>` is scanned. */
export function code(file: string, text: string): string {
  const html = (t: string) => t.replace(/<!--[\s\S]*?-->/g, '');
  if (/\.[cm]?[jt]s$/.test(file)) return stripScript(text);
  if (/\.css$/.test(file)) return stripScript(text, false);
  if (/\.(svelte|html)$/.test(file)) {
    return html(
      text
        .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g, (_, open, body, close) => open + stripScript(body) + close)
        .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/g, (_, open, body, close) => open + stripScript(body, false) + close),
    );
  }
  return /\.(md|svg|xml)$/.test(file) ? html(text) : text;
}

function files(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return SKIPPED_DIRS.includes(path) ? [] : files(path);
    return TESTS.test(entry.name) ? [] : [path];
  });
}

const shipped = SCANNED_DIRS.flatMap(files);
const texts = new Map(shipped.filter((f) => TEXT.test(f)).map((f) => [f, code(f, readFileSync(join(root, f), 'utf8'))]));

/** The files whose text matches `pattern`, leaving out the `exempt` ones. */
export const writtenIn = (scanned: Map<string, string>, pattern: RegExp, exempt: string[]) =>
  [...scanned].filter(([file, text]) => !exempt.includes(file) && pattern.test(text)).map(([file]) => file);

const written = (pattern: RegExp, exempt: string[]) => writtenIn(texts, pattern, exempt);

describe('the product name and origins', () => {
  it('drops comments in script and style, nowhere else', () => {
    expect(code('a.ts', '// Amalit\n/* Amalit */\nx(); // Amalit')).not.toContain('Amalit');
    expect(code('a.svelte', '<script>\n  // Amalit\n  let x; /* Amalit */\n</script>\n<style>\n  /* Amalit */\n</style>\n<!-- Amalit -->')).not.toContain('Amalit');
    expect(code('a.css', '/* Amalit */ a { color: red }')).not.toContain('Amalit');
    expect(code('a.md', '<!-- Amalit -->')).not.toContain('Amalit');
  });

  it('keeps a literal after a // or /* in a string', () => {
    expect(code('a.ts', "const a = 'Visit us // Amalit';")).toContain('Amalit');
    expect(code('a.ts', 'const a = "x /* y */ Amalit";')).toContain('Amalit');
    expect(code('a.ts', 'const a = `us // ${x} Amalit`;')).toContain('Amalit');
    expect(code('a.ts', "const a = 'https://docs.amalit.ai'; const m = 'image/*'; const b = 'Amalit';")).toContain("b = 'Amalit'");
    expect(code('a.ts', "const a = 'it\\'s // Amalit';")).toContain('Amalit');
  });

  it('keeps a literal after a // or /* in the text of a page', () => {
    expect(code('a.svelte', '<p>Visit us // Amalit</p>')).toContain('Amalit');
    expect(code('a.svelte', '<p>Visit us /* Amalit */</p>')).toContain('Amalit');
    expect(code('a.svelte', "<script>\n  const a = 'us // Amalit';\n</script>")).toContain('Amalit');
    expect(code('a.html', '<p>Amalit // is here</p>')).toContain('Amalit');
  });

  it('still drops a comment that follows code on the same line', () => {
    expect(code('a.ts', "const a = 'x'; // Amalit")).not.toContain('Amalit');
    expect(code('a.ts', "const a = 'x'; /* Amalit */ const b = 1;")).not.toContain('Amalit');
  });

  it('knows every file type it scans', () => {
    const unknown = shipped.filter((file) => !TEXT.test(file) && !BINARY.test(file));
    expect(unknown, 'Add the extension to TEXT (scanned) or BINARY (not).').toEqual([]);
  });

  it('scans the files it means to', () => {
    expect([...texts.keys()]).toEqual(expect.arrayContaining(['src/app.css', 'static/img/amalit-workmark.svg']));
    expect(texts.size).toBeGreaterThan(500);
  });

  it('writes the name nowhere but brand.ts', () => {
    expect(written(/\bAmalit\b/, MAY_NAME_IT), 'Use BRAND, or {brand} in a t() message.').toEqual([]);
  });

  it('writes an amalit.ai host nowhere but brand.ts', () => {
    expect(written(/\bamalit\.ai\b/i, MAY_WRITE_A_HOST), 'Use PORTAL_ORIGIN or DOCS_ORIGIN.').toEqual([]);
  });

  it('scans the manifest for a host, and for no more than that', () => {
    expect(texts.has('static/manifest.json')).toBe(true);
    const manifest = new Map([['static/manifest.json', '{ "start_url": "https://app.amalit.ai/" }']]);
    expect(writtenIn(manifest, /\bamalit\.ai\b/i, MAY_WRITE_A_HOST)).toEqual(['static/manifest.json']);
    const named = new Map([['static/manifest.json', '{ "name": "Amalit" }']]);
    expect(writtenIn(named, /\bAmalit\b/, MAY_NAME_IT)).toEqual([]);
    expect(writtenIn(named, /\bamalit\.ai\b/i, MAY_WRITE_A_HOST)).toEqual([]);
  });

  it('has a known limit: a regex literal ending in // hides the rest of its line', () => {
    expect(code('a.ts', "const r = /a\\/\\//; const b = 'Amalit';")).not.toContain('Amalit');
  });

  it('fills {brand} in a message, with or without other values', () => {
    expect(t('x', 'About {brand}')).toBe(`About ${BRAND}`);
    expect(t('x', '{brand} and {other}', { other: 'you' })).toBe(`${BRAND} and you`);
    expect(t('x', 'See {link}.')).toBe('See {link}.');
  });

  it('does not let a caller replace {brand}', () => {
    expect(t('x', 'About {brand}', { brand: 'Other' })).toBe(`About ${BRAND}`);
  });

  it('names the installed app after the product', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'static/manifest.json'), 'utf8'));
    expect([manifest.name, manifest.short_name]).toEqual([BRAND, BRAND]);
  });
});
