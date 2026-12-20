<script lang="ts">
  import EarlierGrants from "./EarlierGrants.svelte";
  import type { EarlierGrantPage } from "$lib/grants/earlier";
  let { earlier, appId = "app-a", revokeAction }: { earlier: EarlierGrantPage | null; appId?: string; revokeAction?: string } = $props();
  export function setEarlier(next: EarlierGrantPage | null, nextAppId?: string) {
    if (nextAppId) appId = nextAppId;
    earlier = next;
  }
</script>

<EarlierGrants {earlier} {appId} {revokeAction} />
