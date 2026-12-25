<script lang="ts">
  import { applyAction, enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";
  import { tick } from "svelte";
  import type { SubmitFunction } from "@sveltejs/kit";
  import LiveRegion from "$lib/components/LiveRegion.svelte";
  import { t } from "$lib/i18n/t";
  import { formatPortalDateTime } from "$lib/format-portal-date";
  import { EARLIER_GRANT_LABEL, type EarlierGrant } from "$lib/grants/earlier";

  // One row's Revoke: ask once (naming the grant and the worker), send the worker and the name the row was given under,
  // and say what the server answered. The row keeps its own state, so the table keys rows by the grant's id.
  let { grant, action }: { grant: EarlierGrant; action: string } = $props();
  let confirming = $state(false);
  let busy = $state(false);
  let refusal = $state<string | null>(null);
  let done = $state(false);
  let doneAt = $state<string | null>(null);
  let revokeButton = $state<HTMLButtonElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let result = $state<HTMLElement>();
  let refusalLine = $state<HTMLElement>();
  const what = $derived({ grant: EARLIER_GRANT_LABEL[grant.name], worker: grant.worker.name });
  const failed = () => t("grants.earlier.failed", "This could not be revoked. Try again.");

  const ask = async () => {
    confirming = true;
    await tick();
    cancelButton?.focus();
  };
  const cancel = async () => {
    confirming = false;
    await tick();
    revokeButton?.focus();
  };
  // Focus goes to the reason, unless the reader moved outside this form while the write was pending.
  const showRefusal = async (message: string) => {
    refusal = message;
    await tick();
    const at = document.activeElement;
    if (!at || at === document.body || refusalLine?.closest("form")?.contains(at)) refusalLine?.focus();
  };
  const submit: SubmitFunction = () => {
    busy = true;
    refusal = null;
    return async ({ result: r }) => {
      busy = false;
      if (r.type === "redirect") {
        // An expired session signs in again; it is not a refusal.
        await applyAction(r);
      } else if (r.type === "success") {
        // The server's own time, or none: the browser's clock is never passed off as the revocation's.
        doneAt = (r.data as { earlier?: { revokedAt?: string | null } } | undefined)?.earlier?.revokedAt ?? null;
        done = true;
        confirming = false;
        await tick();
        result?.focus();
        await invalidateAll();
      } else if (r.type === "failure") {
        await showRefusal(String((r.data as { error?: string } | undefined)?.error ?? failed()));
      } else {
        await showRefusal(failed());
      }
    };
  };
</script>

{#if !grant.revokedAt || done}
<form method="POST" {action} use:enhance={submit} class="space-y-2">
  <input type="hidden" name="workerRef" value={grant.worker.id} />
  <input type="hidden" name="name" value={grant.name} />
  <LiveRegion>
    {#if done}<p bind:this={result} tabindex="-1" class="text-sm">{doneAt
          ? t("grants.revoke.done", "Revoked at {time}.", { time: formatPortalDateTime(doneAt) })
          : t("grants.earlier.revoked", "Revoked")}</p>{/if}
  </LiveRegion>
  <!-- portal#3657: the refusal is announced from a region mounted with the form; focus still goes to the reason inside it. -->
  <LiveRegion data-testid="earlier-revoke-region">
    {#if refusal}<p bind:this={refusalLine} tabindex="-1" class="text-sm text-red-800 dark:text-red-200">{refusal}</p>{/if}
  </LiveRegion>
  {#if done}
    <!-- the row's State column reads Revoked after the reload; nothing more to offer here -->
  {:else if confirming}
    <p class="text-sm">{t("grants.earlier.confirm", "Revoke {grant} from {worker}?", what)}</p>
    <p class="text-sm text-zinc-600 dark:text-zinc-400">{grant.name === "TICKER_SUBSCRIBE_WORKERS"
        ? t("grants.earlier.effect.ticker", "The worker can no longer subscribe or unsubscribe other workers of this App.")
        : t("grants.earlier.effect.folded", "This row allows nothing now. Revoking removes it from the live rows.")}</p>
    <div class="flex flex-wrap gap-2">
      <button bind:this={cancelButton} type="button" disabled={busy} onclick={cancel} class="min-h-11 rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700">{t("grants.cancel", "Cancel")}</button>
      <button type="submit" disabled={busy} class="min-h-11 rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">{t("grants.revoke", "Revoke")}</button>
    </div>
  {:else}
    <button bind:this={revokeButton} type="button" onclick={ask} aria-label={t("grants.earlier.revoke-label", "Revoke {grant} from {worker}", what)} class="min-h-11 rounded-md border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">{t("grants.revoke", "Revoke")}</button>
  {/if}
</form>
{/if}
