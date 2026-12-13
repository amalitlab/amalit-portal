<script lang="ts">
  // portal#3182: BootPromptSource needs the page-held Approve form. This hosts it the way the page does, for a component
  // mounted on its own (tests), with the same abort-on-teardown and message-clearing lifecycle.
  import type { ComponentProps } from 'svelte';
  import BootApproveOwner from './BootApproveOwner.svelte';
  import BootPromptSource from './BootPromptSource.svelte';
  import type { ApproveForm } from './boot-approve';

  let { approveInitial, approveSubmitted = null, ...rest }: Omit<ComponentProps<typeof BootPromptSource>, 'approveForm' | 'refusal'> & {
    approveInitial: ApproveForm; approveSubmitted?: ApproveForm | null;
  } = $props();
  let refusal = $state<string | null>(null);
</script>

<BootApproveOwner initial={approveInitial} submitted={approveSubmitted} onTab={rest.shown ?? true} onPress={() => (refusal = null)} onRefusal={(text) => (refusal = text)}>
  {#snippet children(approveForm)}
    <BootPromptSource {...rest} {refusal} {approveForm} />
  {/snippet}
</BootApproveOwner>
