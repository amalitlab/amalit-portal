<script lang="ts">
  // portal#3238: the read-back after an Approve answer failed. One notice for every mode of the Boot prompt tab, at its
  // top and stuck there, so it is seen on return to the tab and from step 4 alike. Stuck at the bottom it would cover
  // the refusal under step 4 on a phone. Its retry only re-reads.
  import { tick } from 'svelte';
  import { t } from '$lib/i18n/t';
  import type { createBootApprove } from './boot-approve';

  let { approveForm }: { approveForm: ReturnType<typeof createBootApprove> } = $props();
  const failed = $derived(approveForm.readBackFailed);
  const busy = $derived(approveForm.readingBack);

  let region = $state<HTMLElement | null>(null);
  // The button goes with the notice. If it had focus, focus moves to the tab rather than falling to the page body.
  // A store subscriber, not an effect on `$failed`: it runs on the set itself, while the button is still in the page.
  $effect(() => approveForm.readBackFailed.subscribe((now) => {
    if (now || !region?.contains(document.activeElement)) return;
    const panel = region.closest<HTMLElement>('[data-boot-panel]');
    // Only if focus is still lost: something else may have taken it by the time the button is gone.
    void tick().then(() => { if (document.activeElement === document.body) panel?.focus({ preventScroll: true }); });
  }));
</script>

<!-- Always mounted: a live region that is inserted already holding its text is not reliably announced. -->
<div bind:this={region} role="alert" data-boot-readback class="sticky top-[calc(var(--nav-h,3.5625rem)+0.5rem)] z-10 max-w-3xl">
  {#if $failed}
    <div class="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 shadow-sm dark:border-red-800 dark:bg-red-950 dark:text-red-300">
      <p class="min-w-0 flex-1 basis-64">{t('agent.boot.readback-failed', 'The refresh after your Approve didn’t complete, so this tab may be out of date.')}</p>
      <button type="button" aria-disabled={$busy} aria-busy={$busy} onclick={() => approveForm.retryReadBack()} class="rounded-lg border border-red-300 px-3 py-1.5 font-medium hover:bg-red-100 aria-disabled:opacity-50 dark:border-red-700 dark:hover:bg-red-900">{$busy ? t('agent.boot.readback-retrying', 'Trying again…') : t('agent.boot.readback-retry', 'Try again')}</button>
    </div>
  {/if}
</div>
