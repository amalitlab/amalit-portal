<!--
  portal#3310 — the advice a link write carried: a link with the same name already points the other way.
  The server's text and remedy are shown as sent (not translated, like the task warnings); the existing link's URN is
  a chip under its text, and a link with no URN shows no chip. The link is a chip, not a link: the resolver has no edge
  page. A feedback notice, not tabular data. The region is always mounted and only its content comes and goes (portal#2344), so mount it without an {#if}.
  Draws nothing when there is nothing to say.

  portal#3809: `overlay` lays the notice over the top of its positioned parent instead of in the page flow, so a canvas
  below it does not move when advice arrives after a drag. The box can then cover what is under it, so it carries a
  Dismiss button; new advice shows again.
-->
<script lang="ts">
  import Urn from '$lib/components/Urn.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';
  import type { ReverseLinkAdvice } from '$lib/reverse-link-advice';

  let { advice, overlay = false }: { advice: ReverseLinkAdvice[]; overlay?: boolean } = $props();

  // portal#3809: the advice the person dismissed, by content (a parent may hand a new array for the same answer); a different
  // answer, which names another link, shows again.
  const key = $derived(JSON.stringify(advice.map((w) => [w.code, w.edgeUrn, w.text])));
  let dismissedKey = $state<string | null>(null);
  const shown = $derived(overlay && dismissedKey === key ? [] : advice);

  // portal#3808: the server sends one remedy per link, so several links repeat the same sentence. When every remedy that is there is
  // the same sentence, it shows once under the list; remedies that differ stay with their own link.
  const remedies = $derived([...new Set(advice.map((w) => w.remedy).filter((r): r is string => !!r))]);
  const sharedRemedy = $derived(remedies.length === 1 ? remedies[0] : null);

  // portal#3809: the Dismiss button leaves the page while it holds focus, which would drop a keyboard user to the top of the document.
  // Focus goes to the overlay's positioned parent (the canvas box), made focusable for the purpose.
  function dismiss(from: Element | null) {
    dismissedKey = key;
    const host = from?.closest('[role="status"]')?.parentElement;
    if (!host) return;
    host.setAttribute('tabindex', '-1');
    host.focus({ preventScroll: true });
  }
</script>

<LiveRegion class={overlay ? 'pointer-events-none absolute inset-x-2 top-2 z-10' : ''}>
{#if shown.length > 0}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div onkeydown={overlay ? (e) => { if (e.key === 'Escape') dismiss(e.currentTarget) } : undefined} class="{overlay ? 'pointer-events-auto shadow-lg' : 'mb-3'} rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="reverse-link-warnings">
    {#if overlay}
      <div class="flex items-start justify-between gap-2">
        <p class="font-semibold">{t('link.reverse.title', 'A link in both directions')}</p>
        <button type="button" class="shrink-0 rounded px-2 py-1 text-sm underline hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700" onclick={(e) => dismiss(e.currentTarget)}>{t('link.reverse.dismiss', 'Dismiss')}</button>
      </div>
    {:else}
      <p class="font-semibold">{t('link.reverse.title', 'A link in both directions')}</p>
    {/if}
    <ul class="mt-1 space-y-2">
      {#each shown as w, i (i)}
        <li class="min-w-0" data-warning-code={w.code}>
          <p class="break-words">{w.text}</p>
          {#if w.edgeUrn}
            <p class="mt-1 min-w-0"><Urn value={w.edgeUrn} copyUrl={false} compact wrap label={t('link.reverse.label', 'existing link')} /></p>
          {/if}
          {#if w.remedy && !sharedRemedy}
            <p class="mt-1 text-sm">{w.remedy}</p>
          {/if}
        </li>
      {/each}
    </ul>
    {#if sharedRemedy}
      <p class="mt-2 text-sm">{sharedRemedy}</p>
    {/if}
  </div>
{/if}
</LiveRegion>
