/**
 * portal#3764: at 390px the landing hero "My memory. Secure. Any AI." broke before "AI.", leaving a line that ends in "Any".
 * A no-break space between "Any" and "AI." keeps the phrase whole, so the line breaks before "Any" instead.
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Page from './+page.svelte';

const heading = () => {
  const body = render(Page, { props: {} }).body.replace(/<!--.*?-->/g, '');
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body);
  expect(h1).not.toBeNull();
  return (h1![1] as string).replace(/&nbsp;/g, '\u00a0').replace(/\s+/g, (m) => (m === '\u00a0' ? m : ' ')).trim();
};

describe('landing hero line break (#3764)', () => {
  it('"Any AI." is joined by a no-break space, so it cannot break between its two words', () => {
    expect(heading()).toContain('Any\u00a0AI.');
  });
  it('and the rest of the line is as it was: the other breaks stay where a reader may break', () => {
    expect(heading()).toBe('My memory. Secure. Any\u00a0AI.');
  });
});
