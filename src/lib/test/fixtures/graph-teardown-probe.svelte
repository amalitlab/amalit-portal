<!-- Stands in for TopicGraph in jsdom tests: like the real one, tearing it down clears the shared selection. -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { graphState } from '$lib/components/GraphState.svelte';
  import { graphTeardowns } from './graph-teardowns';

  let { data }: { data: { topics: unknown[] }; focusId?: string | null; basePath?: string } = $props();
  onDestroy(() => { graphTeardowns.count++; graphState.selectedNodeId = null; });
</script>

<div data-testid="graph-teardown-probe">{data.topics.length}</div>
