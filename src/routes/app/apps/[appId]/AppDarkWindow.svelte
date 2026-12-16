<!--
  portal#3303 (hadron-server#4531, hrn:node:hadronmemory.com:specs:cor:agt:050:34): the App's dark-team window, on
  the Settings tab.

  The user wants to say how long the whole team may stay silent before the platform raises a dark-team alarm. They
  type a number of seconds and save it. Whoever may read the team's health reads the value; whoever manages the App
  changes it. The server stays the authority on both and on the range, so its sentence is what a refusal shows;
  the page only checks that the field holds a whole number.
-->
<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { isUncertainResult } from '$lib/write-recovery.svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { t } from '$lib/i18n/t';

  type Read = { kind: 'ok'; seconds: number } | { kind: 'hidden' } | { kind: 'failed' };
  let { read, canManage, embedded = false }: {
    /** Inside a titled section: the section's heading is the title, so none is drawn here. */
    embedded?: boolean;
    /** The loader's read: the window, `hidden` (the server's refusal) or `failed`. */
    read: Read | null;
    /** The viewer manages the App and acts as themselves. */
    canManage: boolean;
  } = $props();

  const saved = $derived(read?.kind === 'ok' ? read.seconds : null);
  let draft = $state<string | null>(null);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let ok = $state(false);
  const value = $derived(draft ?? (saved === null ? '' : String(saved)));
  const dirty = $derived(draft !== null && draft.trim() !== String(saved));

  const failed = t('app.dark-window.error.failed', 'Not saved. Try again.');
  const submit: SubmitFunction = () => {
    saving = true;
    error = null;
    ok = false;
    return async ({ result, update }) => {
      saving = false;
      if (result.type === 'success') {
        await update({ reset: false });
        draft = null;
        ok = true;
        return;
      }
      // No answer, or one that may have come after the commit: re-read, and if the page now holds what was
      // typed the save happened. Sending the same number again is harmless.
      if (isUncertainResult(result)) {
        await invalidateAll().catch(() => {});
        if (!dirty) {
          draft = null;
          ok = true;
        } else {
          error = t('app.dark-window.unconfirmed', 'Couldn’t confirm the save. Your value is kept: save again if it isn’t what is stored.');
        }
        return;
      }
      if (result.type === 'failure') {
        error = String((result.data as { teamDarkWindowError?: string } | undefined)?.teamDarkWindowError ?? failed);
        return;
      }
      error = failed;
    };
  };

  function edit(e: Event) {
    draft = (e.currentTarget as HTMLInputElement).value;
    ok = false;
    error = null;
  }

  const inputClass = 'w-32 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 pointer-coarse:min-h-11 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white';
  const buttonClass = 'rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white pointer-coarse:min-h-11 hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50';
  const help = t('app.dark-window.help', 'The team counts as dark when it stays silent this long. From 600 to 86400 seconds. The default is 1800.');
</script>

{#if read && read.kind !== 'hidden'}
  <section class="max-w-lg" aria-labelledby={embedded ? undefined : 'dark-window-title'}>
    {#if !embedded}<h2 id="dark-window-title" class="mb-2 font-semibold text-zinc-900 dark:text-white">{t('app.dark-window.title', 'Dark-team window')}</h2>{/if}

    {#if read.kind === 'failed'}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">{t('app.dark-window.read-failed', 'The dark-team window couldn’t be loaded.')}</p>
    {:else if canManage}
      <form method="POST" action="?/setTeamDarkWindow" use:enhance={submit} novalidate class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <label for="dark-window-input" class="text-sm text-zinc-700 dark:text-zinc-300">{t('app.dark-window.input', 'Seconds')}</label>
          <input id="dark-window-input" name="seconds" type="text" inputmode="numeric" autocomplete="off" {value} oninput={edit} disabled={saving} aria-describedby="dark-window-help" class={inputClass} />
          <button type="submit" class={buttonClass} disabled={!dirty || saving}>{saving ? t('app.dark-window.saving', 'Saving…') : t('app.dark-window.save', 'Save')}</button>
        </div>
        <p id="dark-window-help" class="text-sm text-zinc-500 dark:text-zinc-400">{help}</p>
        <LiveRegion class="idle:absolute">
          {#if ok}<span class="text-sm text-emerald-600 dark:text-emerald-400">{t('app.dark-window.saved', 'Saved.')}</span>{/if}
        </LiveRegion>
        {#if error}
          <p role="alert" class="text-sm text-red-600 dark:text-red-400">{error}</p>
        {/if}
      </form>
    {:else}
      <p class="text-sm text-zinc-700 dark:text-zinc-300">{t('app.dark-window.value', '{seconds} seconds', { seconds: String(saved) })}</p>
      <p class="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{help}</p>
      <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('app.dark-window.read-only', 'Only whoever manages this App can change this.')}</p>
    {/if}
  </section>
{/if}
