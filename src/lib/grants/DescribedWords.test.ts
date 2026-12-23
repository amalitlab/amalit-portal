// portal#3605: before the page has measured anything, a clamped block is a tab stop. A block that overflows must never be
// unreachable by keyboard (hrn:node:hadronmemory.com:specs:cor:acl:140:02, WCAG 2.1.1), so the page drops the stop only
// once it has seen that there is nothing to scroll.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import DescribedWords from './DescribedWords.svelte';

const html = (props: Record<string, unknown>) => render(DescribedWords, { props: { words: 'Read the logs', caption: false, explain: false, ...props } }).body;

describe('DescribedWords as server-rendered', () => {
  // The page also holds other elements; the stop is the blockquote's own attribute, so that is what is read.
  // A page with no blockquote would make every "not a tab stop" assertion pass on an empty string, so the match is required.
  const blockquote = (body: string) => {
    const tag = body.match(/<blockquote\b[^>]*>/)?.[0];
    expect(tag, 'the page has a blockquote').toBeDefined();
    return tag as string;
  };

  it('a clamped block is a tab stop until it has been measured', () => {
    expect(blockquote(html({ clamp: true }))).toContain('tabindex="0"');
  });

  it('an unclamped block is not', () => {
    expect(blockquote(html({ clamp: false }))).not.toContain('tabindex');
  });
});
