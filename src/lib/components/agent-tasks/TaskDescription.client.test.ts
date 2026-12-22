import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import TaskDescription from './TaskDescription.svelte';

const mounts: Array<() => void> = [];
async function show(text: string): Promise<HTMLElement> {
  const m = mountComponent(TaskDescription, { text });
  mounts.push(m.unmount);
  await Promise.resolve();
  const { flushSync } = await import('svelte');
  flushSync();
  return m.target.querySelector('[data-testid="task-description"]') as HTMLElement;
}
afterEach(() => mounts.splice(0).forEach((u) => u()));

describe('TaskDescription (portal#3572)', () => {
  it('renders heading, list, code block and link as elements', async () => {
    const el = await show('# Title\n\n- one\n- two\n\n```\ncode\n```\n\n[docs](https://example.com/x)');
    expect(el.querySelector('h1')?.textContent).toBe('Title');
    expect(el.querySelectorAll('li')).toHaveLength(2);
    expect(el.querySelector('pre code')?.textContent).toContain('code');
    expect(el.querySelector('a[href="https://example.com/x"]')?.textContent).toBe('docs');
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
  it('is an empty container for empty text', async () => {
    expect((await show('')).innerHTML.trim()).toBe('');
  });
});
