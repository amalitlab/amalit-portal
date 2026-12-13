<!-- Stands in for TopicGraph in jsdom tests. The real one builds its vis datasets once, in onMount, so what a mount
     reads from `data` is what the canvas shows; this records that, per mount. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { GraphViewData } from '$lib/types';
  import { graphBuiltFrom } from './graph-built-from';

  let { data }: { data: GraphViewData; focusId?: string | null; basePath?: string } = $props();
  onMount(() => {
    graphBuiltFrom.push(data.topics.map((t) => t.id));
  });
</script>

<div data-testid="graph-probe">{data.topics.length}</div>
