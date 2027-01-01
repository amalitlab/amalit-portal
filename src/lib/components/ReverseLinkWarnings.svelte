<!--
  portal#3310 — the advice a link write carried: a link with the same name already points the other way.
  The server's text and remedy are shown as sent (not translated, like the task warnings); the existing link's URN is
  a chip under its text, and a link with no URN shows no chip. The link is a chip, not a link: the resolver has no edge
  page. A feedback notice, not tabular data. The region is always mounted and only its content comes and goes (portal#2344), so mount it without an {#if}.
  Draws nothing when there is nothing to say.
-->
<script lang="ts">
  import Urn from '$lib/components/Urn.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';
  import type { ReverseLinkAdvice } from '$lib/reverse-link-advice';

  let { advice }: { advice: ReverseLinkAdvice[] } = $props();

  // portal#3808: the server sends one remedy per link, so several links repeat the same sentence. When every remedy that is there is
  // the same sentence, it shows once under the list; remedies that differ stay with their own link.
  const remedies = $derived([...new Set(advice.map((w) => w.remedy).filter((r): r is string => !!r))]);
  const sharedRemedy = $derived(remedies.length === 1 ? remedies[0] : null);
</script>

<LiveRegion>
{#if advice.length > 0}
  <div class="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="reverse-link-warnings">
    <p class="font-semibold">{t('link.reverse.title', 'A link in both directions')}</p>
    <ul class="mt-1 space-y-2">
      {#each advice as w, i (i)}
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
