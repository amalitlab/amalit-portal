import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { readFileSync } from 'node:fs';
import TaskCarriedFinish from './TaskCarriedFinish.svelte';
import { AGENT_TASK_DETAIL_QUERY } from '$lib/server/queries';
import { selectsFieldPath } from '$lib/test/graphql-selection';

/** portal#3201 (amalit-server#3672): a task finished for a person shows their words and the worker that carried them. */
const worker = { id: 'w1', kind: 'WORKER', name: 'Gaby', urn: 'hrn:worker:acme.com:team:gaby' };
const html = (props: Record<string, unknown>) => render(TaskCarriedFinish as never, { props: props as never }).body;

describe('TaskCarriedFinish (portal#3201)', () => {
  it('shows the words as plain text and names the carrying worker with its URN', () => {
    const h = html({ words: 'Yes, ship it.\nThanks', carriedBy: worker });
    expect(h).toContain('data-testid="task-carried-words"');
    expect(h).toContain('Yes, ship it.\nThanks');
    expect(h).toContain('Gaby');
    expect(h).toContain('hrn:worker:acme.com:team:gaby');
  });
  it('renders the words as text, never markup', () => {
    const h = html({ words: '<img src=x onerror=alert(1)>', carriedBy: worker });
    expect(h).not.toContain('<img');
    expect(h).toContain('&lt;img');
  });
  it('shows nothing on an ordinary finish, null or absent (a server without the fields)', () => {
    for (const p of [{ words: null, carriedBy: null }, {}, { words: undefined, carriedBy: undefined }]) {
      expect(html(p).trim()).not.toContain('task-carried');
    }
  });
  it('shows the words even when the carrier is not readable, and says nothing about a carrier it lacks', () => {
    const h = html({ words: 'ok', carriedBy: null });
    expect(h).toContain('ok');
    expect(h).not.toContain('task-carried-by');
  });
});

describe('portal#3201 wiring', () => {
  it('the detail read selects result.carriedWords and result.carriedBy', () => {
    expect(selectsFieldPath(AGENT_TASK_DETAIL_QUERY, 'AgentTaskDetail', ['agentTask', 'result', 'carriedWords'])).toBe(true);
    expect(selectsFieldPath(AGENT_TASK_DETAIL_QUERY, 'AgentTaskDetail', ['agentTask', 'result', 'carriedBy', 'urn'])).toBe(true);
  });
  it('the task page renders it inside the Result from the task result', () => {
    const page = readFileSync(new URL('../../../routes/app/apps/[appId]/tasks/[taskId]/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain('<TaskCarriedFinish words={task.result.carriedWords} carriedBy={task.result.carriedBy} />');
  });
});
