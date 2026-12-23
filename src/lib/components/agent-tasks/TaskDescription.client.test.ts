import { afterEach, describe, expect, it } from 'vitest';
import DOMPurify from 'dompurify';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import TaskDescription from './TaskDescription.svelte';

const mounts: Array<() => void> = [];
async function show(text: string): Promise<HTMLElement> {
  const m = mountComponent(TaskDescription, { text });
  mounts.push(m.unmount);
  await Promise.resolve();
  flushSync();
  return m.target.querySelector('[data-testid="task-description"]') as HTMLElement;
}
afterEach(() => mounts.splice(0).forEach((u) => u()));

describe('TaskDescription (portal#3572)', () => {
  it('renders heading, list, code block and link as elements', async () => {
    const el = await show('# Title\n\n- one\n- two\n\n```\ncode\n```\n\n[docs](https://example.com/x)');
    expect(el.querySelector('h3')?.textContent).toBe('Title'); // the page's own h1 and h2 come first: see the demotion test
    expect(el.querySelectorAll('li')).toHaveLength(2);
    expect(el.querySelector('pre code')?.textContent).toContain('code');
    expect(el.querySelector('a[href="https://example.com/x"]')?.textContent).toBe('docs');
  });
  it('styles the demoted h5 and h6 so ### and ###### do not read as body text (#3610)', async () => {
    // the description's headings move down two levels, so `###` becomes an h5 and `######` stays an h6
    const el = await show('### small\n\n###### smaller');
    expect(el.querySelector('h5')?.textContent).toBe('small');
    expect(el.querySelector('h6')?.textContent).toBe('smaller');
    // jsdom does not apply the stylesheet, so this pins the class strings that carry the rule, not a rendered weight
    // the prose theme styles h1 to h4 only: the container names the weight for the two it leaves bare
    expect(el.className).toContain('prose-h5:font-semibold');
    expect(el.className).toContain('prose-h6:font-semibold');
  });
  it('keeps colspan and rowspan on table cells, and nothing else on them', async () => {
    const el = await show('<table><tbody><tr><td colspan="2" rowspan="3" style="color:red" onclick="x()">a</td></tr></tbody></table>');
    const td = el.querySelector('td') as HTMLElement;
    expect(td.getAttribute('colspan')).toBe('2');
    expect(td.getAttribute('rowspan')).toBe('3');
    expect([...td.attributes].map((a) => a.name).sort()).toEqual(['colspan', 'rowspan']);
  });
  it('drops script, handlers, style, class, images, forms and non-web links, in the rendered DOM', async () => {
    const el = await show([
      'hi <script>window.__pwn = 1</script>',
      '<img src="https://evil.example/b.png" onerror="window.__pwn = 2">',
      '<style>body { display: none }</style>',
      '<div class="fixed inset-0 z-50 bg-white" style="position:fixed;inset:0">cover</div>',
      '<form method="POST" action="?/delete"><input name="x"><button type="submit">go</button></form>',
      '<a href="javascript:alert(1)">js</a> <a href="data:text/html,x">data</a> [md](javascript:alert(2))',
      '![pixel](https://evil.example/p.png)',
    ].join('\n\n'));
    expect(el.querySelector('script, img, style, form, input, button, iframe')).toBeNull();
    expect(el.querySelector('[class], [style], [onerror]')).toBeNull();
    for (const a of el.querySelectorAll('a')) expect(a.getAttribute('href') ?? '').not.toMatch(/^(javascript|data):/i);
    expect(el.textContent).toContain('cover');
  });
  it('refuses a backslash after the slash, which browsers read as //', async () => {
    // raw HTML: markdown would percent-encode the backslash before the sanitizer saw it
    const el = await show('<a href="/\\evil.example/z">x</a> <a href="/\\\\evil.example/z">y</a> <a href="/ok">z</a>');
    expect(el.querySelectorAll('a[href]').length).toBe(1);
    expect(el.querySelector('a[href="/ok"]')).not.toBeNull();
  });
  it('opens links in a new tab without opener, and keeps web, mail and portal links only', async () => {
    const el = await show('[a](https://example.com/x) [b](mailto:a@b.co) [c](/app/u/hrn%3Anode%3Aacme.com%3Akb%3Ax) [d](//evil.example/y)');
    const links = [...el.querySelectorAll('a')];
    for (const a of links.filter((l) => l.hasAttribute('href'))) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(el.querySelector('a[href="https://example.com/x"]')).not.toBeNull();
    expect(el.querySelector('a[href="mailto:a@b.co"]')).not.toBeNull();
    expect(el.querySelector('a[href^="/app/u/"]')).not.toBeNull();
    expect(el.querySelector('a[href^="//"]')).toBeNull();
  });
  it('keeps single line breaks and links bare URLs in plain text', async () => {
    const el = await show('line one\nsee https://example.com/a\nline three');
    expect(el.querySelectorAll('br').length).toBe(2);
    expect(el.querySelector('a[href="https://example.com/a"]')).not.toBeNull();
  });
  it('demotes the headings of a description below the page\'s own h1 and h2, to h6 at most', async () => {
    const el = await show('# one\n\n## two\n\n### three\n\n#### four\n\n##### five\n\n###### six');
    expect([...el.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => [h.tagName, h.textContent])).toEqual([
      ['H3', 'one'],
      ['H4', 'two'],
      ['H5', 'three'],
      ['H6', 'four'],
      ['H6', 'five'],
      ['H6', 'six'],
    ]);
    expect(el.querySelector('h1, h2')).toBeNull();
  });
  it('shows a link whose href was refused as plain text, not as a link', async () => {
    const el = await show('<a href="javascript:alert(1)">js</a> and [ok](https://example.com/x)');
    const dead = [...el.querySelectorAll('a')].find((a) => a.textContent === 'js');
    expect(dead).toBeDefined();
    expect(dead!.hasAttribute('href')).toBe(false);
    expect(el.querySelector('a[href="https://example.com/x"]')).not.toBeNull(); // the live link beside it keeps its href
    // not coloured or underlined like the live link beside it: the class marks it for the stylesheet
    expect(el.className).toContain('[&_a:not([href])]:no-underline');
    expect(el.className).toContain('[&_a:not([href])]:text-inherit');
  });
  it('renders a wikilink as the reference as written, with no title looked up', async () => {
    const urn = 'hrn:node:acme.com:kb:secret-plan';
    const el = await show(`see [[${urn}]] and [[${urn}|the plan]]`);
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => a.textContent)).toEqual([urn, 'the plan']);
    for (const a of links) expect(a.getAttribute('href')).toContain('/app/u/');
    expect(el.textContent).not.toMatch(/Unresolved reference/);
  });
  it('removes its hook: a later sanitize of the page adds no target to a link', async () => {
    await show('[a](https://example.com/x)');
    const later = DOMPurify.sanitize('<a href="https://example.com/y">y</a>');
    expect(later).not.toContain('target');
    expect(later).not.toContain('noopener');
  });
  it('is an empty container for empty text', async () => {
    const el = await show('');
    expect(el.textContent).toBe('');
    expect(el.children).toHaveLength(0);
  });
});
