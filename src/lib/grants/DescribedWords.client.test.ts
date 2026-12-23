// portal#3590 / #3605: the clamped block of described words is a scroll area. It is a tab stop only when there is something
// to scroll (re-measured when its size changes), it is named by its row, and its focus ring shows in both themes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import DescribedWords from './DescribedWords.svelte';

const WORDS = 'Read the Sentry logs of the project\n'.repeat(40);
let m: ReturnType<typeof mountComponent> | undefined;

/**
 * What the block measures: jsdom has no layout, so the sizes are the test's. They are stubbed on `Element.prototype` and not on the
 * one element because the block does not exist until the component has mounted; every element reads the same numbers, and the
 * component measures only its own block, so one set is enough. `beforeEach` resets it and `afterEach` restores the prototype.
 */
const geometry = { scrollHeight: 0, clientHeight: 0, scrollWidth: 0, clientWidth: 0, reads: 0 };
/** The ResizeObservers the component made, and what each was asked. */
const observers: Array<{ callback: () => void; observed: Element[]; disconnected: number }> = [];

beforeEach(() => {
  geometry.scrollHeight = 0;
  geometry.clientHeight = 0;
  geometry.scrollWidth = 0;
  geometry.clientWidth = 0;
  geometry.reads = 0;
  observers.length = 0;
  /** `reads` counts every read of the four sizes, so a test can see that nothing measures the block after teardown, whichever size a measure reads first. */
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => { geometry.reads += 1; return geometry.scrollHeight; });
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => { geometry.reads += 1; return geometry.clientHeight; });
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => { geometry.reads += 1; return geometry.scrollWidth; });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => { geometry.reads += 1; return geometry.clientWidth; });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      entry = { callback: () => {}, observed: [] as Element[], disconnected: 0 };
      constructor(callback: () => void) {
        this.entry.callback = callback;
        observers.push(this.entry);
      }
      observe(el: Element) { this.entry.observed.push(el); }
      unobserve() {}
      disconnect() { this.entry.disconnected += 1; }
    },
  );
});
afterEach(() => {
  m?.unmount();
  m = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const overflowing = () => { geometry.scrollHeight = 640; geometry.clientHeight = 128; };
const short = () => { geometry.scrollHeight = 40; geometry.clientHeight = 40; };
const show = (props: Record<string, unknown>) => {
  m = mountComponent(DescribedWords as never, { words: WORDS, caption: false, explain: false, ...props } as never);
  flushSync();
  return m.target;
};
const words = (t: HTMLElement) => t.querySelector('[data-testid="described-words"]') as HTMLElement;
/** The browser calls the observer when the block's size changes. */
const resized = () => { observers.forEach((o) => o.callback()); flushSync(); };

describe('DescribedWords clamped (the My grants cell): a tab stop only when there is something to scroll', () => {
  it('a block that overflows is a tab stop with an accessible name, so a keyboard user can scroll it', () => {
    overflowing();
    const el = words(show({ clamp: true }));
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('aria-label')).toBe('Described in words');
    el.focus();
    expect(document.activeElement).toBe(el);
  });

  it('a block with nothing to scroll is not a tab stop, and still says what it is', () => {
    short();
    const el = words(show({ clamp: true }));
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Described in words');
    expect(el.className).toContain('max-h-32');
    expect(el.textContent).toBe(WORDS);
  });

  it('is measured again when its size changes: a short block that grows becomes a stop, and stops being one when it shrinks', () => {
    short();
    const el = words(show({ clamp: true }));
    expect(el.hasAttribute('tabindex')).toBe(false);
    overflowing();
    resized();
    expect(el.getAttribute('tabindex')).toBe('0');
    short();
    resized();
    expect(el.hasAttribute('tabindex')).toBe(false);
  });

  it('watches the block itself, and stops watching when it is torn down', () => {
    overflowing();
    const el = words(show({ clamp: true }));
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([el]);
    expect(observers[0].disconnected).toBe(0);
    m!.unmount();
    m = undefined;
    expect(observers[0].disconnected).toBe(1);
  });

  it('without a ResizeObserver it is still measured once, and an overflowing block stays reachable', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    overflowing();
    expect(words(show({ clamp: true })).getAttribute('tabindex')).toBe('0');
  });

  it('changed words are measured again, also where nothing observes the size', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    short();
    const props = reactiveProps({ words: 'one line', caption: false, explain: false, clamp: true } as Record<string, unknown>);
    m = mountComponent(DescribedWords as never, props as never);
    flushSync();
    const el = words(m.target);
    expect(el.hasAttribute('tabindex')).toBe(false);
    overflowing();
    props.words = WORDS;
    flushSync();
    expect(el.getAttribute('tabindex')).toBe('0');
  });

  it('an unclamped block is plain text: no observer, not a tab stop, not labelled', () => {
    overflowing();
    const el = words(show({ clamp: false }));
    expect(observers).toHaveLength(0);
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.hasAttribute('aria-label')).toBe(false);
    expect(el.className).not.toContain('max-h-32');
    expect(el.className).not.toContain('overflow-y-auto');
    expect(el.textContent).toBe(WORDS);
  });
});

describe('DescribedWords clamped: reach and re-measuring (portal#3611)', () => {
  // The words of a block that overflows must stay out of nobody's reach (hrn:node:hadronmemory.com:specs:cor:acl:140:02, WCAG 2.1.1),
  // and a block that has nothing to scroll must not be a stop. Each case below is one way the measure could be wrong.

  it('a block that overflows sideways only is a tab stop too', () => {
    short();
    geometry.scrollWidth = 900;
    geometry.clientWidth = 300;
    expect(words(show({ clamp: true })).getAttribute('tabindex')).toBe('0');
  });

  describe('a late font changes the content and not the size of the box', () => {
    // The ResizeObserver sees the box only. A web font that loads later can make the text taller inside a box of the same size.
    const fonts = new EventTarget() as EventTarget & { ready: Promise<unknown> };
    beforeEach(() => {
      fonts.ready = Promise.resolve();
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    });
    afterEach(() => {
      delete (document as unknown as Record<string, unknown>).fonts;
    });

    it('is measured again when the fonts have loaded', () => {
      short();
      const el = words(show({ clamp: true }));
      expect(el.hasAttribute('tabindex')).toBe(false);
      overflowing();
      fonts.dispatchEvent(new Event('loadingdone'));
      flushSync();
      expect(el.getAttribute('tabindex')).toBe('0');
    });

    it('stops listening to the fonts when it is torn down, and measures nothing after that', () => {
      const removed = vi.spyOn(fonts, 'removeEventListener');
      short();
      show({ clamp: true });
      m!.unmount();
      m = undefined;
      expect(removed).toHaveBeenCalledWith('loadingdone', expect.any(Function));
      const before = geometry.reads;
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(geometry.reads).toBe(before);
    });

    it('is measured once the fonts are ready, if they were not at mount', async () => {
      let ready!: () => void;
      const promise = new Promise<void>((resolve) => { ready = resolve; });
      fonts.ready = promise;
      short();
      const el = words(show({ clamp: true }));
      expect(el.hasAttribute('tabindex')).toBe(false);
      overflowing();
      ready();
      await promise; // the component's own .then was attached first, so it has run by the time this resumes
      flushSync();
      expect(el.getAttribute('tabindex')).toBe('0');
    });

    it('fonts that become ready after it was torn down are not measured against', async () => {
      let ready!: () => void;
      const promise = new Promise<void>((resolve) => { ready = resolve; });
      fonts.ready = promise;
      short();
      show({ clamp: true });
      m!.unmount();
      m = undefined;
      const before = geometry.reads;
      ready();
      await promise;
      expect(geometry.reads).toBe(before);
    });

    it('is measured again also where nothing observes the size', () => {
      vi.stubGlobal('ResizeObserver', undefined);
      short();
      const el = words(show({ clamp: true }));
      overflowing();
      fonts.dispatchEvent(new Event('loadingdone'));
      flushSync();
      expect(el.getAttribute('tabindex')).toBe('0');
    });
  });

  describe('a focused block that stops overflowing (decision: it stays a stop while it has focus)', () => {
    // Dropping the tabindex under the focus makes a browser move focus to the body, and a keyboard user who was scrolling the words
    // loses their place. The stop is kept while the block is the active element and goes when focus leaves it: reach is not lost
    // (a block that overflows is always a stop), and a short block does not stay one.
    it('keeps its tab stop, and its focus, while it has focus', () => {
      overflowing();
      const el = words(show({ clamp: true }));
      el.focus();
      expect(document.activeElement).toBe(el);
      short();
      resized();
      expect(el.getAttribute('tabindex')).toBe('0');
      expect(document.activeElement).toBe(el);
    });

    it('stops being a stop once focus has left it', () => {
      overflowing();
      const el = words(show({ clamp: true }));
      el.focus();
      short();
      resized();
      el.blur();
      flushSync();
      expect(el.hasAttribute('tabindex')).toBe(false);
    });

    it('a block that still overflows stays a stop after focus leaves it', () => {
      overflowing();
      const el = words(show({ clamp: true }));
      el.focus();
      el.blur();
      flushSync();
      expect(el.getAttribute('tabindex')).toBe('0');
    });
  });

  describe('a block that was focused and is then unclamped or removed does not stay a stop (portal#3616)', () => {
    // A browser does not always fire blur when an element is removed or loses its tabindex, so "has focus" must not outlive the block.
    it('unclamped while focused, then clamped again with nothing to scroll: not a stop', () => {
      overflowing();
      const props = reactiveProps({ words: WORDS, caption: false, explain: false, clamp: true } as Record<string, unknown>);
      m = mountComponent(DescribedWords as never, props as never);
      flushSync();
      words(m.target).focus();
      props.clamp = false;
      flushSync();
      short();
      props.clamp = true;
      flushSync();
      expect(words(m.target).hasAttribute('tabindex')).toBe(false);
    });

    it('words that become unreadable while focused, then readable again and short: not a stop', () => {
      overflowing();
      const props = reactiveProps({ words: WORDS, caption: false, explain: false, clamp: true } as Record<string, unknown>);
      m = mountComponent(DescribedWords as never, props as never);
      flushSync();
      words(m.target).focus();
      props.words = null;
      flushSync();
      expect(m.target.querySelector('[data-testid="described-words"]')).toBeNull();
      short();
      props.words = 'one line';
      flushSync();
      expect(words(m.target).hasAttribute('tabindex')).toBe(false);
    });
  });

  it('new words are measured with a new observer, and the old one is let go', () => {
    short();
    const props = reactiveProps({ words: 'one line', caption: false, explain: false, clamp: true } as Record<string, unknown>);
    m = mountComponent(DescribedWords as never, props as never);
    flushSync();
    const el = words(m.target);
    expect(observers).toHaveLength(1);
    props.words = WORDS;
    flushSync();
    expect(observers).toHaveLength(2);
    expect(observers[0].disconnected).toBe(1);
    expect(observers[1].disconnected).toBe(0);
    expect(observers[1].observed).toEqual([el]);
    m.unmount();
    m = undefined;
    expect(observers[1].disconnected).toBe(1);
  });

  it('the clamp turned on and off while it is shown: watched while clamped, plain text when not', () => {
    overflowing();
    const props = reactiveProps({ words: WORDS, caption: false, explain: false, clamp: false, rowLabel: 'Acme' } as Record<string, unknown>);
    m = mountComponent(DescribedWords as never, props as never);
    flushSync();
    const el = words(m.target);
    expect(observers).toHaveLength(0);
    expect(el.hasAttribute('tabindex')).toBe(false);
    props.clamp = true;
    flushSync();
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([el]);
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('aria-label')).toBe('Described in words: Acme');
    props.clamp = false;
    flushSync();
    expect(observers[0].disconnected).toBe(1);
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.hasAttribute('aria-label')).toBe(false);
  });

  it('a row label on a block that is not clamped names nothing', () => {
    overflowing();
    const el = words(show({ clamp: false, rowLabel: 'Acme, requested 21 Dec 2026' }));
    expect(el.hasAttribute('aria-label')).toBe(false);
  });
});

describe('DescribedWords clamped: each row names its own block', () => {
  it('a row label is part of the name, after the same words', () => {
    overflowing();
    const el = words(show({ clamp: true, rowLabel: 'Acme, requested 21 Dec 2026' }));
    expect(el.getAttribute('aria-label')).toBe('Described in words: Acme, requested 21 Dec 2026');
  });

  it('two rows are told apart by their names', () => {
    overflowing();
    const a = words(show({ clamp: true, rowLabel: 'Acme, requested 21 Dec 2026' })).getAttribute('aria-label');
    m!.unmount();
    const b = words(show({ clamp: true, rowLabel: 'Acme, requested 22 Dec 2026' })).getAttribute('aria-label');
    expect(a).not.toBe(b);
  });

  it('a block with no row label keeps the plain name', () => {
    overflowing();
    expect(words(show({ clamp: true })).getAttribute('aria-label')).toBe('Described in words');
  });
});

describe('DescribedWords clamped: the focus ring', () => {
  // portal#3605: the theme's indigo-500 (#1a8ba8) is 3.96:1 on white and 3.76 / 4.47 / 5.02:1 on zinc-800 / 900 / 950, so one
  // colour clears the 3:1 a focus indicator needs (WCAG 1.4.11) in both themes. Checked in Chromium: the 2px ring with its 2px offset
  // lies inside the 10px/16px padding of a table cell that clips (overflow-hidden), so no inset ring is needed.
  it('shows one 2px ring, offset from the block, that is visible to the keyboard in both themes', () => {
    overflowing();
    const cls = words(show({ clamp: true })).className;
    expect(cls).toContain('focus-visible:outline-2');
    expect(cls).toContain('focus-visible:outline-offset-2');
    expect(cls).toContain('focus-visible:outline-indigo-500');
    expect(cls).not.toContain('dark:focus-visible:outline-');
  });

  it('keeps the height clamp and the scroll, and shows the words as written', () => {
    overflowing();
    const el = words(show({ clamp: true }));
    expect(el.className).toContain('max-h-32');
    expect(el.className).toContain('overflow-y-auto');
    expect(el.textContent).toBe(WORDS);
  });
});

describe('both modes show the words the same way', () => {
  it.each([true, false])('clamp=%s: one quoted block, pre-wrap, direction auto and an isolated bidi context', (clamp) => {
    overflowing();
    const t = show({ clamp });
    expect(t.querySelectorAll('[data-testid="described-words"]')).toHaveLength(1);
    const el = words(t);
    expect(el.tagName).toBe('BLOCKQUOTE');
    expect(el.getAttribute('dir')).toBe('auto');
    for (const c of ['whitespace-pre-wrap', 'break-words', '[unicode-bidi:isolate]', 'border-l-2']) expect(el.className, c).toContain(c);
  });

  it('words that cannot be read: a plain message and nothing to focus or watch', () => {
    overflowing();
    const t = show({ words: null, clamp: true });
    expect(t.querySelector('[data-testid="described-words-unavailable"]')).not.toBeNull();
    expect(t.querySelector('[tabindex]')).toBeNull();
    expect(observers).toHaveLength(0);
  });
});
