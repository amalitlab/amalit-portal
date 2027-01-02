<script lang="ts">
  /**
   * amalit-portal#3833: the one stop control, used by the notice and by the settings list. A form posted to the account page's own
   * `stopSignInRemoval` action (kit's origin check is its CSRF protection), so it works without JavaScript; with it, the answer is
   * read here and handed up, and the layout's read is taken again. A second press while one is out does nothing.
   */
  import { enhance } from '$app/forms';
  import { signInRemovalStrings } from '$lib/i18n/sign-in-removal-strings';
  import { bestEffortInvalidateAll } from '$lib/best-effort-invalidate-all';
  import { removalProviderName, type StopOutcome } from '$lib/sign-in-removals/model';

  let { id, provider, onOutcome }: { id: string; provider: string; onOutcome: (o: StopOutcome) => void } = $props();

  let stopping = $state(false);
  const providerName = $derived(removalProviderName(provider));
  const KINDS = ['stopped', 'not-found', 'refused', 'failed'] as const;

  /** Only a closed set of answers is believed; anything else is a failure to stop, never a success. */
  function outcomeOf(data: unknown): StopOutcome {
    const o = (data as { signInRemovalStop?: { id?: unknown; kind?: unknown; provider?: unknown } } | null | undefined)?.signInRemovalStop;
    const kind = KINDS.find((k) => k === o?.kind);
    if (!kind || o?.id !== id) return { id, kind: 'failed' };
    return kind === 'stopped' ? { id, kind, provider: typeof o.provider === 'string' ? o.provider : provider } : { id, kind };
  }
</script>

<form
  method="POST"
  action="/app/account?/stopSignInRemoval"
  use:enhance={({ cancel }) => {
    // The button is disabled while a stop is out; this is the same guard for a submit by any other route (Enter, a script).
    if (stopping) { cancel(); return; }
    stopping = true;
    return async ({ result }) => {
      try {
        onOutcome(result.type === 'success' || result.type === 'failure' ? outcomeOf(result.data) : { id, kind: 'failed' });
        // Taken again whatever the answer: stopped, gone or failed, the list on screen is the server's now.
        await bestEffortInvalidateAll('sign-in-removal');
      } finally {
        stopping = false;
      }
    };
  }}
>
  <input type="hidden" name="requestId" value={id} />
  <button
    type="submit"
    disabled={stopping}
    aria-label={signInRemovalStrings.stopLabel(providerName)}
    class="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 disabled:opacity-50"
  >{stopping ? signInRemovalStrings.stopping() : signInRemovalStrings.stop()}</button>
</form>
