/**
 * portal#3457 — what /signin, /signup and /invite/[token] render for each
 * provider set the server can report. SSR markup, so no mount is needed.
 *
 * The invariants: only a listed provider has a button; with none listed the
 * email form still shows and no "or" divider is left dangling.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { authEmailSchema } from '$lib/forms/authEmail';
import { acceptInvitationSchema, inviteEmailSchema } from './invite/[token]/schema';

vi.mock('$app/state', () => ({
  get page() {
    return { url: new URL('http://localhost/signin'), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null };
  },
}));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ url: new URL('http://localhost/signin'), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null }) };
});
vi.mock('$app/forms', () => ({ enhance: () => ({}) }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false, dev: false, building: false, version: 'test' }));

import SignIn from './signin/+page.svelte';
import SignUp from './signup/+page.svelte';
import Invite from './invite/[token]/+page.svelte';

const emailForm = await superValidate(zod4(authEmailSchema), { errors: false });
const acceptForm = await superValidate(zod4(acceptInvitationSchema), { errors: false });
const inviteForm = await superValidate(zod4(inviteEmailSchema), { errors: false });

type P = { google: boolean; apple: boolean; github: boolean };
const NONE: P = { google: false, apple: false, github: false };
const ALL: P = { google: true, apple: true, github: true };
const GOOGLE_ONLY: P = { ...NONE, google: true };

const signinHtml = (providers: P) => render(SignIn, { props: { data: { form: emailForm, authFailed: false, providers }, form: null } as never }).body;
const signupHtml = (providers: P) => render(SignUp, { props: { data: { form: emailForm, providers }, form: null } as never }).body;
const inviteHtml = (providers: P) =>
  render(Invite, {
    props: {
      data: {
        invitation: { organization: { name: 'Acme' }, sender: null, memberRole: 'READER', activationCount: 0 },
        isSignedIn: false, slug: 'tok', acceptForm, form: inviteForm, providers,
      },
      form: null,
    } as never,
  }).body;

const hrefs = (html: string) => [...html.matchAll(/href="(\/auth\/start\/[a-z]+)/g)].map((m) => m[1]);
const orDivider = (html: string) => />or</.test(html);

describe.each([
  ['/signin', signinHtml, ['/auth/start/google', '/auth/start/apple', '/auth/start/github']],
  ['/signup', signupHtml, ['/auth/start/google', '/auth/start/apple', '/auth/start/github']],
  ['/invite/[token]', inviteHtml, ['/auth/start/google', '/auth/start/github']],
] as const)('%s', (_name, html, all) => {
  it('Google only: one button, the email form and its divider', () => {
    const out = html(GOOGLE_ONLY);
    expect(hrefs(out)).toEqual(['/auth/start/google']);
    expect(out).toContain('type="email"');
    expect(orDivider(out)).toBe(true);
  });

  it('all listed: every button this page has', () => {
    expect(hrefs(html(ALL))).toEqual(all);
  });

  it('none listed: no button, the email form stays, no dangling "or"', () => {
    const out = html(NONE);
    expect(hrefs(out)).toEqual([]);
    expect(out).toContain('type="email"');
    expect(orDivider(out)).toBe(false);
  });
});

it('/invite/[token]: Apple is not offered there even when the server lists it (it never was)', () => {
  expect(hrefs(inviteHtml({ ...NONE, apple: true }))).toEqual([]);
});
