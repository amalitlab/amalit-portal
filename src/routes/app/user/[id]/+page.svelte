<script lang="ts">
  import { BRAND } from '$lib/brand';
  import Urn from '$lib/components/Urn.svelte';
  import HeldWorkersTable from '$lib/components/HeldWorkersTable.svelte';
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import { browser } from '$app/environment';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import PasskeyConfirmationNotice from '$lib/components/PasskeyConfirmationNotice.svelte';
  import { adminDeleteStrings, ADMIN_DELETE_REASON_MAX } from '$lib/i18n/admin-delete-user-strings';
  import { t } from '$lib/i18n/t';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form?: ActionData } = $props();
  const user = $derived(data.user);
  const held = $derived(data.heldWorkers);

  // Best public identifier we're allowed to show: handle, then @github.
  // Never a name or email (the profile selects only public fields).
  const label = $derived(user.handle ? `@${user.handle}` : user.githubUsername ? `@${user.githubUsername}` : null);

  // Avatar fallback: first character of the best identifier, uppercased.
  const initial = $derived((user.handle ?? user.githubUsername ?? '?').charAt(0).toUpperCase());

  // portal#3646 — a platform admin deletes this account. The deletion's own answer decides what the page says: after a
  // success the action is not offered again, and nothing re-reads the user (the handle is freed by the deletion).
  const adminDelete = $derived(form && 'adminDelete' in form ? (form.adminDelete ?? null) : null);
  const deleteConfirmation = $derived(form && 'deleteConfirmation' in form ? form.deleteConfirmation : null);
  const deleted = $derived(!!(form && 'deleted' in form && form.deleted));
  const confirmWord = $derived(user.handle || user.githubUsername || user.id);
  // The reason survives a refused attempt (in the form, never in a URL); back from a fresh sign-in both fields are empty.
  let reason = $state(untrack(() => (form && 'adminDelete' in form ? (form.adminDelete?.reason ?? '') : '')));
  let typed = $state('');
  let open = $state(untrack(() => !!adminDelete || data.reauthDelete));
  let deleting = $state(false);
  // SvelteKit reuses this page across /app/user URLs: a reason written for one person must not travel to the next.
  let shownFor = untrack(() => user.id);
  $effect(() => {
    if (user.id === shownFor) return;
    shownFor = user.id;
    reason = '';
    typed = '';
    open = false;
  });
  const reasonLength = $derived([...reason.trim()].length);
  // Why the submit is off, in the words the action would refuse with, named once and tied to both fields and the button.
  const why = $derived(
    reasonLength < 1
      ? adminDeleteStrings.errorReasonRequired()
      : reasonLength > ADMIN_DELETE_REASON_MAX
        ? adminDeleteStrings.errorReasonTooLong(ADMIN_DELETE_REASON_MAX)
        : typed.trim() !== confirmWord
          ? adminDeleteStrings.errorConfirmMismatch(confirmWord)
          : null,
  );
  const armed = $derived(reasonLength >= 1 && reasonLength <= ADMIN_DELETE_REASON_MAX && typed.trim() === confirmWord);
</script>

<svelte:head><title>{label ?? t('user.profile.title', 'Profile')} · {BRAND}</title></svelte:head>

<div class="space-y-6">
<div class="max-w-lg">
  <section class="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
    <div class="flex items-center gap-4 px-5 py-5">
      {#if user.avatarUrl}
        <img src={user.avatarUrl} alt="" class="h-16 w-16 shrink-0 rounded-full" />
      {:else}
        <span
          class="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xl font-medium text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300"
        >{initial}</span>
      {/if}

      <div class="min-w-0 flex-1">
        {#if user.urn}
          <Urn value={user.urn} type="user" />
        {:else if label}
          <span class="truncate font-mono text-lg font-medium text-zinc-900 dark:text-white">{label}</span>
        {:else}
          <span class="text-sm text-zinc-500 dark:text-zinc-400"
            >{t('user.profile.no-handle', 'This user has not set a handle.')}</span
          >
        {/if}
      </div>
    </div>
  </section>
</div>

{#if data.canAdminDelete || deleted}
  <section class="max-w-lg space-y-4 rounded-xl border border-red-300 bg-white p-5 dark:border-red-800 dark:bg-zinc-900" data-testid="admin-delete">
    <h2 class="font-medium text-zinc-900 dark:text-white">{adminDeleteStrings.heading()}</h2>

    <LiveRegion>
      {#if deleted}
        <p data-testid="admin-delete-done" class="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200">
          {adminDeleteStrings.deleted()}
        </p>
      {/if}
    </LiveRegion>

    {#if !deleted}
      <p class="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{adminDeleteStrings.consequences()}</p>
      <p class="text-sm text-zinc-600 dark:text-zinc-400">{adminDeleteStrings.recorded()}</p>

      {#if deleteConfirmation}
        <PasskeyConfirmationNotice confirmation={deleteConfirmation} act="delete-other-account" testid="admin-delete-confirmation" />
      {/if}

      {#if data.reauthDelete && !adminDelete && !deleteConfirmation}
        <p data-testid="admin-delete-reauth" class="rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
          {adminDeleteStrings.reauthLine()}
        </p>
      {/if}

      {#if adminDelete}
        <div role="alert" data-testid="admin-delete-error" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          <p>{adminDelete.error}</p>
          {#if adminDelete.blockingOrgs.length > 0}
            <ul class="mt-2 list-disc space-y-1 pl-5">
              {#each adminDelete.blockingOrgs as org (org.id)}
                <li><a href="/app/orgs/{encodeURIComponent(org.id)}" class="font-medium underline">{org.name}</a> <code class="font-mono text-xs">{org.id}</code></li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}

      {#if deleteConfirmation?.kind !== 'pending'}
        <details bind:open>
          <summary class="inline-block cursor-pointer select-none list-none rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950">
            {adminDeleteStrings.button()}
          </summary>
          <form
            method="POST"
            action="?/deleteUser"
            class="mt-3 space-y-3"
            use:enhance={() => {
              deleting = true;
              return async ({ update }) => {
                try {
                  // The account is gone: reloading the page's data would read it again (and 404 over the answer).
                  await update({ reset: false, invalidateAll: false });
                } finally {
                  deleting = false;
                  typed = '';
                }
              };
            }}
          >
            <input type="hidden" name="userId" value={user.id} />
            <div class="space-y-1">
              <label for="adminDeleteReason" class="block text-sm font-medium text-zinc-700 dark:text-zinc-300">{adminDeleteStrings.reasonLabel()}</label>
              <textarea
                id="adminDeleteReason"
                name="reason"
                rows="3"
                required
                bind:value={reason}
                aria-describedby={browser && why ? 'adminDeleteReasonHelp adminDeleteWhy' : 'adminDeleteReasonHelp'}
                class="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:border-red-800 dark:bg-zinc-950 dark:text-white"
              ></textarea>
              <p id="adminDeleteReasonHelp" class="text-xs text-zinc-500 dark:text-zinc-400">{adminDeleteStrings.reasonHelp(ADMIN_DELETE_REASON_MAX)}</p>
            </div>
            <div class="space-y-1">
              <label for="adminDeleteConfirm" class="block text-sm font-medium text-zinc-700 dark:text-zinc-300">{adminDeleteStrings.confirmLabel(confirmWord)}</label>
              <input
                id="adminDeleteConfirm"
                name="confirm"
                type="text"
                autocomplete="off"
                spellcheck="false"
                bind:value={typed}
                aria-describedby={browser && why ? 'adminDeleteWhy' : undefined}
                class="w-full rounded-lg border border-red-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus:border-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:border-red-800 dark:bg-zinc-950 dark:text-white"
              />
            </div>
            {#if browser && why}
              <p id="adminDeleteWhy" data-testid="admin-delete-why" class="text-xs text-zinc-600 dark:text-zinc-400">{why}</p>
            {/if}
            <div class="flex items-center gap-3">
              <!-- The gate is a JS-only enhancement; the action re-checks the reason and the handle either way. -->
              <button
                type="submit"
                disabled={browser && (!armed || deleting)}
                aria-describedby={browser && why ? 'adminDeleteWhy' : undefined}
                class="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleting ? adminDeleteStrings.submitting() : adminDeleteStrings.submit()}
              </button>
              <button
                type="button"
                onclick={() => { open = false; typed = ''; reason = ''; }}
                class="px-3 py-2 text-sm text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
              >
                {adminDeleteStrings.cancel()}
              </button>
            </div>
          </form>
        </details>
      {/if}
    {/if}
  </section>
{/if}

<!-- #919 — the profile's tabs. Workers is the first and, for now, only one
     (Holger), built as a real tab strip so later tabs slot in beside it. -->
<div>
  <div role="tablist" aria-label={t('user.profile.tabs', 'Profile sections')} class="flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
    <button
      type="button"
      role="tab"
      id="user-tab-workers"
      aria-selected="true"
      aria-controls="user-panel-workers"
      class="-mb-px shrink-0 whitespace-nowrap border-b-2 border-indigo-500 px-3 py-2 text-sm font-medium text-zinc-900 dark:text-white"
    >
      {t('user.profile.tab.workers', 'Workers')}
    </button>
  </div>
  <div role="tabpanel" id="user-panel-workers" aria-labelledby="user-tab-workers" class="pt-4">
    <p class="mb-3 text-sm text-zinc-500 dark:text-zinc-400">
      {t('user.workers.intro', 'Workers this user holds, in Apps you can see. A worker with a live session is marked “Active now”.')}
    </p>
    {#if !held.ok}
      <p role="alert" data-testid="held-workers-failed" class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
        {t('user.workers.failed', 'The workers could not be loaded: {detail}', { detail: held.detail })}
      </p>
    {:else if held.items.length === 0}
      <!-- Not "holds no workers": holds in Apps this viewer cannot read are
           invisible here by design, so the honest claim is about visibility. -->
      <p data-testid="held-workers-empty" class="text-sm text-zinc-500 dark:text-zinc-400">
        {t('user.workers.empty', 'No workers you can see are held by this user.')}
      </p>
    {:else}
      <!-- Every visible held worker: the loader pages to completion, so the
           grid never holds a partial roster it would have to caveat. -->
      <!-- Keyed by the profile: SvelteKit reuses this page across /app/user
           URLs, and a reused grid would carry the last profile's search into
           this one, where it can hide every row (@codex on #930). -->
      {#key user.id}
        <HeldWorkersTable workers={held.items} />
      {/key}
    {/if}
  </div>
</div>
</div>
