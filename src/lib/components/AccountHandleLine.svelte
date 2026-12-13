<script lang="ts">
  /** The sidebar footer's identity line. A person with no handle is a real state the server serves (#3172): render nothing, never a bare "@". */
  let { handle, active = false }: { handle: string | null | undefined; active?: boolean } = $props();
  const shown = $derived(typeof handle === 'string' ? handle.trim() : '');
</script>

{#if shown}
  <span class="min-w-0 flex-1 truncate text-sm {active ? 'font-medium' : ''}">@{shown}</span>
{/if}
