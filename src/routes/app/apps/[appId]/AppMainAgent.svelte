<script lang="ts">
  // portal#3797 (amalit-server#8875, #9011): the App's main Agent. An App can have none, after the main Agent was
  // hard-deleted, until a manager names another installed Agent; nothing picks a successor. Only a manager gets the
  // button. The Agent is chosen in the shared picker, never typed, and the server's refusal is shown in words.
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import SelectAgent from '$lib/components/SelectAgent.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';

  type Agent = { id: string; urn: string; name: string };
  let { mainAgent, agents, canManage }: {
    /** `App.mainAgent`: null when the App has none, or when the server withholds it from this caller. */
    mainAgent: Agent | null;
    /** The agents installed in this App. */
    agents: Agent[];
    canManage: boolean;
  } = $props();

  let pickerOpen = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let saved = $state(false);
  let formEl = $state<HTMLFormElement | null>(null);
  let chosenId = $state('');

  // The main Agent is not offered again: naming it changes nothing.
  const candidates = $derived(agents.filter((a) => a.id !== mainAgent?.id));
  const failed = t('app.main-agent.error.failed', 'The main Agent was not changed. Try again.');

  function choose(agent: { id: string }) {
    chosenId = agent.id;
    error = null;
    saved = false;
    // The hidden input takes the value in the same tick the form reads it.
    queueMicrotask(() => formEl?.requestSubmit());
  }

  const submit: SubmitFunction = () => {
    saving = true;
    return async ({ result, update }) => {
      saving = false;
      if (result.type === 'success') {
        saved = true;
        error = null;
      } else if (result.type === 'failure') {
        error = String((result.data as { mainAgentError?: string } | undefined)?.mainAgentError ?? failed);
      } else {
        error = failed;
      }
      await update({ reset: false });
    };
  };
</script>

{#if mainAgent || canManage}
  <section aria-label={t('app.main-agent.label', 'Main Agent')} class="space-y-2">
    <p class="text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.main-agent.label', 'Main Agent')}</p>
    {#if mainAgent}
      <div class="min-w-0">
        <a href="/app/agents/{encodeURIComponent(mainAgent.id)}" class="break-words text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-300" data-testid="main-agent-name">{mainAgent.name}</a>
        <div class="mt-1"><Urn value={mainAgent.urn} type="agent" size={8} linked /></div>
      </div>
    {:else}
      <p class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="main-agent-none">{t('app.main-agent.none', 'This App has no main Agent.')}</p>
    {/if}
    {#if canManage && candidates.length > 0}
      <form bind:this={formEl} method="POST" action="?/setMainAgent" use:enhance={submit}>
        <input type="hidden" name="agentId" value={chosenId} />
        <button
          type="button"
          onclick={() => (pickerOpen = true)}
          disabled={saving}
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          class="min-h-6 rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {mainAgent ? t('app.main-agent.change', 'Change…') : t('app.main-agent.set', 'Set main Agent')}
        </button>
      </form>
      <SelectAgent agents={candidates} bind:open={pickerOpen} onselect={choose} />
    {:else if canManage && !mainAgent}
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.main-agent.none-installed', 'Link an Agent below, then set it as the main Agent.')}</p>
    {/if}
    {#if error}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400" data-testid="main-agent-error">{error}</p>
    {/if}
    <LiveRegion>
      {#if saving}
        <p class="text-sm text-zinc-500">{t('app.main-agent.saving', 'Saving…')}</p>
      {:else if saved}
        <p class="text-sm text-emerald-600 dark:text-emerald-400">{t('app.main-agent.saved', 'Main Agent changed.')}</p>
      {/if}
    </LiveRegion>
  </section>
{/if}
