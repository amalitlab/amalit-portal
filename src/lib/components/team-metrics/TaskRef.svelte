<!--
  amalit-portal#3321 — a task named in a blocker entry (TeamMetricsTaskRef, hadron-server#6662). It links to its task page. `name` is null when
  it is not readable, and then the handle is the link text; the handle stays beside a name so the task can be quoted. `assignee` may be null:
  it says "unassigned", never nothing and never a guess.
-->
<script lang="ts">
  import { t } from '$lib/i18n/t';
  import Urn from '$lib/components/Urn.svelte';
  import type { MetricsTaskRef } from '$lib/team-metrics/types';

  let { task, appId }: { task: MetricsTaskRef; appId: string } = $props();
</script>

<div class="min-w-0">
  <a href={`/app/apps/${appId}/tasks/${encodeURIComponent(task.id)}`} class="font-medium text-indigo-700 [overflow-wrap:anywhere] hover:underline dark:text-indigo-300" data-testid="metrics-task-link">{task.name ?? task.handle}</a>
  {#if task.name}<span class="ml-1 font-mono text-xs text-zinc-500 [overflow-wrap:anywhere] dark:text-zinc-400">{task.handle}</span>{/if}
  <div class="text-xs text-zinc-600 dark:text-zinc-400" data-testid="metrics-task-assignee">
    {#if task.assignee}
      {task.assignee.name ?? task.assignee.id.slice(0, 8)}
      {#if task.assignee.urn}<div class="mt-0.5"><Urn value={task.assignee.urn} type={task.assignee.kind === 'WORKER' ? 'worker' : undefined} size={8} /></div>{/if}
    {:else}
      {t('team-metrics.blockers.unassigned', 'unassigned')}
    {/if}
  </div>
</div>
