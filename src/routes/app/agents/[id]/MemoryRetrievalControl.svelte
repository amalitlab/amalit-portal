<script lang="ts">
  // portal#1961 (amalit-server#3951, hrn:node:hadronmemory.com:specs:cor:dmo:050:09): the row says whether the chatbot answers from this
  // memory and lets its manager change that. The control is offered wherever the row's role editor is; the server's gate is the
  // authority, and a refusal is shown as the server worded it, under this row only.
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { t } from '$lib/i18n/t';

  // `refusal` is the page's form data when the refusal came back from a plain post (no JavaScript), named for one memory.
  let { memoryId, name, retrieval, refusal = null }: { memoryId: string; name: string; retrieval: boolean; refusal?: string | null } = $props();

  let saving = $state(false);
  let error = $state<string | null>(null);
  const failed = t('agent.memories.retrieval.failed', 'Not saved. Try again.');

  const submit: SubmitFunction = () => {
    saving = true;
    error = null;
    return async ({ result, update }) => {
      saving = false;
      if (result.type === 'failure') {
        error = String((result.data as { retrievalError?: string } | undefined)?.retrievalError ?? failed);
        return;
      }
      if (result.type === 'error') { error = failed; return; }
      await update({ reset: false });
    };
  };
</script>

<div class="flex flex-wrap items-center gap-2">
  <span class={retrieval
    ? 'rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
    : 'rounded-full border border-zinc-300 bg-zinc-50 px-2.5 py-0.5 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'}>
    {retrieval ? t('agent.memories.retrieval.on', 'Searched') : t('agent.memories.retrieval.off', 'Not searched')}
  </span>
  <form method="POST" action="?/setMemoryRetrieval" use:enhance={submit} class="flex items-center">
    <input type="hidden" name="memoryId" value={memoryId} />
    <input type="hidden" name="retrieval" value={retrieval ? 'false' : 'true'} />
    <button type="submit" disabled={saving}
      aria-label={retrieval ? t('agent.memories.retrieval.stop-for', 'Stop the chatbot searching {name}', { name }) : t('agent.memories.retrieval.start-for', 'Let the chatbot search {name}', { name })}
      class="rounded-lg border border-zinc-300 px-2.5 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
      {retrieval ? t('agent.memories.retrieval.stop', 'Stop') : t('agent.memories.retrieval.start', 'Search')}
    </button>
  </form>
  {#if error ?? refusal}<p role="alert" class="basis-full text-xs text-red-600 dark:text-red-400">{error ?? refusal}</p>{/if}
</div>
