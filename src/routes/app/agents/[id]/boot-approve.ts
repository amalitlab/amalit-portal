// The Approve form of the Boot prompt tab (portal#3182). It is a factory so the page can create the form above the
// tab's source-mode branch: an answer to a press still out must be read after the tab has left source mode.
import { get, writable } from 'svelte/store';
import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
import { invalidateAll } from '$app/navigation';
import { t } from '$lib/i18n/t';
import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
import type { BootSourceView } from '$lib/server/boot-source';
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

/** What the panel reads of the compiled prompt: enough to tell whether it moved on from the one that was pressed. */
export type ApproveSubject = { id: string; revision: number; pending: boolean };

/** portal#3238, portal#3256: how long a reload of the tab (read-back or Refresh) may take before it says it has not arrived. */
export const READ_BACK_TIMEOUT_MS = 15_000;

/** A read that shows what is there. A failed boot prompt read comes back as data too, and does not count. */
const isUsableBootSource = (source: BootSourceView | undefined) =>
  !!source && source.mode !== 'unknown'
  && !(source.mode === 'source' && !source.compiled && !source.noPointer)
  && !(source.mode === 'source-missing' && !source.compiled && source.canStart);

export function createBootApprove(initial: ApproveForm, hooks: BootApproveHooks) {
  // Superforms marks the form idle when its element is torn down, so a press still out would read as finished after a
  // remount and Approve would send a second request. The in-flight state lives here, with the held form, until the
  // answer or an error arrives (portal#3182, security F1).
  const inFlight = writable(false);
  let reload: Promise<unknown> = Promise.resolve();
  // portal#3235: that reload may never settle. SvelteKit 2.55's `load_data` parses `__data.json` inside a
  // `new Promise(async …)`, so a 200 whose body does not parse leaves `invalidateAll()` pending for good. Once the
  // answer is in, a later read of the panel therefore releases the lock too. `answered` is the press whose answer has
  // arrived and still holds the lock; a new object per press, so a late settle cannot release a later one.
  type Press = { nodeId: string; revision: string };
  let pressed: Press | null = null;
  let answered: Press | null = null;
  // Superforms calls `onUpdated` only after its own refresh, when a later press may be the answered one. So each
  // answer's form is tied to its press when the result arrives (Juniper, F1).
  const pressOfAnswer = new WeakMap<object, Press>();
  const release = (press: Press | null) => {
    if (!press || press !== answered) return;
    answered = null;
    inFlight.set(false);
  };
  // portal#3238: the read-back after an answer. `invalidateAll()` may reject, or never settle (portal#3235), so a timer
  // stands in for the second. It is over when a read of the tab arrives, not when the promise ends.
  const readBackFailed = writable(false);
  const readingBack = writable(false);
  let awaitingUsableRead = false;
  // The press a retry or a Refresh was made for. A usable read releases it, never their promise: kit resolves a
  // superseded `invalidateAll()` without applying a load, and the panel that asked may be gone (portal#3256).
  let rereading: Press | null = null;
  let latestRead = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settleRead = (failed: boolean) => {
    clearTimeout(timer);
    readingBack.set(false);
    readBackFailed.set(failed);
  };
  /** Starts the bound on a read that is out, whoever asked for it. Returns its number. */
  function awaitRead(): number {
    awaitingUsableRead = true;
    readingBack.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => settleRead(true), READ_BACK_TIMEOUT_MS);
    return ++latestRead;
  }
  function readBack(): Promise<void> {
    const read = awaitRead();
    // A rejection says nothing once a newer read-back is out, or a usable read has already arrived.
    return invalidateAll().then(() => {}, () => {
      if (read === latestRead && awaitingUsableRead) settleRead(true);
    });
  }
  const unconfirmed = postFailureText({ kind: 'change', what: t('form.boot-approve.unconfirmed', 'the revision was approved') });
  const approve = superForm(initial, {
    onSubmit: ({ controller, cancel, formData }) => {
      if (get(inFlight)) { cancel(); return; }
      inFlight.set(true);
      pressed = { nodeId: String(formData.get('nodeId')), revision: String(formData.get('revision')) };
      answered = null;
      reload = Promise.resolve();
      hooks.onPress(controller);
    },
    resetForm: false, clearOnSubmit: 'none', invalidateAll: 'force',
    // portal#3235: `inFlight` alone stops a second request. Superforms awaits its own refresh after a success, so an
    // unsettled one leaves its `submitting` set for good, and its default would then cancel every later press.
    multipleSubmits: 'allow',
    // portal#2751: the POST may have gone through, so the copy says it is unconfirmed and that trying again is safe.
    // The outcome is also handed to the page: after the tab leaves source mode no step 4 reads this form's message.
    // Applied answers (success or failure) end here, once superforms has applied them and its own refresh is done.
    onUpdated: async (event) => { const press = pressOfAnswer.get(event.form) ?? null; await reload; release(press); },
    onError: (event?: unknown) => {
      answered = null;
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
      else answered = pressed;
      const said = (result.type === 'success' || result.type === 'failure' ? result.data : undefined) as
        { form?: { message?: App.Superforms.Message } } | undefined;
      if (answered && said?.form) pressOfAnswer.set(said.form, answered);
      // An answer that arrives while the tab is hidden is not applied at all, so no message waits there and the
      // reader is not pulled back. The server may have acted, so the panel still reads it back. A redirect (the
      // session ended) is left to kit.
      if (!hooks.shown() && result.type !== 'redirect') { cancel(); const press = answered; readBack().finally(() => release(press)); return; }
      // portal#3259: superforms awaits its own refresh before it applies a success, so only the bound is added here.
      if (result.type === 'success') { awaitRead(); return; }
      if (result.type !== 'failure') return;
      const message = said?.form?.message;
      if (message?.type === 'error') hooks.onApprovalError(message.text);
      // A reload that fails leaves the refusal and the old revision on screen, and says so (portal#3238).
      if (result.status === 409) reload = readBack();
    },
  });
  return {
    ...approve,
    inFlight,
    readBackFailed,
    readingBack,
    /** The reader asks for the failed read-back again. It only re-reads: nothing is sent to the server's mutations. */
    retryReadBack() {
      if (get(readingBack)) return;
      rereading = answered;
      void readBack();
    },
    /** A load of the tab arrived. */
    onTabRead(source: BootSourceView | undefined) {
      const usable = isUsableBootSource(source);
      if (usable) release(rereading);
      if (!awaitingUsableRead && !get(readBackFailed)) return;
      if (usable) awaitingUsableRead = false;
      settleRead(!usable);
    },
    dispose() { clearTimeout(timer); },
    /** A read of the panel arrived. Releases the lock if it shows that the pressed revision is no longer the one waiting. */
    onPanelRead(subject: ApproveSubject | undefined) {
      if (!answered || !subject) return;
      if (subject.id !== answered.nodeId || String(subject.revision) !== answered.revision || !subject.pending) release(answered);
    },
    /**
     * The reader starts a Refresh. The next usable read re-reads the panel, so it releases the press that is answered
     * now, whatever it shows, and never a later one (Jamir, F1).
     */
    onRefreshStart() { rereading = answered; },
  };
}
