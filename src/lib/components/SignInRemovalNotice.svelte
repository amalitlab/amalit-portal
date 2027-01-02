<script lang="ts">
  /**
   * amalit-portal#3833 (amalit-server#9907): the notice, on every signed-in page, of a pending removal of one of the person's own
   * sign-ins. It names the provider and the earliest date, and nothing else about the request (the server sends no reason and no
   * administrator). It is calm, not an error. It has no close button: it goes when the request stops being OPEN, which the person
   * can do with the stop beside it.
   *
   * The date: the portal's own formatter, in the browser's time zone. The server renders one zone and the browser another, so the
   * text is re-formatted once the page is live (the `live` read below) and the server's text never stands for the person's.
   */
  import { onMount } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import SignInRemovalStop from '$lib/components/SignInRemovalStop.svelte';
  import { formatPortalDate } from '$lib/format-portal-date';
  import { signInRemovalStrings } from '$lib/i18n/sign-in-removal-strings';
  import { removalProviderName, stopOutcomeText, type SignInRemovalsView, type StopOutcome } from '$lib/sign-in-removals/model';

  let { removals }: { removals: SignInRemovalsView | undefined } = $props();

  let live = $state(false);
  onMount(() => { live = true; });
  const dateText = (iso: string) => { void live; return formatPortalDate(iso); };

  const open = $derived(removals?.kind === 'ok' ? removals.open : []);
  let outcomes = $state<StopOutcome[]>([]);
  // A line about a request that is still listed would sit beside its own sentence; the answer belongs to the request once it is gone.
  const lines = $derived(outcomes.filter((o) => !open.some((r) => r.id === o.id)));

  // An answer is for the page it was given on; the next page starts clean.
  afterNavigate(() => { outcomes = []; });
  const onOutcome = (o: StopOutcome) => { outcomes = [...outcomes.filter((x) => x.id !== o.id), o]; };
</script>

{#if open.length > 0 || lines.length > 0 || outcomes.length > 0}
  <section
    aria-label={signInRemovalStrings.region()}
    data-testid="sign-in-removal-notice"
    class="sticky top-[var(--nav-h,3.5625rem)] z-30 border-b border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-100"
  >
    <ul class="space-y-3">
      {#each open as r (r.id)}
        <li data-testid="sign-in-removal" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div class="min-w-0 [overflow-wrap:anywhere]">
            <p>{signInRemovalStrings.notice(removalProviderName(r.provider), dateText(r.effectiveAt))}</p>
            <p class="mt-0.5 text-indigo-800 dark:text-indigo-200">{signInRemovalStrings.how()}</p>
          </div>
          <SignInRemovalStop id={r.id} provider={r.provider} {onOutcome} />
        </li>
      {/each}
    </ul>
    <LiveRegion>
      {#each lines as o (o.id)}
        <p data-testid="sign-in-removal-outcome" class="mt-2 [overflow-wrap:anywhere]">{stopOutcomeText(o)}</p>
      {/each}
    </LiveRegion>
  </section>
{/if}
