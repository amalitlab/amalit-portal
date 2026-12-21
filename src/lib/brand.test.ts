import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND } from './brand';
import { t } from './i18n/t';

// The product name and the portal and docs origins are written once, in
// brand.ts (#3543). Comments may name them; shipped code may not.

const root = fileURLToPath(new URL('../../', import.meta.url));
const SKIPPED_DIRS = ['src/lib/gql', 'src/lib/test'];
const NOT_SCANNED = /\.(png|ico)$|\.(test|spec)\.[cm]?[jt]s$/;

/** Drops comments. An opener counts only after a space, a line start or
 *  punctuation, so `https://` and `image/*` are left alone. */
function code(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[\s{}(;,])\/\*[\s\S]*?\*\//gm, '$1')
    .replace(/(^|[\s{}(;,])\/\/.*$/gm, '$1');
}

function shippedFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return SKIPPED_DIRS.includes(path) ? [] : shippedFiles(path);
    return NOT_SCANNED.test(entry.name) || path === 'src/lib/brand.ts' ? [] : [path];
  });
}

const written = (pattern: RegExp) =>
  shippedFiles('src').filter((file) => pattern.test(code(readFileSync(join(root, file), 'utf8'))));

describe('the product name and origins', () => {
  it('ignores comments but not strings that look like them', () => {
    expect(code('// Amalit\n/* Amalit */\n<!-- Amalit -->\nx(); // Amalit')).not.toContain('Amalit');
    expect(code("a = 'https://docs.amalit.ai'; accept = 'image/*'; b = 'Amalit';")).toContain("b = 'Amalit'");
    expect(code("a = 'https://docs.amalit.ai';")).toContain('docs.amalit.ai');
  });

  it('writes the name nowhere but brand.ts', () => {
    expect(written(/\bAmalit\b/), 'Use BRAND, or {brand} in a t() message.').toEqual([]);
  });

  it('writes the portal and docs origins nowhere but brand.ts', () => {
    expect(written(/\b(us|docs)\.amalit\.ai\b/), 'Use PORTAL_ORIGIN or DOCS_ORIGIN.').toEqual([]);
  });

  it('fills {brand} in a message, with or without other values', () => {
    expect(t('x', 'About {brand}')).toBe(`About ${BRAND}`);
    expect(t('x', '{brand} and {other}', { other: 'you' })).toBe(`${BRAND} and you`);
    expect(t('x', 'See {link}.')).toBe('See {link}.');
  });

  it('names the installed app after the product', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'static/manifest.json'), 'utf8'));
    expect([manifest.name, manifest.short_name]).toEqual([BRAND, BRAND]);
  });
});
