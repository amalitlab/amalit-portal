<script lang="ts">
  // portal#3665: lets a test change the page's action result under a mounted row, which does not reset `confirming`.
  import GrantRecord from "./GrantRecord.svelte";
  import type { Grant } from "$lib/grants/types";
  let { grant, actionGrant = null, revokeAction }: { grant: Grant; actionGrant?: Grant | null; revokeAction?: string } = $props();
  export function setActionGrant(next: Grant | null) {
    actionGrant = next;
  }
</script>

<GrantRecord {grant} {actionGrant} {revokeAction} holder={{ id: "w", name: "Worker One" }} />
