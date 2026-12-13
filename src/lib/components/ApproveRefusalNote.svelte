<!--
  portal#3176 — inside the error boundaries that can catch a node page's failed reload after a refused Approve.
  Kit shows the error page when only the first data request failed, and the page holding the refusal is gone.
  Says the refusal once, to the same viewer on the same node path (see $lib/approve-refusal-marker).
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import { takeApproveRefusal } from '$lib/approve-refusal-marker';

  // After mount, so a server render and a hydration agree on nothing shown.
  let text = $state<string | null>(null);
  onMount(() => {
    text = takeApproveRefusal({ viewer: ($page.data as { user?: { id?: string } | null }).user?.id, path: $page.url.pathname });
  });
</script>

<p role="alert" data-testid="approve-refusal-page" class="mt-4 text-sm text-red-700 empty:hidden dark:text-red-300">{text}</p>
