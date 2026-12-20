<script lang="ts">
  import EarlierGrants from "./EarlierGrants.svelte";
  import type { EarlierGrantPage } from "$lib/grants/earlier";
  let { earlier, revokeAction }: { earlier: EarlierGrantPage | null; revokeAction?: string } = $props();
  export function setEarlier(next: EarlierGrantPage | null) {
    earlier = next;
  }
</script>

<EarlierGrants {earlier} {revokeAction} />
