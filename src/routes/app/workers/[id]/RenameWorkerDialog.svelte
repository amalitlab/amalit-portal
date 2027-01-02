<script lang="ts">
  // portal#3306 (hadron-server#1077) — the confirmation a rename waits behind. It shows the worker's
  // history counts from the server and offers Confirm only while it has all three numbers on
  // screen: a failed read shows an error and a Close, and the rename is never sent.
  import { onMount, onDestroy } from 'svelte';
  import { applyAction, enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';
  import type { RenameResult, WorkerHistoryCounts } from '$lib/workers/rename-worker';

  let { worker, name, counts, workerKey, onresult, onclose, returnFocusTo, action = '?/renameWorker' }: {
    worker: { name: string | null; displayName?: string; urn: string | null };
    /** The new name, as typed. */
    name: string;
    /** `null` when the counts could not be read. */
    counts: WorkerHistoryCounts | null;
    workerKey: string;
    /** The mutation answered (a refusal or the new name); the parent shows it and closes this. */
    onresult: (result: RenameResult) => void;
    onclose: () => void;
    /** Where focus goes on close. A click does not focus a button in Safari or Firefox on macOS, so activeElement is not the opener there. */
    returnFocusTo?: HTMLElement;
    action?: string;
  } = $props();

  let dialog: HTMLDialogElement;
  let firstButton = $state<HTMLButtonElement | undefined>();
  let pending = $state(false);
  let alive = true;
  let tearingDown = false;
  // The name this dialog was opened for. A successful rename refreshes `worker.name` under an open dialog.
  // svelte-ignore state_referenced_locally
  const oldName = worker.displayName ?? worker.name ?? '';

  onMount(() => {
    const active = document.activeElement;
    // Whatever holds focus is the opener (Enter in the field leaves it there); when nothing does, as after a
    // click in Safari, the button that was pressed.
    const opener = active && active !== document.body ? active : returnFocusTo;
    dialog.showModal();
    firstButton?.focus();
    return () => { tearingDown = true; dialog.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  });
  onDestroy(() => { alive = false; });
  function close() { if (!pending) onclose(); }
  // Some browsers close the modal on a second Escape despite preventDefault() on `cancel`. The dialog
  // is then closed while the parent still holds the preview, so Rename could not reopen it: report the
  // close, or, while the rename is in flight, put the modal back.
  function closed() {
    if (tearingDown || !alive) return;
    if (pending) { if (!dialog.open) dialog.showModal(); return; }
    onclose();
  }

  const submit: SubmitFunction = ({ cancel }) => {
    if (pending || !counts) { cancel(); return; }
    pending = true;
    return async ({ result, update }) => {
      // An expired session answers with a redirect to sign-in: follow it, never report it as unknown.
      if (result.type === 'redirect') { await applyAction(result); if (alive) pending = false; return; }
      const data = result.type === 'success' || result.type === 'failure' ? (result.data as { rename?: RenameResult } | undefined)?.rename : undefined;
      if (result.type === 'success') await update({ reset: false });
      if (!alive) return;
      pending = false;
      if (data && data.key === workerKey) { onresult(data); return; }
      onresult({ key: workerKey, refusal: { code: null, outcomeUnknown: true, message: t('worker.rename.error.unknown', 'We couldn’t tell whether this worked. Reload the page to see this worker’s current name before you try again.') } });
    };
  };

  const rows = $derived(counts ? [
    { id: 'sessions', label: t('worker.rename.count.sessions', 'Sessions'), value: counts.sessions },
    { id: 'chat-messages', label: t('worker.rename.count.chat', 'Chat messages'), value: counts.chatMessages },
    { id: 'work-records', label: t('worker.rename.count.work', 'Work records'), value: counts.workRecords },
  ] : []);
</script>

<dialog bind:this={dialog} aria-labelledby="rename-worker-title" aria-describedby="rename-worker-description"
  oncancel={(event) => { event.preventDefault(); close(); }}
  onclose={closed}
  data-testid="rename-dialog"
  class="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[85dvh] overflow-auto rounded-xl border border-zinc-200 bg-white p-5 text-zinc-900 shadow-xl backdrop:bg-black/60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
  <h2 id="rename-worker-title" class="text-lg font-semibold break-words">{t('worker.rename.dialog.title', 'Rename {old} to {new}?', { old: oldName, new: name })}</h2>
  {#if worker.urn}<div class="mt-2"><Urn value={worker.urn} type="worker" size={11} /></div>{/if}

  {#if counts}
    <div id="rename-worker-description" class="mt-4 space-y-3 text-sm text-zinc-600 dark:text-zinc-300">
      <p>{t('worker.rename.dialog.history', 'This worker has this history:')}</p>
      <dl class="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 rounded-md border border-zinc-200 p-3 dark:border-zinc-700" data-testid="rename-counts">
        {#each rows as row (row.id)}
          <dt>{row.label}</dt><dd class="text-right font-medium tabular-nums text-zinc-900 dark:text-white" data-testid="rename-count-{row.id}">{row.value}</dd>
        {/each}
      </dl>
      <p>{t('worker.rename.dialog.stays', 'The slug and URN change with the name, and the old URN no longer resolves. Old chat messages and work records keep the old name.')}</p>
    </div>
    <form method="POST" {action} use:enhance={submit} class="mt-4">
      <input type="hidden" name="name" value={name} />
      <LiveRegion>{#if pending}<p class="mb-3 text-sm">{t('worker.rename.dialog.pending', 'Renaming…')}</p>{/if}</LiveRegion>
      <div class="flex flex-wrap justify-end gap-3">
        <button bind:this={firstButton} type="button" onclick={close} disabled={pending} class="rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-600">{t('worker.rename.dialog.cancel', 'Cancel')}</button>
        <button type="submit" disabled={pending} class="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">{t('worker.rename.dialog.confirm', 'Rename')}</button>
      </div>
    </form>
  {:else}
    <p id="rename-worker-description" role="alert" class="mt-4 text-sm text-red-700 dark:text-red-300" data-testid="rename-counts-failed">{t('worker.rename.dialog.counts-failed', 'We couldn’t read this worker’s history, so it can’t be renamed right now. Try again in a moment.')}</p>
    <div class="mt-4 flex justify-end">
      <button bind:this={firstButton} type="button" onclick={close} class="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-600">{t('worker.rename.dialog.close', 'Close')}</button>
    </div>
  {/if}
</dialog>
