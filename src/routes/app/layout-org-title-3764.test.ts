/**
 * portal#3764: the sidebar's organization name is cut off with an ellipsis on a long name ("Hadron Memory (l…") and had no `title`,
 * so the full name could not be read. The name link carries a `title` with the full name, on a short name too.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { setStubPage } from '$lib/test/stubs/app-stores';
import type { LayoutData } from './$types';
import Layout from './+layout.svelte';

const children = createRawSnippet(() => ({ render: () => '<div>page body</div>' }));

const orgLink = (name: string) => {
  const data = {
    impersonation: null,
    user: { id: 'u1', name: 'Ada Lovelace', handle: 'ada', email: 'ada@example.test', avatarUrl: null },
    activeOrgId: 'o1',
    activeOrg: { id: 'o1', name },
    navOrgs: [{ id: 'o1', name }],
    isConsumerMode: false,
    nodeAdvice: [],
  } as unknown as LayoutData;
  const body = render(Layout, { props: { data, children } }).body.replace(/<!--.*?-->/g, '');
  const m = /<a\b[^>]*data-testid="active-org-name"[^>]*>[^<]*<\/a>/.exec(body);
  expect(m, 'the org name link renders').not.toBeNull();
  return m![0];
};

beforeEach(() => setStubPage('https://example.test/app/dashboard'));

describe('sidebar organization name title (#3764)', () => {
  it('a long name carries its full text as the title', () => {
    const name = 'Hadron Memory (legacy, migrated from the old workspace)';
    expect(orgLink(name)).toContain(`title="${name}"`);
  });
  it('a short name carries it too', () => {
    expect(orgLink('Acme')).toContain('title="Acme"');
  });
  it('a name with markup characters is escaped in the title, not injected', () => {
    const link = orgLink('A & "B" <i>');
    expect(link).toContain('title="A &amp; &quot;B&quot; &lt;i>"');
    expect(link).not.toContain('<i>');
  });
});
