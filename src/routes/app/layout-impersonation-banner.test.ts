/**
 * portal#3169 — what the app layout passes to the impersonation banner: the viewed person's name and the
 * session's expiry.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { setStubPage } from '$lib/test/stubs/app-stores';
import type { LayoutData } from './$types';
import Layout from './+layout.svelte';

const children = createRawSnippet(() => ({ render: () => '<div>page body</div>' }));
const now = Date.UTC(2026, 0, 1);

const html = (impersonation: { sessionId: string; expiresAt: number } | null) => {
  const data = {
    impersonation,
    // Name and handle differ, so passing the handle instead of the name shows.
    user: { id: 'u1', name: 'Ada Lovelace', handle: 'ada', email: 'ada@example.test', avatarUrl: null },
    activeOrgId: null,
    activeOrg: null,
    navOrgs: [],
    isConsumerMode: true,
    nodeAdvice: [],
  } as unknown as LayoutData;
  return render(Layout, { props: { data, children } }).body.replace(/<!--.*?-->/g, '');
};

describe('app layout impersonation banner (portal#3169)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now });
    setStubPage('https://example.test/app/dashboard');
  });
  afterEach(() => vi.useRealTimers());

  it('names the viewed person and counts down to the session expiry', () => {
    const body = html({ sessionId: 's', expiresAt: now + 90 * 60_000 });
    expect(body).toMatch(/<strong[^>]*>Ada Lovelace<\/strong>/);
    expect(body).toMatch(/expires in\s+1h 30m/);
    // Control for the absence check below: the banner does carry this text.
    expect(body).toContain('Stop impersonating');
  });

  it('shows no banner outside a support session', () => {
    expect(html(null)).not.toContain('Stop impersonating');
  });
});
