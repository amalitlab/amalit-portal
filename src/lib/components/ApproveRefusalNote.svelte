<!--
  portal#3176 — inside the error boundaries that can catch a node page's failed reload after a refused Approve.
  Kit shows the error page when only the first data request failed, and the page holding the refusal is gone.
  Says the refusal once, to the same viewer on the same node path (see $lib/approve-refusal-marker).
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { page } from '$app/stores';
  import { takeApproveRefusal } from '$lib/approve-refusal-marker';

  const viewer = $derived(($page.data as { user?: { id?: string } | null } | undefined)?.user?.id);
  const path = $derived($page.url.pathname);
  const error = $derived($page.error);
  const status = $derived($page.status);

  // Kit keeps a boundary mounted across error navigations, so what was taken for one error is dropped at the next.
  // An effect, so a server render and a hydration agree on nothing shown.
  let text = $state<string | null>(null);
  $effect(() => {
    const on = { viewer, path };
    void error;
    void status;
    untrack(() => (text = takeApproveRefusal(on)));
  });
</script>

<!-- Always rendered, so a screen reader has the region before the text arrives. -->
<p role="alert" data-testid="approve-refusal-page" class="mt-4 text-sm text-red-700 empty:m-0 dark:text-red-300">{text}</p>
