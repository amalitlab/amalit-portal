<script lang="ts">
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import type { SubmitFunction } from "@sveltejs/kit";
  import LiveRegion from "$lib/components/LiveRegion.svelte";
  import { t } from "$lib/i18n/t";
  import type { EarlierGrant } from "$lib/grants/earlier";

  // One row's Revoke: ask once, send the worker and the name the row was given under, and say what the server answered.
  let { grant, action, locked = false }: { grant: EarlierGrant; action: string; locked?: boolean } = $props();
  let confirming = $state(false);
  let busy = $state(false);
  let refusal = $state<string | null>(null);
  let revokedAt = $state<string | null>(null);
  const shownRevokedAt = $derived(revokedAt ?? grant.revokedAt);

  const submit: SubmitFunction = () => {
    busy = true;
    refusal = null;
    return async ({ result }) => {
      busy = false;
      if (result.type === "success") {
        const row = (result.data as { earlier?: { revokedAt: string | null } } | undefined)?.earlier;
        revokedAt = row?.revokedAt ?? new Date().toISOString();
        confirming = false;
        await invalidateAll();
      } else if (result.type === "failure") {
        refusal = String((result.data as { error?: string } | undefined)?.error ?? t("grants.earlier.failed", "This could not be revoked. Try again."));
      } else {
        refusal = t("grants.earlier.failed", "This could not be revoked. Try again.");
      }
    };
  };
</script>

<form method="POST" {action} use:enhance={submit} class="space-y-2">
  <input type="hidden" name="workerRef" value={grant.worker.id} />
  <input type="hidden" name="name" value={grant.name} />
  <LiveRegion>
    {#if shownRevokedAt && revokedAt}<p class="text-sm">{t("grants.revoke.done", "Revoked at {time}.", { time: shownRevokedAt })}</p>{/if}
  </LiveRegion>
  {#if refusal}<p role="alert" class="text-sm text-red-800 dark:text-red-200">{refusal}</p>{/if}
  {#if shownRevokedAt}
    {#if !revokedAt}<span class="text-sm text-zinc-500">{t("grants.earlier.revoked", "Revoked")}</span>{/if}
  {:else if confirming}
    <p class="text-sm">{t("grants.earlier.confirm", "Revoke this grant?")}</p>
    <div class="flex flex-wrap gap-2">
      <button type="button" disabled={busy || locked} onclick={() => (confirming = false)} class="min-h-11 rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700">{t("grants.cancel", "Cancel")}</button>
      <button type="submit" disabled={busy || locked} class="min-h-11 rounded-md bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50">{t("grants.revoke", "Revoke")}</button>
    </div>
  {:else}
    <button type="button" disabled={locked} onclick={() => (confirming = true)} class="min-h-11 rounded-md border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">{t("grants.revoke", "Revoke")}</button>
  {/if}
</form>
