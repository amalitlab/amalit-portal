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
  it('does not run or show raw HTML and script', async () => {
    const el = await show('hi <script>window.__pwn = 1</script><img src=x onerror="window.__pwn = 2"> <a href="javascript:alert(1)">x</a>');
    expect(el.querySelector('script')).toBeNull();
    expect(el.innerHTML).not.toMatch(/onerror|javascript:/i);
    expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined();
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
