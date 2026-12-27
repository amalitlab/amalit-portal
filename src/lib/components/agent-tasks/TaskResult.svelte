<!--
  A finished task's result: its outcome, summary, evidence, the role tasks it followed and, on a finish a worker carried for a
  person, their words and the carrier (portal#3201). Read only. Split out of the task page so a test can render it.
-->
<script lang="ts">
  import TaskCarriedFinish from '$lib/components/agent-tasks/TaskCarriedFinish.svelte';
  import TaskRoleTaskRefs from '$lib/components/agent-tasks/TaskRoleTaskRefs.svelte';
  import TaskSource from '$lib/components/agent-tasks/TaskSource.svelte';
  import { outcomeClass } from '$lib/agent-tasks/status';
  import type { AgentTaskResult } from '$lib/agent-tasks/types';

  let { result, roleTaskNames }: { result: AgentTaskResult; roleTaskNames?: Record<string, string> } = $props();
</script>

<span class="font-medium {outcomeClass(result.outcome)}">{result.outcome}</span>
{#if result.summary}<p class="whitespace-pre-line text-zinc-700 dark:text-zinc-300">{result.summary}</p>{/if}
{#if result.evidence}<div><TaskSource source={result.evidence} /></div>{/if}
<TaskRoleTaskRefs refs={result.workedFromRoleTaskRefs} names={roleTaskNames} />
<TaskCarriedFinish words={result.carriedWords} carriedBy={result.carriedBy} />
