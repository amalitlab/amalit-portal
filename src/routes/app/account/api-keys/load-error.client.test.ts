/**
 * portal#3373: a failed read says nothing about how many keys exist, so the
 * page shows the load error and neither empty-list sentence.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './schema';

const ERROR = 'Could not load your API keys.';
const EMPTY_HIDDEN_SHOWN = 'You haven’t minted any API keys yet';
const EMPTY_DEFAULT = 'No keys to show';

let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => mounted?.unmount());

async function mount(includeHidden: boolean, loadError?: string, loadReadOnly = false) {
  setStubPage('http://localhost/app/account/api-keys' + (includeHidden ? '?includeHidden=true' : ''));
  const form = await superValidate({}, zod4(createUserApiKeySchema), { errors: false });
  const revokeForm = await superValidate({}, zod4(revokeUserApiKeySchema), { errors: false });
  const data = { keys: [], includeHidden, form, revokeForm, ...(loadError ? { loadError } : {}), ...(loadReadOnly ? { loadReadOnly } : {}) };
  mounted = mountComponent(Page as never, { data, form: null } as never);
  await tick(2);
  return mounted.target.textContent!.replace(/\s+/g, ' ').replaceAll("'", '’');
}

describe.each([
  ['the default view', false, EMPTY_DEFAULT],
  ['with hidden keys shown', true, EMPTY_HIDDEN_SHOWN],
])('API key list, %s', (_, includeHidden, empty) => {
  it('shows only the error when the load failed', async () => {
    const text = await mount(includeHidden, ERROR);
    expect(text).toContain(ERROR);
    expect(text).not.toContain(EMPTY_DEFAULT);
    expect(text).not.toContain(EMPTY_HIDDEN_SHOWN);
  });

  it('says there are no keys when the load succeeded with none', async () => {
    const text = await mount(includeHidden);
    expect(text).toContain(empty);
    expect(text).not.toContain(ERROR);
  });
});

describe('portal#3551: a read-only session\'s refused list', () => {
  const RELOAD = '[data-testid="key-list-reload"]';
  const SENTENCE = 'You are viewing as another user, and this session is read-only. Nothing was changed.';

  it('shows the sentence and offers no reload, since none can change the answer', async () => {
    const text = await mount(false, SENTENCE, true);
    expect(text).toContain(SENTENCE);
    expect(mounted!.target.querySelector(RELOAD)).toBeNull();
  });

  it('still offers the reload for a fault that a reload can fix', async () => {
    await mount(false, ERROR);
    expect(mounted!.target.querySelector(RELOAD)).not.toBeNull();
  });
});
