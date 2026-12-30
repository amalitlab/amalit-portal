/** portal#3746: the suspended-account page, server-rendered. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SuspendedAccount from './SuspendedAccount.svelte';

const html = () => render(SuspendedAccount, { props: {} }).body;

describe('SuspendedAccount (#3746)', () => {
  it('names the situation in one heading', () => {
    const body = html();
    expect(body.match(/<h1\b/g)?.length).toBe(1);
    expect(body).toMatch(/<h1[^>]*>\s*Your account is suspended on this server\s*<\/h1>/);
  });

  it('says nothing was deleted and that it comes back after the lift', () => {
    const text = html().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('Nothing has been deleted');
    expect(text).toMatch(/comes back|come back/);
  });

  it('offers Sign out as a full-page link to the sign-out route', () => {
    expect(html()).toMatch(/<a[^>]*href="\/auth\/signout"[^>]*data-sveltekit-reload[^>]*>\s*Sign out\s*<\/a>|<a[^>]*data-sveltekit-reload[^>]*href="\/auth\/signout"[^>]*>\s*Sign out\s*<\/a>/);
  });

  it('offers a way to reach support that works while suspended: the public contact form', () => {
    expect(html()).toMatch(/<a[^>]*href="\/contact"[^>]*>\s*Contact support\s*<\/a>/);
  });

  it('says nothing about who suspended the account or why, and no outage text', () => {
    const text = html().replace(/<[^>]+>/g, ' ');
    expect(text).not.toMatch(/Please try again|Unable to verify|suspended by|because/i);
  });

  it('sets the document title', () => {
    expect(render(SuspendedAccount, { props: {} }).head).toContain('<title>Account suspended');
  });
});
