import { describe, expect, it } from 'vitest';
import type { Finding } from './amber-guard';
import { inspectSource } from './test-palette';

// Expected complete findings are hand-written: these are observable controls,
// not a second implementation of marked's token/source mapping.
const file = 'src/x.md';
const tag = '<span class="hover&#58;text-amber-600">x</span>';
const encoded: Finding = { file, kind: 'weak', signature: 'encoded text-amber-600 @ class="hover&#58;text-amber-600"' };
const raw = (line: string): Finding => ({ file, kind: 'weak', signature: `text-amber-600 @ ${line}` });
const ambiguous: Finding = { file, kind: 'unresolved', signature: 'ambiguous Markdown class @ class="hover&#58;text-amber-600"' };

const fixtures: { name: string; source: string; expected: Finding[] }[] = [
  { name: 'live tag', source: `Live ${tag}`, expected: [encoded] },
  { name: 'comment then live', source: `<!-- Example ${tag} -->\n\nLive ${tag}`, expected: [encoded, raw(`<!-- Example ${tag} -->`)] },
  { name: 'fenced example then live', source: `\`\`\`html\nExample ${tag}\n\`\`\`\n\nLive ${tag}`, expected: [encoded, raw(`Example ${tag}`)] },
  { name: 'live then fenced example with CRLF', source: `Live ${tag}\r\n\r\n\`\`\`html\r\nExample ${tag}\r\n\`\`\``, expected: [encoded, raw(`Example ${tag}`)] },
  { name: 'inline code then live', source: `\`${tag}\`\n\nLive ${tag}`, expected: [encoded, raw(`\`${tag}\``)] },
  { name: 'nested fence and live duplicate fail closed', source: `> \`\`\`html\n> ${tag}\n> \`\`\`\n>\n> <div>\n> ${tag}\n> </div>`, expected: [ambiguous, raw(`> ${tag}`), raw(`> ${tag}`)] },
  // The mapped code/comment range precedes a nested live tag whose enclosing
  // marked token has no direct source offset. The attribute itself is unique.
  { name: 'fenced code followed by nested live', source: `\`\`\`text\nhello\n\`\`\`\n\n> <div>\n> ${tag}\n> </div>`, expected: [encoded] },
  { name: 'comment followed by nested live', source: `<!-- example -->\n\n> <div>\n> ${tag}\n> </div>`, expected: [encoded] },
  { name: 'tilde fence followed by nested live', source: `~~~text\nhello\n~~~\n\n> <div>\n> ${tag}\n> </div>`, expected: [encoded] },
  { name: 'indented code followed by nested live', source: `    hello\n\n> <div>\n> ${tag}\n> </div>`, expected: [encoded] },
  { name: 'tab-indented code followed by nested live', source: `\thello\n\n> <div>\n> ${tag}\n> </div>`, expected: [encoded] },
  { name: 'multibyte prefix before code and nested live', source: `🐋 café\n\n\`\`\`text\nhello\n\`\`\`\n\n> <div>\n> ${tag}\n> </div>`, expected: [encoded] },
  { name: 'blockquote with CRLF', source: `> <div>\r\n> ${tag}\r\n> </div>`, expected: [encoded] },
  { name: 'list-nested live tag', source: `- <div>\n  ${tag}\n  </div>`, expected: [encoded] },
  { name: 'harmless list and fenced example', source: '- ```html\n  example\n  ```\n\n  <div class="row">\n  <br><br>\n  </div>', expected: [] },
];

describe('Markdown exclusion mapping corpus (#3264)', () => {
  it.each(fixtures)('$name', ({ source, expected }) => {
    const ordered = (xs: Finding[]) => [...xs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    expect(ordered(inspectSource(file, source))).toEqual(ordered(expected));
  });
});
