<script lang="ts">
  import { isFullNodeUrn, locOfSameMemoryTarget, moveTargetProblem, resolveMoveLocationInput } from '$lib/urn/move-destination';

  /**
   * #1164 — the Move dialog's Location field: the loc of the destination in the
   * node's OWN memory. `target` stays the one value the form submits (the hidden
   * input), so Location and the full-URN field cannot disagree. This component
   * never decides which mode the dialog is in: an empty or odd value is still
   * Location, so clearing the field cannot swap it out from under the cursor
   * (#1192 review). The dialog switches to the full URN only on an explicit act.
   */
  let {
    memoryUrn,
    target = $bindable(),
    inputClass,
    invalid = false,
    error,
    describedby,
    onForeignTarget,
  }: {
    memoryUrn: string;
    target: string;
    inputClass: string;
    invalid?: boolean;
    error?: string;
    describedby?: string;
    /** The typed value is a URN outside this memory, which Location cannot show (#3298). */
    onForeignTarget?: () => void;
  } = $props();

  const errorText = $derived(error || undefined);
  // What was typed, kept only so a refused value (a URN that is not a valid node
  // URN) stays visible and editable here next to its error, instead of the field
  // blanking it (#3299).
  let draft = $state('');
  const location = $derived(
    locOfSameMemoryTarget(memoryUrn, target) ?? (moveTargetProblem(target) !== null ? draft : ''),
  );
</script>

<input type="hidden" name="target" value={target} />
<input
  id="moveTarget"
  type="text"
  value={location}
  oninput={(e) => {
    draft = e.currentTarget.value;
    target = resolveMoveLocationInput(memoryUrn, draft);
    // #3298: a valid full node URN in another memory makes this a cross-memory
    // move. Location shows only this memory's locs, so hand over to the full-URN
    // view, where the destination memory is visible. Anything else that is not a
    // loc of this memory (a refused URN) stays here as an editable draft with its
    // error (#3299).
    if (isFullNodeUrn(target) && locOfSameMemoryTarget(memoryUrn, target) === null) onForeignTarget?.();
  }}
  spellcheck="false"
  aria-invalid={invalid ? 'true' : undefined}
  aria-describedby={describedby}
  class="{inputClass} font-mono text-xs {invalid ? 'border-red-500 focus:border-red-500' : ''}"
/>
{#if errorText}
  <!-- aria-describedby points here: a refused move must say why in Location mode too (#1192 QA). -->
  <p id="moveTargetError" class="mt-1 text-xs text-red-500">{errorText}</p>
{/if}
