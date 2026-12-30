/**
 * portal#3746: beside the suspended page the nav offers no Sign in (there is a sign-in: the page offers Sign out) and
 * no Dashboard or command bar (the app answers every request the same way).
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Nav from './Nav.svelte';

const body = (props: Record<string, unknown>) => render(Nav, { props }).body;

describe('nav beside the suspended page (#3746)', () => {
  it('signed out and suspended: no Sign in button', () => {
    expect(body({ user: null, suspended: true })).not.toMatch(/>\s*Sign in\s*</);
  });

  it('suspended on a public route (no error page replaces it): the nav itself offers Sign out, as a full-page link', () => {
    expect(body({ user: null, suspended: true })).toMatch(/<a[^>]*href="\/auth\/signout"[^>]*data-sveltekit-reload[^>]*>\s*Sign out\s*</);
  });

  it('not suspended: no Sign out in the nav', () => {
    expect(body({ user: null })).not.toContain('/auth/signout');
  });

  it('signed in and suspended: no Dashboard button', () => {
    const html = body({ user: { githubUsername: 'dave', email: null, name: 'Dave', avatarUrl: null }, suspended: true });
    expect(html).not.toMatch(/>\s*Dashboard\s*</);
  });

  it('otherwise unchanged: signed out still gets Sign in, signed in still gets Dashboard', () => {
    expect(body({ user: null })).toMatch(/>\s*Sign in\s*</);
    expect(body({ user: { githubUsername: 'dave', email: null, name: 'Dave', avatarUrl: null } })).toMatch(/>\s*Dashboard\s*</);
  });
});
