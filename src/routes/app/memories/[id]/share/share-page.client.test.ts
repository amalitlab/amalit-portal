/**
 * #668 — the revoke confirm, in the CLIENT lane, because the thing worth
 * asserting does not exist until someone clicks.
 *
 * `deleteMemoryShare` is one server mutation serving two authorization paths,
 * told apart ONLY by whether `granteeRef` is present: omit it and the server
 * targets the CALLER's own grantee row instead. So a revoke form that rendered
 * without a ref would not error — it would succeed, against the wrong row.
 *
 * That form is gated behind a confirm click, so the `node` lane never sees it
 * (a server render never mounts, and `confirmRevokeFor` starts null). Asserting
 * it there is impossible; asserting it here is the whole point of the lane.
 */
import { describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { createShareSchema, revokeShareSchema, updateShareEndSchema, updateShareRoleSchema } from './schema';

// NO `vi.mock` for `$app/*` here. The client project ALIASES them
// (vitest.config.ts), and a per-test mock silently wins over the alias — an
// earlier draft of this file mocked `$app/forms` as `{ enhance: () => ({}) }`
// and every test died on `enhanced.destroy is not a function`, because
// superforms reads `.destroy` off what kit's enhance returns. The stub is the
// one place that shape is stated.
import Page from './+page.svelte';
import src from './+page.svelte?raw';

const share = (id: string, handle: string, end: { endsAt: string | null; ended: boolean } = { endsAt: null, ended: false }) => ({
  role: 'reader',
  createdAt: '1789430400000',
  updatedAt: null,
  ...end,
  grantee: { id, urn: `hrn:user:${handle}`, handle, name: handle, email: null, avatarUrl: null },
  grantor: { id: 'owner-1', urn: 'hrn:user:holger', handle: 'holger', name: 'Holger' },
});

async function mountShare(shares: ReturnType<typeof share>[], formProp: unknown = null, pickedGrantee = '') {
  setStubPage('https://example.test/app/memories/mem-1/share', { id: 'mem-1' });
  const [createForm, roleForm, revokeForm, endForm] = await Promise.all([
    superValidate({ granteeRef: pickedGrantee, role: 'reader' as const }, zod4(createShareSchema), { errors: false }),
    superValidate(zod4(updateShareRoleSchema), { errors: false }),
    superValidate(zod4(revokeShareSchema), { errors: false }),
    superValidate(zod4(updateShareEndSchema), { errors: false }),
  ]);
  return mountComponent(Page as never, {
    data: {
      shareMemory: {
        id: 'mem-1', name: 'Notes', urn: 'hrn:mem:acme.com:notes',
        class: 'personal', userId: 'owner-1', shareable: true, canSeeShares: true, shares,
      },
      shares,
      user: { id: 'owner-1', handle: 'holger', roles: [] },
      createForm, roleForm, revokeForm, endForm,
    },
    form: formProp,
  } as never);
}

/** Click and settle Svelte's effect queue — a bare `.click()` asserts against
 *  a component that has not re-rendered yet, which passes for the wrong reason. */
function click(el: Element | undefined | null) {
  (el as HTMLElement).click();
  flushSync();
}

// #1020: "Remove access" lives in each row's ⋯ menu, so reaching it is two
// clicks: open the row's menu, then pick the item.
const rowMenus = (target: HTMLElement) =>
  [...target.querySelectorAll<HTMLButtonElement>('button[aria-label^="Actions for"]')];
function pickRevoke(target: HTMLElement, row: number) {
  click(rowMenus(target)[row]);
  click([...target.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Remove access'));
}

const revokeForm = (target: HTMLElement) =>
  target.querySelector<HTMLFormElement>('form[action="?/revokeShare"]');

describe('#668 Shared column sorts by INSTANT (@copilot on #839)', () => {
  // Only this lane can prove it. The `node` lane renders in data order because
  // nothing has sorted yet, and a unit test on the accessor would pass just as
  // well against the raw-string accessor this replaced — mutating `accessorFn`
  // back to `accessorKey` left every other test green.
  //
  // The FIXTURE is the load-bearing part, and the obvious one is a trap. The
  // three-offset set in `src/lib/table/table-logic.test.ts` has the property
  // that wall-clock-ASCENDING and instant-DESCENDING are the same sequence —
  // so a correct implementation sorted on the first (descending) click looks
  // exactly like the defect, and the first draft of this test "failed"
  // against working code. These values avoid that: all four orderings differ.
  //
  //          wall  offset   instant
  //   alpha   10    +00      10:00Z
  //   bravo   11    +03      08:00Z
  //   charlie 12    +03      09:00Z
  //
  //   wall ascending     : alpha, bravo, charlie
  //   instant ascending  : bravo, charlie, alpha
  //   instant descending : alpha, charlie, bravo
  const ROWS = [
    { id: 'u-a', handle: 'alpha', at: '2026-07-30T10:00:00+00:00' },
    { id: 'u-b', handle: 'bravo', at: '2026-07-30T11:00:00+03:00' },
    { id: 'u-c', handle: 'charlie', at: '2026-07-30T12:00:00+03:00' },
  ];
  const INSTANT_ASC = ['bravo', 'charlie', 'alpha'];
  const INSTANT_DESC = ['alpha', 'charlie', 'bravo'];
  const WALL_ASC = ['alpha', 'bravo', 'charlie'];

  const personOrder = (target: HTMLElement) =>
    [...target.querySelectorAll('tbody tr')].map(
      (tr) => tr.querySelector('td')?.textContent?.trim() ?? '',
    );

  it('orders by instant, never by wall clock', async () => {
    const { target, unmount } = await mountShare(
      ROWS.map((r) => ({ ...share(r.id, r.handle), createdAt: r.at })),
    );
    try {
      const header = [...target.querySelectorAll('th')].find(
        (th) => th.textContent?.trim().startsWith('Shared') &&
          !th.textContent.includes('Shared by'),
      );
      expect(header).toBeDefined();

      click(header);
      const first = personOrder(target);
      click(header);
      const second = personOrder(target);

      // Whichever direction the first click picks, the pair must be the two
      // INSTANT orderings — asserted as a set so the test does not depend on
      // TanStack's default direction.
      expect([first, second].map((o) => o.join(',')).sort()).toEqual(
        [INSTANT_ASC.join(','), INSTANT_DESC.join(',')].sort(),
      );
      // And neither may be the wall-clock ordering, which is what the
      // raw-string accessor produced.
      expect(first).not.toEqual(WALL_ASC);
      expect(second).not.toEqual(WALL_ASC);
    } finally {
      unmount();
    }
  });
});

describe('#668 revoke confirm (client)', () => {
  it('opens a revoke form carrying the clicked row’s grantee ref, never a blank one', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada'), share('u-3', 'bob')]);
    try {
      expect(revokeForm(target)).toBeNull(); // nothing to submit before confirming

      pickRevoke(target, 1);

      const form = revokeForm(target);
      expect(form).not.toBeNull();
      const ref = form!.querySelector<HTMLInputElement>('input[name="granteeRef"]');
      // The SECOND row's grantee, and non-empty. A blank value here would be
      // "delete my own share" server-side, and it would succeed.
      expect(ref?.value).toBe('u-3');
      expect(ref?.value.trim()).not.toBe('');
    } finally {
      unmount();
    }
  });

  it('confirms ONE row at a time, so an open confirm cannot submit another row', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada'), share('u-3', 'bob')]);
    try {
      pickRevoke(target, 0);
      expect(revokeForm(target)!.querySelector<HTMLInputElement>('input[name="granteeRef"]')!.value).toBe('u-2');

      // Open the other row's confirm: the first must close, not coexist.
      pickRevoke(target, 0); // now the only remaining menu is row 2's
      const forms = target.querySelectorAll('form[action="?/revokeShare"]');
      expect(forms.length).toBe(1);
      expect(forms[0]!.querySelector<HTMLInputElement>('input[name="granteeRef"]')!.value).toBe('u-3');
    } finally {
      unmount();
    }
  });

  it('cancel closes the form without leaving a submittable one behind', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada')]);
    try {
      pickRevoke(target, 0);
      expect(revokeForm(target)).not.toBeNull();

      const cancel = [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel');
      click(cancel);

      expect(revokeForm(target)).toBeNull();
    } finally {
      unmount();
    }
  });

  it('unmounts cleanly with a confirm left open', async () => {
    // The teardown path this lane exists for: leaving destructive UI open and
    // navigating away must not throw.
    const { target, unmount } = await mountShare([share('u-2', 'ada')]);
    pickRevoke(target, 0);
    expect(revokeForm(target)).not.toBeNull();
    expect(() => unmount()).not.toThrow();
  });
});

describe('#2789 Shared-by title', () => {
  it('titles the grantor with the shown name, and a whitespace name with nothing', async () => {
    const blank = share('u2', 'bo');
    blank.grantor = { ...blank.grantor, name: '   ' };
    const view = await mountShare([share('u1', 'al'), blank]);
    const names = [...view.target.querySelectorAll<HTMLElement>('tbody span.truncate[title]')]
      .map((el) => [el.textContent?.trim(), el.getAttribute('title')]);
    expect(names).toContainEqual(['Holger', 'Holger']);
    expect(names).toContainEqual(['—', '']);
    view.unmount();
  });
});

describe('#2789 Shared date leaves the dash to cellText', () => {
  it('shows the dash for a date the formatter cannot read', async () => {
    const odd = { ...share('u1', 'al'), createdAt: 'not-a-date' };
    const view = await mountShare([odd]);
    const dates = [...view.target.querySelectorAll('tbody div.truncate')].map((el) => el.textContent?.trim());
    expect(dates).toContain('—');
    view.unmount();
  });

  it('keeps the dash glyph out of the date formatter', () => {
    const formatter = src.slice(src.indexOf('const formatGranted'), src.indexOf('const columns'));
    expect(formatter).toContain('formatPortalDate');
    expect(formatter).not.toMatch(/['"`]—['"`]/);
    expect(src).toContain('cellText(row.granted, fmt.granted)');
  });
});


describe('#3342 changing an end time', () => {
  const pickEnd = (target: HTMLElement, row: number, label: string) => {
    click(rowMenus(target)[row]);
    click([...target.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === label));
  };
  const endForm = (target: HTMLElement) => target.querySelector<HTMLFormElement>('form[action="?/updateShareEnd"]');
  const field = (f: HTMLFormElement, name: string) => f.querySelector<HTMLInputElement>(`[name="${name}"]`);

  it('opens a form keyed on the grantee id, with no role of its own, and the time zone named', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada')]);
    try {
      expect(endForm(target)).toBeNull();
      pickEnd(target, 0, 'Change end time');
      const f = endForm(target)!;
      expect(f).not.toBeNull();
      expect(field(f, 'granteeRef')?.value).toBe('u-2');
      // #3459: the role is read on the server from the share as loaded; the form carries none to go stale.
      expect(field(f, 'role')).toBeNull();
      expect(f.querySelector('input[type="datetime-local"]')).not.toBeNull();
      expect(f.textContent).toContain(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } finally {
      unmount();
    }
  });

  it('writes the hidden endsAt as an instant with a zone when a local time is typed', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada')]);
    try {
      pickEnd(target, 0, 'Change end time');
      const f = endForm(target)!;
      const local = f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      local.value = '2030-06-15T09:30';
      local.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      expect(field(f, 'endsAt')?.value).toBe(new Date(2030, 5, 15, 9, 30).toISOString());
    } finally {
      unmount();
    }
  });

  it('offers Clear only when there is an end time to clear, and it is a separate explicit control', async () => {
    const none = await mountShare([share('u-2', 'ada')]);
    try {
      pickEnd(none.target, 0, 'Change end time');
      expect(none.target.querySelector('button[name="clear"]')).toBeNull();
    } finally {
      none.unmount();
    }
    const some = await mountShare([share('u-2', 'ada', { endsAt: '2099-01-01T00:00:00.000Z', ended: false })]);
    try {
      pickEnd(some.target, 0, 'Change end time');
      const clear = some.target.querySelector<HTMLButtonElement>('form[action="?/updateShareEnd"] button[name="clear"]');
      expect(clear?.value).toBe('true');
      expect(clear?.type).toBe('submit');
    } finally {
      some.unmount();
    }
  });

  it('Clear on an untouched form posts what the schema accepts as a clear (BLIND, #3446)', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada', { endsAt: '2099-01-01T00:00:00.000Z', ended: false })]);
    try {
      pickEnd(target, 0, 'Change end time');
      const f = endForm(target)!;
      const clear = f.querySelector<HTMLButtonElement>('button[name="clear"]')!;
      const posted = Object.fromEntries(new FormData(f, clear).entries());
      expect(posted.clear).toBe('true');
      const parsed = updateShareEndSchema.safeParse(posted);
      expect(parsed.success).toBe(true);
      expect(parsed.data?.clear).toBe('true');
    } finally {
      unmount();
    }
  });

  it('a half-filled field blocks Save and says why, instead of reading as no end time (LOCAL, #3446)', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada')]);
    try {
      pickEnd(target, 0, 'Change end time');
      const f = endForm(target)!;
      const local = f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      Object.defineProperty(local, 'validity', { value: { badInput: true }, configurable: true });
      local.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      expect(f.textContent).toContain('Enter a complete date and time');
      expect(f.querySelector<HTMLButtonElement>('button[type="submit"]:not([name])')?.disabled).toBe(true);
    } finally {
      unmount();
    }
  });

  it('calls it Renew on a share that has ended', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada', { endsAt: '2020-01-01T00:00:00.000Z', ended: true })]);
    try {
      click(rowMenus(target)[0]);
      const labels = [...target.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent?.trim());
      expect(labels).toContain('Renew');
      expect(labels).not.toContain('Change end time');
    } finally {
      unmount();
    }
  });
});


describe('#3446 QA: a half-filled End time never becomes a share that does not end', () => {
  const halfFill = (input: HTMLInputElement) => {
    // A browser reports a partly typed date-time as value '' with badInput, and fires no `input` event for it.
    Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
  };

  it('the grant form: keyup flags it, and a submit is cancelled even when no event came first', async () => {
    const { target, unmount } = await mountShare([]);
    try {
      const f = target.querySelector<HTMLFormElement>('form[action="?/createShare"]')!;
      const local = f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      halfFill(local);
      // No keyup, no input: only the submit sees it.
      expect((await submitEnhanced(f)).cancelled).toBe(true);
      expect(f.textContent).toContain('Enter a complete date and time');
    } finally {
      unmount();
    }
  });

  it('the end-time form: Save is cancelled, Clear is not', async () => {
    const { target, unmount } = await mountShare([share('u-2', 'ada', { endsAt: '2099-01-01T00:00:00.000Z', ended: false })]);
    try {
      click(rowMenus(target)[0]);
      click([...target.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Change end time'));
      const f = target.querySelector<HTMLFormElement>('form[action="?/updateShareEnd"]')!;
      halfFill(f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!);
      expect((await submitEnhanced(f)).cancelled).toBe(true);
    } finally {
      unmount();
    }
  });
});


describe('#3459 the end-time form’s state does not leak between rows', () => {
  const open = (target: HTMLElement, row: number) => {
    click(rowMenus(target)[row]);
    click([...target.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Change end time'));
  };
  // The page as it arrives after a refused end-time save (a refusal kit put in the page's `form`): the same
  // superform state a refusal leaves in the stores on a client-side submit.
  const refused = async () => {
    const failed = await superValidate({ _kind: 'updateShareEnd' as const, granteeRef: 'u-2', endsAt: '2020-01-01T00:00:00.000Z' }, zod4(updateShareEndSchema));
    failed.posted = true;
    failed.valid = false;
    failed.message = { type: 'error', text: 'endsAt must be in the future' } as never;
    return { form: failed };
  };
  const rows = () => [share('u-2', 'ada', { endsAt: '2099-01-01T00:00:00.000Z', ended: false }), share('u-3', 'bob', { endsAt: '2099-02-01T00:00:00.000Z', ended: false })];

  it.each([0, 1])('opening row %i starts without the last refusal', async (row) => {
    const { target, unmount } = await mountShare(rows(), await refused());
    try {
      open(target, row);
      expect(target.querySelector('form[action="?/updateShareEnd"]')).not.toBeNull();
      expect(target.textContent).not.toContain('endsAt must be in the future');
    } finally {
      unmount();
    }
  });
});

describe('#3459 pins from the #3446 delta reviews', () => {
  const halfFill = (input: HTMLInputElement) => {
    Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
  };
  const openEnd = (target: HTMLElement) => {
    click(rowMenus(target)[0]);
    click([...target.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Change end time'));
    return target.querySelector<HTMLFormElement>('form[action="?/updateShareEnd"]')!;
  };
  const withEnd = () => [share('u-2', 'ada', { endsAt: '2099-01-01T00:00:00.000Z', ended: false })];

  it('Clear is not cancelled by a half-filled field (BLIND, #3446)', async () => {
    const { target, unmount } = await mountShare(withEnd());
    try {
      const f = openEnd(target);
      halfFill(f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!);
      const clear = f.querySelector<HTMLButtonElement>('button[name="clear"]')!;
      expect((await submitEnhanced(f, true, clear)).cancelled).toBe(false);
    } finally {
      unmount();
    }
  });

  it.each(['keyup', 'blur'])('the end-time form reads a half-filled field on %s (LOCAL, #3446)', async (type) => {
    const { target, unmount } = await mountShare(withEnd());
    try {
      const f = openEnd(target);
      const local = f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      halfFill(local);
      local.dispatchEvent(new Event(type, { bubbles: true }));
      flushSync();
      expect(f.textContent).toContain('Enter a complete date and time');
      expect(f.querySelector<HTMLButtonElement>('button[type="submit"]:not([name])')?.disabled).toBe(true);
    } finally {
      unmount();
    }
  });

  it.each(['input', 'keyup', 'blur'])('the grant form reads a half-filled field on %s and disables Share (LOCAL, #3446)', async (type) => {
    // Someone is already picked, so Share is enabled until the half-filled field disables it.
    const { target, unmount } = await mountShare([], null, 'u-9');
    try {
      const f = target.querySelector<HTMLFormElement>('form[action="?/createShare"]')!;
      const local = f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      const share = f.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      expect(share.disabled).toBe(false);
      halfFill(local);
      local.dispatchEvent(new Event(type, { bubbles: true }));
      flushSync();
      expect(f.textContent).toContain('Enter a complete date and time');
      expect(share.disabled).toBe(true);
    } finally {
      unmount();
    }
  });

  it('a bad-input alert is tied to its field: aria-invalid, and the alert named in aria-describedby (#3446)', async () => {
    const { target, unmount } = await mountShare(withEnd());
    try {
      const grant = target.querySelector<HTMLFormElement>('form[action="?/createShare"]')!;
      const g = grant.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      expect(g.getAttribute('aria-invalid')).toBeNull();
      halfFill(g);
      g.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      const gAlert = grant.querySelector('[role="alert"]')!;
      expect(gAlert.id).not.toBe('');
      expect(g.getAttribute('aria-invalid')).toBe('true');
      expect(g.getAttribute('aria-describedby')?.split(' ')).toContain(gAlert.id);

      const f = openEnd(target);
      const e = f.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
      expect(e.getAttribute('aria-invalid')).toBeNull();
      halfFill(e);
      e.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      const eAlert = f.querySelector('[role="alert"]')!;
      expect(eAlert.id).not.toBe('');
      expect(e.getAttribute('aria-invalid')).toBe('true');
      expect(e.getAttribute('aria-describedby')?.split(' ')).toContain(eAlert.id);
    } finally {
      unmount();
    }
  });

  it('the end-time labels use the date locale from the message catalog, not a fixed one', () => {
    const calls = src.match(/formatShareEnd\(/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    expect(src.match(/, dateLocale\)/g) ?? []).toHaveLength(calls.length);
    expect(src).toContain("t('memory-share.end.locale'");
  });
});
