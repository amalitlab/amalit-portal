<script lang="ts">
  import { focusTrap } from '$lib/a11y/focus-trap';
  import { consumeEscapeAtDialog, dialogEscapeFallback } from '$lib/a11y/dialog-escape';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';
  // portal#3420: asks once before the memory is detached from an App. The server removes every attachment of this
  // memory to that App, not only the row that was chosen (hrn:node:hadronmemory.com:specs:cor:dmo:060:22), so the
  // question says so. An App the viewer may not see is not named: its row reads "an App in another organization".
  let { app, attachedText = '', busy = false, onconfirm, oncancel }: {
    app: { name: string; urn: string } | null;
    /** When the row was attached: shown for an unnamed App, so two such rows can be told apart. */
    attachedText?: string;
    /** A detach is already in flight: Confirm waits for it rather than silently doing nothing. */
    busy?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();
  const title = $derived(t('memory-info.apps.detach-title', 'Detach from this App'));
  const escapeFallback = { close: () => oncancel() };
</script>
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="fixed inset-0 z-50 flex items-start justify-center px-2 pt-[10vh]" onclick={(e) => { if (e.target === e.currentTarget) oncancel(); }}>
  <div role="dialog" aria-modal="true" aria-label={title} tabindex="-1" use:focusTrap use:dialogEscapeFallback={escapeFallback}
    data-testid="app-attachment-detach-dialog"
    class="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
    onclick={(e) => e.stopPropagation()} onkeydown={(e) => consumeEscapeAtDialog(e, escapeFallback)}>
    <h2 class="text-lg font-semibold text-zinc-900 dark:text-white">{title}</h2>
    {#if app}
      <p class="mt-3 text-sm font-medium text-zinc-900 dark:text-white">{app.name}</p>
      <div class="mt-1"><Urn value={app.urn} type="app" size={10} /></div>
    {:else}
      <p class="mt-3 text-sm font-medium text-zinc-900 dark:text-white">{t('memory-info.apps.unnamed', 'an App in another organization')}</p>
      {#if attachedText}<p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('memory-info.apps.attached-on', 'Attached {date}', { date: attachedText })}</p>{/if}
    {/if}
    <p class="mt-3 text-sm text-zinc-600 dark:text-zinc-300">{t('memory-info.apps.detach-help', 'This removes every attachment of this memory to this App, not only this row. The memory keeps its name, address and content, and can be attached again.')}</p>
    <div class="mt-5 flex justify-end gap-2">
      <button type="button" data-initial-focus onclick={() => oncancel()} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('memory-info.apps.detach-cancel', 'Cancel')}</button>
      <button type="button" disabled={busy} onclick={() => onconfirm()} data-testid="app-attachment-detach-confirm"
        class="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">{t('memory-info.apps.detach-confirm', 'Detach')}</button>
    </div>
  </div>
</div>
