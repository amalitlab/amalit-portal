// portal#3590: the clamped block of described words is a scroll area, so a keyboard user must be able to reach it and be told what it is.
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import DescribedWords from './DescribedWords.svelte';

const WORDS = 'Read the Sentry logs of the project\n'.repeat(40);
let m: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { m?.unmount(); m = undefined; });
const show = (props: Record<string, unknown>) => {
  m = mountComponent(DescribedWords as never, { words: WORDS, caption: false, explain: false, ...props } as never);
  return m.target;
};
const words = (t: HTMLElement) => t.querySelector('[data-testid="described-words"]') as HTMLElement;

describe('DescribedWords clamped (the My grants cell)', () => {
  it('is a tab stop with an accessible name, so a keyboard user can scroll it', () => {
    const el = words(show({ clamp: true }));
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('aria-label')).toBe('Described in words');
    el.focus();
    expect(document.activeElement).toBe(el);
  });

  it('shows a focus ring that is visible to the keyboard', () => {
    expect(words(show({ clamp: true })).className).toMatch(/focus-visible:(outline|ring)/);
  });

  it('still clamps the height and scrolls, and shows the words as written', () => {
    const el = words(show({ clamp: true }));
    expect(el.className).toContain('max-h-32');
    expect(el.className).toContain('overflow-y-auto');
    expect(el.textContent).toBe(WORDS);
  });
});

describe('DescribedWords not clamped', () => {
  it('is plain text: not a tab stop and not labelled', () => {
    const el = words(show({ clamp: false }));
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.hasAttribute('aria-label')).toBe(false);
    expect(el.className).not.toContain('max-h-32');
    expect(el.className).not.toContain('overflow-y-auto');
    expect(el.textContent).toBe(WORDS);
  });
});

describe('both modes show the words the same way', () => {
  it.each([true, false])('clamp=%s: one quoted block, pre-wrap, direction auto and an isolated bidi context', (clamp) => {
    const t = show({ clamp });
    expect(t.querySelectorAll('[data-testid="described-words"]')).toHaveLength(1);
    const el = words(t);
    expect(el.tagName).toBe('BLOCKQUOTE');
    expect(el.getAttribute('dir')).toBe('auto');
    for (const c of ['whitespace-pre-wrap', 'break-words', '[unicode-bidi:isolate]', 'border-l-2']) expect(el.className, c).toContain(c);
  });

  it('words that cannot be read: a plain message and nothing to focus', () => {
    const t = show({ words: null, clamp: true });
    expect(t.querySelector('[data-testid="described-words-unavailable"]')).not.toBeNull();
    expect(t.querySelector('[tabindex]')).toBeNull();
  });
});
