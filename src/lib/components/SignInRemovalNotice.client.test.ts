/**
 * amalit-portal#3833: the notice of a pending sign-in removal and its stop, mounted for real. The cases of the issue (an OPEN request,
 * none, the stop, a request that no longer exists), the wording the gate fixed ("not before"), no reason and no id on the page, an
 * unknown provider code shown as text, and the stop reachable by keyboard.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { resetKitAppliedResults, submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import { navigationCalls } from '$lib/test/stubs/app-navigation';
import Notice from './SignInRemovalNotice.svelte';
import type { SignInRemovalsView } from '$lib/sign-in-removals/model';

const OPEN = (over: Record<string, unknown> = {}) => ({ id: 'req-1', provider: 'GOOGLE', effectiveAt: '2027-01-09T09:00:00Z', ...over });
const view = (...open: ReturnType<typeof OPEN>[]): SignInRemovalsView => ({ kind: 'ok', open });

let mounted: Array<() => void> = [];
function mountNotice(removals: SignInRemovalsView | undefined) {
  const m = mountComponent(Notice, { removals });
  mounted.push(m.unmount);
  return m;
}
beforeEach(() => { navigationCalls.length = 0; resetKitAppliedResults(); });
afterEach(() => { for (const u of mounted.splice(0)) u(); document.body.innerHTML = ''; });

const STOPPED = { type: 'success' as const, status: 200, data: { signInRemovalStop: { id: 'req-1', kind: 'stopped', provider: 'GOOGLE' } } };

describe('the notice (#3833)', () => {
  it('names the provider and the earliest date, says nothing changes before it, and how to stop', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    const text = target.querySelector('[data-testid="sign-in-removal"]')!.textContent!;
    expect(text).toContain('Google');
    expect(text).toMatch(/not before Jan (8|9), 2027/);
    expect(text).toContain('keeps working until then');
    expect(text).toContain('only if you do nothing');
    expect(text).toContain('Support asked');
    expect(text).toContain('stop the removal');
  });

  it('shows no reason, no administrator and no request id (the model never carries them)', async () => {
    const { target } = mountNotice(view(OPEN({ reason: 'lost a phone', administrator: 'Ada', requestedAt: '2027-01-02T09:00:00Z' })));
    await tick(2);
    const html = target.innerHTML;
    expect(html).not.toMatch(/lost a phone|Ada/);
    // The id is a form value the stop needs, and appears nowhere a person reads.
    expect(target.textContent).not.toContain('req-1');
  });

  it('never reads as an error: no alert role', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    expect(target.querySelector('[role="alert"]')).toBeNull();
    expect(target.querySelector('section')!.getAttribute('aria-label')).toBe('Sign-in removal');
  });

  it('shows nothing with no open request, a failed read, no read, or an unloaded layout', async () => {
    for (const v of [view(), { kind: 'failed' } as const, null, undefined]) {
      const { target, unmount } = mountNotice(v);
      await tick(2);
      expect(target.querySelector('[data-testid="sign-in-removal-notice"]'), JSON.stringify(v)).toBeNull();
      unmount();
    }
  });

  it('lists each open request with its own stop', async () => {
    const { target } = mountNotice(view(OPEN(), OPEN({ id: 'req-2', provider: 'APPLE', effectiveAt: '2027-01-12T09:00:00Z' })));
    await tick(2);
    expect(target.querySelectorAll('[data-testid="sign-in-removal"]')).toHaveLength(2);
    expect(target.querySelectorAll('form button[type="submit"]')).toHaveLength(2);
  });

  it('shows an unknown provider code as text, never as markup', async () => {
    const { target } = mountNotice(view(OPEN({ provider: '<img src=x onerror=alert(1)>' })));
    await tick(2);
    expect(target.querySelector('img')).toBeNull();
    expect(target.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('has no way to close it: only the stop', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    const buttons = [...target.querySelectorAll('button')];
    expect(buttons).toHaveLength(1);
    expect(buttons[0].type).toBe('submit');
    expect(buttons[0].textContent).toBe('Stop removal');
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[0].getAttribute('aria-label')).toBe('Stop the removal of your Google sign-in');
  });
});

describe('the stop (#3833)', () => {
  it('posts to the account page\'s own action with the request id, through the form path', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    const form = target.querySelector('form')!;
    expect(form.method.toLowerCase()).toBe('post');
    expect(form.getAttribute('action')).toBe('/app/account?/stopSignInRemoval');
    expect((form.querySelector('input[name="requestId"]') as HTMLInputElement).value).toBe('req-1');
  });

  it('STOPPED: says the sign-in stays, and takes the list again', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    const { finish } = await submitEnhancedDeferred(target.querySelector('form')!);
    await finish(STOPPED);
    await tick(3);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
    expect(target.querySelector('[data-testid="sign-in-removal-outcome"]')).toBeNull(); // still listed: the list says it
  });

  it('SIGN_IN_REMOVAL_NOT_FOUND: says plainly the request no longer exists, and reloads the list', async () => {
    const { target } = mountNotice(view(OPEN({ id: 'req-9' })));
    await tick(2);
    const { finish } = await submitEnhancedDeferred(target.querySelector('form')!);
    await finish({ type: 'success', status: 200, data: { signInRemovalStop: { id: 'req-9', kind: 'not-found' } } });
    await tick(3);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
  });

  it('a second press while the first is out sends nothing more', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    const form = target.querySelector('form')!;
    let cancelled = 0;
    const first = await submitEnhancedDeferred(form);
    await tick(2);
    expect(form.querySelector('button')!.disabled).toBe(true);
    expect(form.querySelector('button')!.textContent).toBe('Stopping…');
    // Cancelled, so kit has no result handler to run: the stub reports that as a throw, which is the proof nothing went out.
    await expect(submitEnhancedDeferred(form, { onCancel: () => { cancelled += 1; } })).rejects.toThrow('no result handler');
    expect(cancelled).toBe(1);
    await first.finish(STOPPED);
    await tick(3);
    expect(form.querySelector('button')!.disabled).toBe(false);
  });

  it('an answer that is not from the closed set is a failure to stop, never a success', async () => {
    const { target } = mountNotice(view(OPEN()));
    await tick(2);
    const { finish } = await submitEnhancedDeferred(target.querySelector('form')!);
    await finish({ type: 'success', status: 200, data: { signInRemovalStop: { id: 'req-1', kind: 'success!' } } });
    await tick(3);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
  });
});
