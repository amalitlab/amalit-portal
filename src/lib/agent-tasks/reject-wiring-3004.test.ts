import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGENT_TASK_DETAIL_QUERY } from '$lib/server/queries';

/**
 * portal#3004: the parts of the Reject feature a component test cannot reach, because no test mounts the task page. Gabriel's P3 on
 * #3368: dropping any of these left every other pin green, and each one silently hides the reason from the owner.
 */
describe('Reject wiring (portal#3004)', () => {
  it('the task detail read selects AgentTask.rejection with its code, text and time', () => {
    expect(AGENT_TASK_DETAIL_QUERY).toMatch(/rejection\s*\{\s*code\s+text\s+rejectedAt\s*\}/);
  });

  it('the task page renders the rejection from the task and passes its status', () => {
    const page = readFileSync(new URL('../../routes/app/apps/[appId]/tasks/[taskId]/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain('<TaskRejection rejection={task.rejection} status={task.status} hasAssignee={!!task.assignee} />');
  });
});
