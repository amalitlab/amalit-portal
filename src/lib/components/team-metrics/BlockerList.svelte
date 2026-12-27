<!--
  amalit-portal#3321 — one started project's blockers: one line per (blocked task, open blocker) pair, newest blocker first, as the server
  answered. `total` counts pairs and is exact, so a cut list says "N of TOTAL blockers" and never "tasks". The list is never "not visible":
  a reader who may not read the tasks gets no `projects` at all, so `total` 0 here is a project with no blockers.
-->
<script lang="ts">
  import { t } from '$lib/i18n/t';
  import type { MetricsBlockers } from '$lib/team-metrics/types';
  import TaskRef from './TaskRef.svelte';

  let { blockers, appId }: { blockers: MetricsBlockers; appId: string } = $props();
  const shown = $derived(blockers.entries.length);
  // Up to 200 pairs a project, ten projects a page: the entries are built when the list is opened, never up front.
  let open = $state(false);
</script>

{#if blockers.total === 0}
  <span class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="metrics-no-blockers">{t('team-metrics.blockers.none', 'No blockers')}</span>
{:else}
  <details class="min-w-0" data-testid="metrics-blockers" bind:open>
    <summary class="cursor-pointer select-none rounded text-sm text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300">
      <span class="tabular-nums font-semibold">{blockers.total}</span> {blockers.total === 1 ? t('team-metrics.blockers.one', 'blocker') : t('team-metrics.blockers.many', 'blockers')}
    </summary>
    {#if blockers.truncated}
      <p class="mt-2 text-xs text-amber-800 dark:text-amber-300" data-testid="metrics-blockers-truncated">{t('team-metrics.blockers.truncated', '{shown} of {total} blockers. The list is cut short.', { shown, total: blockers.total })}</p>
    {/if}
    {#if open}
    <ul class="mt-2 space-y-3">
      {#each blockers.entries as e, i (`${e.blocked.id}:${e.blocker.id}:${i}`)}
        <li class="grid gap-1 text-sm sm:grid-cols-[1fr_auto_1fr] sm:items-start sm:gap-3" data-testid="metrics-blocker-entry">
          <div><span class="block text-xs text-zinc-500 dark:text-zinc-400">{t('team-metrics.blockers.blocked', 'Blocked')}</span><TaskRef task={e.blocked} {appId} /></div>
          <span class="hidden text-zinc-400 sm:block" aria-hidden="true">←</span>
          <div><span class="block text-xs text-zinc-500 dark:text-zinc-400">{t('team-metrics.blockers.blocker', 'Blocked by')}</span><TaskRef task={e.blocker} {appId} /></div>
        </li>
      {/each}
    </ul>
    {/if}
  </details>
{/if}
