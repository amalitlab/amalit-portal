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
  let { rejection, status, hasAssignee = false }: { rejection?: AgentTaskRejection | null; status?: string | null; hasAssignee?: boolean } = $props();
  // The server keeps the latest rejection on the task for good (a later one replaces it). It is news only while the task
  // is still parked (in the backlog with no assignee, hrn:node:hadronmemory.com:specs:cor:agt:050:02); once the owner reassigned, started or ended it, it reads as history, in neutral colours.
  const parked = $derived(status === 'BACKLOG' && !hasAssignee);
</script>

{#if rejection}
  <section
    class={parked
      ? 'rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950'
      : 'rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900'}
    data-testid="task-rejection"
    data-parked={parked}
    aria-labelledby="task-rejection-title"
  >
    <h2 id="task-rejection-title" class={parked ? 'text-sm font-semibold text-amber-900 dark:text-amber-200' : 'text-sm font-semibold text-zinc-800 dark:text-zinc-200'}>
      {parked ? t('app.tasks.rejection.title', 'Rejected') : t('app.tasks.rejection.title-earlier', 'Earlier rejection')}
      <time datetime={rejection.rejectedAt} title={rejection.rejectedAt} class="font-normal">{relativeTime(rejection.rejectedAt, Date.now())}</time>:
      {handBackLabel(rejection.code)}
    </h2>
    {#if rejection.text}
      <p class={parked ? 'mt-1 text-sm whitespace-pre-line break-words text-amber-900 dark:text-amber-100' : 'mt-1 text-sm whitespace-pre-line break-words text-zinc-700 dark:text-zinc-300'} data-testid="task-rejection-text">{rejection.text}</p>
    {/if}
  </section>
{/if}
