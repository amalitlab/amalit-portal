<script lang="ts">
  import { t } from '$lib/i18n/t';
  import { handBackLabel } from '$lib/agent-tasks/hand-back';
  import { relativeTime } from '$lib/tickers/format';
  import type { AgentTaskRejection } from '$lib/agent-tasks/types';

  /**
   * portal#3004 (hadron-server#6054, hrn:node:hadronmemory.com:specs:cor:agt:050:02) — the task's latest rejection, so an owner who
   * opens the parked task sees why it came back. It is read from AgentTask.rejection: the text lives on the task and the
   * task.rejected event carries the code only. Nothing shows when there is none. The text is the assignee's own and is
   * shown as text, never as markup.
   */
  let { rejection }: { rejection?: AgentTaskRejection | null } = $props();
</script>

{#if rejection}
  <section class="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950" data-testid="task-rejection" aria-labelledby="task-rejection-title">
    <h2 id="task-rejection-title" class="text-sm font-semibold text-amber-900 dark:text-amber-200">
      {t('app.tasks.rejection.title', 'Rejected')}
      <time datetime={rejection.rejectedAt} title={rejection.rejectedAt} class="font-normal">{relativeTime(rejection.rejectedAt, Date.now())}</time>:
      {handBackLabel(rejection.code)}
    </h2>
    {#if rejection.text}
      <p class="mt-1 text-sm whitespace-pre-line break-words text-amber-900 dark:text-amber-100" data-testid="task-rejection-text">{rejection.text}</p>
    {/if}
  </section>
{/if}
