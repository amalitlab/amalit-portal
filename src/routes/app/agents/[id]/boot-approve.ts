// The Approve form of the Boot prompt tab (portal#3182). It is a factory so the page can create the form above the
// tab's source-mode branch: an answer to a press still out must be read after the tab has left source mode.
import { get, writable } from 'svelte/store';
import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
import { invalidateAll } from '$app/navigation';
import { t } from '$lib/i18n/t';
import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
import type { bootApproveSchema } from './schema';

export type ApproveForm = SuperValidated<Infer<typeof bootApproveSchema, 'zod4'>, App.Superforms.Message>;

export type BootApproveHooks = {
  /** Whether the reader is on the Boot prompt tab now. */
  shown: () => boolean;
  /** A new press starts: the previous refusal is history. Returns nothing; the press holds its own abort controller. */
  onPress: (controller: AbortController) => void;
  /** A refusal for the press: the page holds it, because the reload that follows it clears the form's message. */
  onApprovalError: (text: string) => void;
};

export function createBootApprove(initial: ApproveForm, hooks: BootApproveHooks) {
  // Superforms marks the form idle when its element is torn down, so a press still out would read as finished after a
  // remount and Approve would send a second request. The in-flight state lives here, with the held form, until the
  // answer or an error arrives (portal#3182, security F1).
  const inFlight = writable(false);
  let reload: Promise<unknown> = Promise.resolve();
  const unconfirmed = postFailureText({ kind: 'change', what: t('form.boot-approve.unconfirmed', 'the revision was approved') });
  const approve = superForm(initial, {
    onSubmit: ({ controller, cancel }) => {
      if (get(inFlight)) { cancel(); return; }
      inFlight.set(true);
      hooks.onPress(controller);
    },
    resetForm: false, clearOnSubmit: 'none', invalidateAll: 'force',
    // portal#2751: the POST may have gone through, so the copy says it is unconfirmed and that trying again is safe.
    // The outcome is also handed to the page: after the tab leaves source mode no step 4 reads this form's message.
    // Applied answers (success or failure) end here, once superforms has applied them and its own refresh is done.
    onUpdated: async () => { await reload; inFlight.set(false); },
    onError: (event?: unknown) => {
      inFlight.set(false);
      postFailureOnError((): MessageSink => approve.message, unconfirmed)(event);
      hooks.onApprovalError(unconfirmed);
    },
    // A revision that moved on under the manager: the page reloads with the newest one. The reload rebinds
    // superForm from the fresh loader form and clears its message, so the refusal is handed to the page first
    // (hrn:node:hadronmemory.com:hadron-portal:findings:invalidateall-drops-failed-action-form).
    onResult: ({ result, cancel }) => {
      // The lock holds through applying the result and the refresh that follows it (portal#3182, blind P2): the
      // old revision is still on screen until then. It is released by onUpdated, onError, or a path below.
      if (result.type === 'redirect') inFlight.set(false);
      // An answer that arrives while the tab is hidden is not applied at all, so no message waits there and the
      // reader is not pulled back. The server may have acted, so the panel still reads it back. A redirect (the
      // session ended) is left to kit.
      if (!hooks.shown() && result.type !== 'redirect') { cancel(); invalidateAll().catch(() => {}).finally(() => inFlight.set(false)); return; }
      if (result.type !== 'failure') return;
      const said = (result.data as { form?: { message?: App.Superforms.Message } } | undefined)?.form?.message;
      if (said?.type === 'error') hooks.onApprovalError(said.text);
      // A reload that fails leaves the refusal and the old revision on screen; Refresh is the retry.
      if (result.status === 409) reload = invalidateAll().catch(() => {});
    },
  });
  return { ...approve, inFlight };
}
