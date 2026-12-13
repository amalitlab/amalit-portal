<script lang="ts">
  // portal#3182: BootPromptSource needs the page-held Approve form. This hosts it the way the page does, for a component
  // mounted on its own (tests), with the same abort-on-teardown and message-clearing lifecycle. Props are explicit,
  // not spread, so the amber guard has nothing unresolved to track.
  import type { ComponentProps } from 'svelte';
  import BootApproveOwner from './BootApproveOwner.svelte';
  import BootPromptSource from './BootPromptSource.svelte';
  import type { ApproveForm } from './boot-approve';

  type Source = ComponentProps<typeof BootPromptSource>;
  let { approveInitial, approveSubmitted = null, agentId, shown = true, source, compiled, compileInitial, compileSubmitted, canManage = null, noPointer = false, showProvenance = true }: Omit<Source, 'approveForm' | 'refusal'> & {
    approveInitial: ApproveForm; approveSubmitted?: ApproveForm | null;
  } = $props();
  let refusal = $state<string | null>(null);
</script>

<BootApproveOwner initial={approveInitial} submitted={approveSubmitted} isBootTabActive={shown} onPress={() => (refusal = null)} onApprovalError={(text) => (refusal = text)}>
  {#snippet children(approveForm)}
    <BootPromptSource {agentId} {shown} {source} {compiled} {compileInitial} {compileSubmitted} {canManage} {noPointer} {showProvenance} {refusal} {approveForm} />
  {/snippet}
</BootApproveOwner>
