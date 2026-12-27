<!--
  portal#3201 (amalit-server#3672, hrn:node:hadronmemory.com:specs:cor:agt:050:08) — a task assigned to a person that a worker
  of the App finished for them: the person's words as the worker quoted them, and the worker that carried them. Read only.
  An ordinary finish has neither, and a response that carries neither renders nothing. (A server that does not know the
  fields rejects the whole detail read instead: see the comment at AGENT_TASK_DETAIL_QUERY.)

  The words are the person's, typed outside the platform: shown as text, never as markup, with line breaks kept.
-->
<script lang="ts">
  import { t } from '$lib/i18n/t';
  import PartyLabel from '$lib/components/agent-tasks/PartyLabel.svelte';
  import type { AgentTaskParty } from '$lib/agent-tasks/types';

  let { words, carriedBy }: { words?: string | null; carriedBy?: AgentTaskParty | null } = $props();
</script>

{#if words || carriedBy}
  <div class="min-w-0 space-y-1 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
    {#if words}
      <p class="text-xs font-medium text-zinc-500 dark:text-zinc-400">{t('app.tasks.carried.words', "The assignee's words, as quoted")}</p>
      <p data-testid="task-carried-words" class="whitespace-pre-wrap text-zinc-800 [overflow-wrap:anywhere] dark:text-zinc-100">{words}</p>
    {/if}
    {#if carriedBy}
      <div data-testid="task-carried-by" class="min-w-0 pt-1 text-xs">
        <p class="text-zinc-500 dark:text-zinc-400">{t('app.tasks.carried.by', 'Carried by')}</p>
        <PartyLabel party={carriedBy} />
      </div>
    {/if}
  </div>
{/if}
