import { describe, expect, it } from 'vitest';
import { inspectSource } from './test-palette';

const crlf = (text: string) => text.replace(/\n/g, '\r\n');
const fence = '```js\nconst a = 1;\n```';
const tag = '<p class="text&#45;sm">x</p>';
const weakTag = '<p class="text&#45;amber&#45;700">x</p>';
const kinds = (source: string) => inspectSource('src/x.md', source).map((finding) => finding.kind);

describe('an unmappable Markdown code token does not poison unrelated classes', () => {
  it('reports nothing for a uniquely located encoded class beside a CRLF fence', () => {
    expect(inspectSource('src/x.md', crlf(`${tag}\n\n${fence}\n`))).toEqual([]);
    expect(inspectSource('src/x.md', crlf(`${fence}\n\n${tag}\n`))).toEqual([]);
  });
  it('still reports a weak encoded token beside a CRLF fence', () => {
    expect(kinds(crlf(`${weakTag}\n\n${fence}\n`))).toEqual(['weak']);
  });
  it('matches the LF behaviour', () => {
    expect(inspectSource('src/x.md', `${tag}\n\n${fence}\n`)).toEqual([]);
    expect(kinds(`${weakTag}\n\n${fence}\n`)).toEqual(['weak']);
  });
});

describe('controls stay unresolved beside an unmappable code token', () => {
  it('a spelling that occurs more than once', () => {
    expect(kinds(crlf(`${tag}\n\n${tag}\n\n${fence}\n`))).toContain('unresolved');
  });
  it('a duplicated spelling inside code', () => {
    expect(kinds(crlf(`> \`\`\`html\n> ${tag}\n> \`\`\`\n>\n> <div>\n> ${tag}\n> </div>\n\n${fence}\n`))).toContain('unresolved');
    expect(kinds(crlf(`> \`\`\`html\n> ${tag}\n> \`\`\`\n>\n> ${tag}\n\n${fence}\n`))).toContain('unresolved');
  });
  it('a duplicated spelling inside a comment', () => {
    expect(kinds(crlf(`<!-- ${tag} -->\n\n${tag}\n\n${fence}\n`))).toContain('unresolved');
  });
  it('a multi-line attribute', () => {
    expect(kinds(crlf(`<p class="text-\n&#97;mber-600">x</p>\n\n${fence}\n`))).toContain('unresolved');
    expect(kinds(crlf(`<!-- class="text-\n&#97;mber-600" -->\n\n> <p class="text-\n> &#97;mber-600">x</p>\n\n${fence}\n`))).toContain('unresolved');
  });
  it('a unique spelling that only matches inside a CRLF fence (tab-expanded live attribute)', () => {
    const source = crlf('- item\n\n\t<p class\t=\t"text&#45;sm">x</p>\n\n' + 'filler paragraph\n\n'.repeat(80) + '```js\n<p class    =    "text&#45;sm">y</p>\n```\n');
    const found = inspectSource('src/x.md', source);
    expect(found.map((finding) => finding.signature)).toEqual([expect.stringMatching(/^ambiguous Markdown class @ .*text&#45;sm/)]);
  });
  it('a code token that cannot be located in the source at all', () => {
    const source = '- item\r\n\r\n\t```js\r\n\tconst a = 1;\r\n\t```\r\n\r\n<p class="text&#45;sm">x</p>\r\n';
    // The live tag is CRLF, so its token cannot be located and only the
    // attribute fallback (and its unmapped-code refusal) can judge it.
    expect(inspectSource('src/x.md', source).map((finding) => finding.signature)).toEqual([expect.stringMatching(/^ambiguous Markdown class @ .*text&#45;sm/)]);
  });
});
