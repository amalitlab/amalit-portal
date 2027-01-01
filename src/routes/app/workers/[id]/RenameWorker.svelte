<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  // portal#3306 (hadron-server#1077; hrn:node:hadronmemory.com:specs:cor:agt:020:02) — rename a worker
  // from its page. Offered by the loader only to an App manager acting as themselves; the server stays
  // the authority and its refusals are shown, never pre-empted. Submit reads the history counts and
  // opens the confirmation; only Confirm there sends the rename.
  import { tick } from 'svelte';
  import { applyAction, enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { t } from '$lib/i18n/t';
  import { isNameRefusal, type RenamePreviewResult, type RenameRefusal, type RenameResult } from '$lib/workers/rename-worker';
  import RenameWorkerDialog from './RenameWorkerDialog.svelte';

  let { worker, workerKey, previewAction = '?/renameWorkerPreview', renameAction = '?/renameWorker' }: {
    worker: { name: string | null; displayName?: string; urn: string | null };
    workerKey: string;
    previewAction?: string;
    renameAction?: string;
  } = $props();

  // The typed value is the reader's: a refusal never resets it. A successful rename moves it to the new name.
  // The page keys this component on the worker, so a different worker is a fresh mount.
  // svelte-ignore state_referenced_locally
  let typed = $state(worker.name ?? '');
  let reading = $state(false);
  let preview = $state<{ name: string; counts: RenamePreviewResult['counts'] } | null>(null);
  let refusal = $state<RenameRefusal | null>(null);
  let done = $state<string | null>(null);
  let input: HTMLInputElement | undefined = $state();
  let submitButton: HTMLButtonElement | undefined = $state();

  const readCounts: SubmitFunction = ({ cancel }) => {
    // An unchanged name is not a rename: no dialog, nothing sent.
    if (reading) { cancel(); return; }
    if (typed.trim() === (worker.name ?? '')) { refusal = null; done = null; cancel(); return; }
    reading = true; refusal = null; done = null;
    return async ({ result }) => {
      reading = false;
      // An expired session answers with a redirect to sign-in: follow it, never swallow it.
      if (result.type === 'redirect') { await applyAction(result); return; }
      const data = result.type === 'success' || result.type === 'failure' ? (result.data as { renamePreview?: RenamePreviewResult } | undefined)?.renamePreview : undefined;
      if (data && data.key === workerKey && data.refusal) { refusal = data.refusal; return; }
      // No usable answer is a failed read: the dialog then offers no confirm.
      preview = { name: data && data.key === workerKey ? data.name : typed.trim(), counts: data && data.key === workerKey ? data.counts : null };
    };
  };

  async function answered(result: RenameResult) {
    preview = null;
    if (result.ok) { done = result.name; typed = result.name; refusal = null; return; }
    refusal = result.refusal;
    // The modal is still open until the next flush; focus the field once it is gone, or the focus is lost.
    await tick();
    input?.focus();
  }
</script>

<section class="max-w-lg space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" aria-labelledby="worker-rename-title" data-testid="rename-worker">
  <h2 id="worker-rename-title" class="font-semibold text-zinc-900 dark:text-white">{t('worker.rename.title', 'Rename worker')}</h2>
  <form method="POST" action={previewAction} use:enhance={readCounts} class="space-y-2">
    <label for="worker-rename-name" class="block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('worker.rename.name', 'Name')}</label>
    <input id="worker-rename-name" name="name" bind:this={input} bind:value={typed} autocomplete="off"
      aria-invalid={isNameRefusal(refusal) ? 'true' : undefined} aria-describedby={refusal ? 'worker-rename-error' : 'worker-rename-help'}
      class="w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
    <p id="worker-rename-help" class="text-xs text-zinc-500 dark:text-zinc-400">{t('worker.rename.help', 'A different name gives this worker a new slug and URN, and the old URN stops resolving. A change of capitals alone keeps both.')}</p>
    {#if refusal}
      <p id="worker-rename-error" role="alert" class="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300" data-testid="rename-refusal">
        {refusal.message}{#if refusal.code}<code class="mt-1 block text-xs" data-testid="rename-refusal-code">{refusal.code}</code>{/if}
      </p>
    {/if}
    <LiveRegion>
      {#if done}<p class="text-sm text-green-700 dark:text-green-300" data-testid="rename-done">{t('worker.rename.done', 'Renamed to {name}.', { name: done })}</p>{/if}
    </LiveRegion>
    <button bind:this={submitButton} type="submit" aria-disabled={reading ? 'true' : undefined} class="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 aria-disabled:opacity-50">{t('worker.rename.submit', 'Rename')}</button>
  </form>
</section>

{#if preview}
  <RenameWorkerDialog {worker} name={preview.name} counts={preview.counts} {workerKey} returnFocusTo={submitButton} action={renameAction} onresult={answered} onclose={() => (preview = null)} />
{/if}
