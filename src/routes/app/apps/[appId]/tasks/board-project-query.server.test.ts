/** portal#3092 — the board reads the served `AgentTask.project` (hadron-server#6316) and nothing else to place a task. */
import { describe, expect, it } from 'vitest';
import { buildSchema, parse, validate } from 'graphql';
import { readFileSync } from 'node:fs';
import { AGENT_TASKS_BOARD_QUERY } from '$lib/server/queries';

describe('board query project selection', () => {
  it('selects the task’s own project, and sends no project filter', () => {
    expect(AGENT_TASKS_BOARD_QUERY).toMatch(/\bproject\s*\{[^}]*\bhandle\b[^}]*\btitle\b[^}]*\}/);
    expect(AGENT_TASKS_BOARD_QUERY).not.toMatch(/projectRef/);
  });
  it('validates against the committed schema snapshot', () => {
    const schema = buildSchema(readFileSync('schema/schema.graphql', 'utf8'));
    expect(validate(schema, parse(AGENT_TASKS_BOARD_QUERY))).toEqual([]);
  });
  it('is not part of the shared row fragment, so the detail and tree reads do not pay for it', async () => {
    const { AGENT_TASK_TREE_QUERY } = await import('$lib/server/queries');
    expect(AGENT_TASK_TREE_QUERY).not.toMatch(/\bproject\s*\{/);
  });
});
