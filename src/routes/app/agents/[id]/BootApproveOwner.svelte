<script lang="ts">
  // portal#3182: holds the Approve form for as long as the Agent's page shows a boot prompt, whatever the source mode,
  // so an answer to a press still out is read when it arrives. Leaving the Agent tears this down and drops the press:
  // superforms would otherwise apply a late answer to the next tab for the same Agent (same form id).
  import { onDestroy, untrack, type Snippet } from 'svelte';
  import type { BootSourceView } from '$lib/server/boot-source';
  import { createBootApprove, type ApproveForm, type ApproveSubject } from './boot-approve';

  let { initial, submitted, compiled, tabRead, isBootTabActive, onPress, onApprovalError, children }: {
    initial: ApproveForm; submitted?: ApproveForm | null; compiled?: ApproveSubject; tabRead?: BootSourceView; isBootTabActive: boolean;
    onPress: () => void; onApprovalError: (text: string) => void;
    children: Snippet<[ReturnType<typeof createBootApprove>]>;
  } = $props();
  let lastController: AbortController | null = null;
  onDestroy(() => { lastController?.abort(); approve.dispose(); });
  const approve = untrack(() => createBootApprove(submitted ?? initial, {
    shown: () => isBootTabActive,
    onPress: (controller) => { lastController = controller; onPress(); },
    onApprovalError: (text) => onApprovalError(text),
  }));
  // portal#3235: each read of the compiled prompt, so the lock can follow the page when a reload never settles.
  $effect(() => { const subject = compiled; untrack(() => approve.onPanelRead(subject)); });
  // portal#3238: each load of the tab, which is what ends a read-back.
  $effect(() => { const source = tabRead; untrack(() => approve.onTabRead(source)); });
  // A message does not stay for the reader's next visit to the tab; a 403 or 404 reloads nothing, so it is still here.
  $effect(() => { if (!isBootTabActive) untrack(() => approve.message.set(undefined)); });
</script>

{@render children(approve)}
