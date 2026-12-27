<script lang="ts">
  // portal#3041 (hadron-server#6211): how long this worker runs. The worker's own lifecycle wins over its Agent's; the page says which
  // one applies and where it comes from. `info` null means the caller may see only the worker's profile: nothing is shown, which is
  // not the same as "follows its Agent". Only an App manager gets the buttons; the server stays the authority and its refusal is
  // shown as it comes back. Same shape as the leave-alone control beside it.
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { enhance } from '$app/forms';
  import { beginWrite, clearRecovery, failWrite, isUncertainResult, recoveryOf, settleWriteOutcome } from '$lib/write-recovery.svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { lifecycleLabel, lifecycleMeaning, type Lifecycle, type LifecycleState } from '$lib/workers/lifecycle';
  import { t } from '$lib/i18n/t';

  let { info, canManage, retired = false, ownerId }: { info: LifecycleState | null; canManage: boolean; retired?: boolean; ownerId: string } = $props();

  const key = $derived(`lifecycle:${ownerId}`);
  // What the loader shows, as the write sends it: the worker's own lifecycle, or '' for none.
  const shownValue = (s: LifecycleState | null): string | undefined => (s ? (s.override ?? '') : undefined);
  const effective = $derived<Lifecycle | null>(info ? (info.override ?? info.agent) : null);
  let choosing = $state(false);
  let picked = $state<Lifecycle>('LONG_LIVED');
  let saving = $state(false);
  let feedback = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
  // A committed write with an unconfirmed reload is kept per worker, outside this control's lifetime: the old value must not come back as current.
  const recovery = $derived(recoveryOf(key));
  const locked = $derived(recovery !== undefined);
  $effect(() => {
    if (recovery?.phase === 'stale' && info && shownValue(info) === recovery.value) clearRecovery(key);
  });
  const failed = t('worker.lifecycle.error.failed', 'Not saved. Try again.');

  const submit: SubmitFunction = ({ formData }) => {
    const owner = ownerId;
    const written = String(formData.get('lifecycle') ?? '');
    const token = beginWrite(`lifecycle:${owner}`, written);
    saving = true;
    feedback = null;
    return async ({ result }) => {
      saving = false;
      // A refusal or a GraphQL error response did not commit. No answer at all leaves the outcome unknown: keep the lock and check.
      const uncertain = isUncertainResult(result);
      if (result.type === 'success' || uncertain) {
        feedback = uncertain ? null : { kind: 'ok', text: t('worker.lifecycle.saved', 'Saved.') };
        choosing = false;
        await settleWriteOutcome(`lifecycle:${owner}`, token, written, true, () => (ownerId === owner ? shownValue(info) : undefined), uncertain);
      } else if (result.type === 'failure') {
        failWrite(`lifecycle:${owner}`, token);
        feedback = { kind: 'error', text: String((result.data as { lifecycleError?: string } | undefined)?.lifecycleError ?? failed) };
      } else {
        failWrite(`lifecycle:${owner}`, token);
        feedback = { kind: 'error', text: failed };
      }
    };
  };
  const choose = () => { picked = effective ?? 'LONG_LIVED'; choosing = true; feedback = null; };
  const options: Lifecycle[] = ['LONG_LIVED', 'SHORT_LIVED'];
</script>

{#if info}
  <section class="max-w-lg rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" aria-labelledby="worker-lifecycle-title">
    <h2 id="worker-lifecycle-title" class="mb-2 font-semibold text-zinc-900 dark:text-white">{t('worker.lifecycle.heading', 'Lifecycle')}</h2>
    {#if recovery && recovery.phase !== 'inflight'}
      <p class="text-sm text-zinc-500">{t('worker.lifecycle.unknown', 'The current lifecycle is unknown until this page reloads.')}</p>
    {:else if info.override}
      <p class="text-sm text-zinc-900 dark:text-white"><span class="font-medium">{lifecycleLabel(info.override)}</span>, {t('worker.lifecycle.own', 'set on this worker.')}</p>
      <p class="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{lifecycleMeaning(info.override)}</p>
      {#if info.agent}
        <p class="mt-1 text-sm text-zinc-500">{t('worker.lifecycle.agent-would', 'Its Agent is {lifecycle}.', { lifecycle: lifecycleLabel(info.agent).toLowerCase() })}</p>
      {/if}
    {:else if info.agent}
      <p class="text-sm text-zinc-900 dark:text-white"><span class="font-medium">{lifecycleLabel(info.agent)}</span>, {t('worker.lifecycle.from-agent', 'from its Agent.')}</p>
      <p class="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{lifecycleMeaning(info.agent)}</p>
    {:else}
      <p class="text-sm text-zinc-500">{t('worker.lifecycle.follows', 'It follows its Agent’s lifecycle.')}</p>
    {/if}

    {#if canManage && !retired}
      {#if choosing}
        <form method="POST" action="?/setLifecycle" use:enhance={submit} novalidate class="mt-3 space-y-3">
          <fieldset class="space-y-2">
            <legend class="text-sm text-zinc-700 dark:text-zinc-300">{t('worker.lifecycle.legend', 'Lifecycle for this worker')}</legend>
            {#each options as o (o)}
              <label class="flex items-start gap-2 text-sm text-zinc-900 dark:text-white">
                <input type="radio" name="lifecycle" value={o} bind:group={picked} class="mt-1" />
                <span>{lifecycleLabel(o)}<span class="block text-zinc-500">{lifecycleMeaning(o)}</span></span>
              </label>
            {/each}
          </fieldset>
          <div class="flex items-center gap-2">
            <button type="submit" disabled={saving || locked} class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
              {saving ? t('worker.lifecycle.saving', 'Saving…') : t('worker.lifecycle.save', 'Save')}
            </button>
            <button type="button" onclick={() => { choosing = false; }} class="text-sm text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">{t('worker.lifecycle.cancel', 'Cancel')}</button>
          </div>
        </form>
      {:else}
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={locked} onclick={choose} class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
            {t('worker.lifecycle.change', 'Change…')}
          </button>
          {#if info.override}
            <form method="POST" action="?/setLifecycle" use:enhance={submit} novalidate>
              <input type="hidden" name="lifecycle" value="" />
              <button type="submit" disabled={saving || locked} class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                {saving ? t('worker.lifecycle.saving', 'Saving…') : t('worker.lifecycle.clear', 'Clear')}
              </button>
            </form>
          {/if}
        </div>
      {/if}
      {#if recovery?.phase === 'stale'}
        <div role="alert" class="mt-3 space-y-2 text-sm text-red-600 dark:text-red-400">
          <p>{recovery.uncertain
            ? t('worker.lifecycle.stale-unconfirmed', 'Couldn’t confirm the save, and this page could not reload. Reload the page before relying on what it shows.')
            : t('worker.lifecycle.stale', 'Saved, but this page could not reload and may be out of date. Reload the page before relying on what it shows.')}</p>
          <button type="button" onclick={() => location.reload()} class="rounded-lg border border-zinc-300 px-3 py-1 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">{t('worker.lifecycle.reload', 'Reload')}</button>
        </div>
      {/if}
      {#if feedback?.kind === 'error'}
        <p role="alert" class="mt-3 text-sm text-red-600 dark:text-red-400">{feedback.text}</p>
      {/if}
      <LiveRegion>
        {#if recovery?.uncertain && recovery.phase !== 'stale'}
          <p class="mt-3 text-sm text-zinc-500">{t('worker.lifecycle.unconfirmed', 'Couldn’t confirm the save; checking…')}</p>
        {/if}
      </LiveRegion>
      <LiveRegion>
        {#if feedback?.kind === 'ok'}
          <p class="mt-3 text-sm text-emerald-600 dark:text-emerald-400">{feedback.text}</p>
        {/if}
      </LiveRegion>
    {/if}
  </section>
{/if}
