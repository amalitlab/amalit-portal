<!--
  portal#3297 — confirmation before deleting ONE node revision. The delete is final (hrn:node:hadronmemory.com:specs:cor:dmo:060:04),
  so the reader confirms first. Mounted fresh each time it opens. The request is the page's (it shares the History
  action poster); this component only asks, names the revision and shows the failure.
  A delete in flight is not dismissable by ANY route (Escape, the backdrop, Cancel), as in RevisionLabelDialog: the reader
  stays for the answer, so a refusal is never lost to a closed dialog and a late answer never lands on another revision.
-->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { t } from '$lib/i18n/t';
  import { formatPortalDateTime } from '$lib/format-portal-date';
  import { focusTrap } from '$lib/a11y/focus-trap';
  import { consumeEscapeAtDialog, dialogEscapeFallback, type DialogEscapeOptions } from '$lib/a11y/dialog-escape';

  let { revision, busy, readOnly = false, error, onconfirm, oncancel }: {
    revision: { revNo?: number | null; createdAt: string; editedByUser?: { handle?: string | null } | null };
    busy: boolean;
    // The page's live write state: it can turn read-only while the dialog is open (a refreshed load). Cancel stays.
    readOnly?: boolean;
    error: string | null;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  let cancelButton: HTMLButtonElement | undefined;
  // The trap moves focus in; Cancel is where it belongs for a destructive question.
  onMount(() => { void tick().then(() => cancelButton?.focus()); });

  const dismiss = () => { if (!busy) oncancel(); };
  const escape: DialogEscapeOptions = { close: () => oncancel(), suppressed: () => busy };
</script>

<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
  <button type="button" tabindex="-1" class="absolute inset-0 cursor-default bg-black/30" aria-label={t('node.history.delete-dialog.cancel', 'Cancel')} onclick={dismiss}></button>
  <div role="dialog" aria-modal="true" aria-labelledby="revision-delete-heading" aria-describedby="revision-delete-warning" tabindex="-1" use:focusTrap use:dialogEscapeFallback={escape} onkeydown={(event) => consumeEscapeAtDialog(event, escape)} class="relative w-full max-w-md rounded-xl border border-red-200 bg-white p-5 shadow-xl dark:border-red-900 dark:bg-zinc-900">
    <h3 id="revision-delete-heading" class="text-sm font-semibold text-red-600 dark:text-red-400">{t('node.history.delete-dialog.heading', 'Delete this revision?')}</h3>
    <p id="revision-delete-warning" class="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{t('node.history.delete-dialog.warning', 'This permanently deletes the selected revision. The node itself is unchanged. This cannot be undone.')}</p>
    <p class="mt-2 text-xs text-zinc-500" data-testid="delete-revision-target">{revision.revNo != null ? `${t('node.history.delete-dialog.rev', 'Revision')} ${revision.revNo} · ` : ''}{formatPortalDateTime(revision.createdAt)}{revision.editedByUser?.handle ? ` · @${revision.editedByUser.handle}` : ''}</p>
    {#if error}<p role="alert" class="mt-2 text-xs text-red-500" data-testid="delete-revision-error">{error}</p>{/if}
    <div class="mt-4 flex items-center justify-end gap-2">
      <button type="button" bind:this={cancelButton} onclick={dismiss} disabled={busy} class="text-sm text-zinc-500 hover:text-zinc-700 disabled:opacity-50 dark:hover:text-zinc-300">{t('node.history.delete-dialog.cancel', 'Cancel')}</button>
      <button type="button" onclick={onconfirm} disabled={busy || readOnly} class="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">{busy ? t('node.history.delete-dialog.working', 'Deleting…') : t('node.history.delete-dialog.confirm', 'Delete')}</button>
    </div>
  </div>
</div>
