import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Nav from './Nav.svelte';

describe('public nav', () => {
  it('the Docs link goes to the docs host', () => {
    const { body } = render(Nav, { props: { user: null } });
    const hrefs = [...body.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>(?:\s|<!--[^>]*-->)*Docs\b/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    expect(new Set(hrefs)).toEqual(new Set(['https://docs.amalit.ai']));
  });
});
