import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { readFileSync } from 'node:fs';
import TaskCarriedFinish from './TaskCarriedFinish.svelte';
import TaskResult from './TaskResult.svelte';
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
  it('keeps the words\' line breaks: the element is whitespace-pre-wrap', () => {
    const h = html({ words: 'one\ntwo', carriedBy: worker });
    expect(h).toMatch(/<p data-testid="task-carried-words" class="[^"]*whitespace-pre-wrap/);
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
  it('shows the carrier alone when no words came with it', () => {
    const h = html({ words: null, carriedBy: worker });
    expect(h).toContain('task-carried-by');
    expect(h).not.toContain('task-carried-words');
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
  it('the Result block the task page renders shows a carried finish, and an ordinary finish shows neither', () => {
    const base = { outcome: 'SUCCESS', summary: 'done', evidence: null, workedFromRoleTaskRefs: null };
    const carried = render(TaskResult as never, { props: { result: { ...base, carriedWords: 'Yes, ship it.', carriedBy: worker } } as never }).body;
    expect(carried).toContain('done');
    expect(carried).toContain('Yes, ship it.');
    expect(carried).toContain('hrn:worker:acme.com:team:gaby');
    const plain = render(TaskResult as never, { props: { result: { ...base, carriedWords: null, carriedBy: null } } as never }).body;
    expect(plain).toContain('done');
    expect(plain).not.toContain('task-carried');
  });
  it('the task page renders the Result block from the task result', () => {
    const page = readFileSync(new URL('../../../routes/app/apps/[appId]/tasks/[taskId]/+page.svelte', import.meta.url), 'utf8');
    expect(page).toMatch(/<TaskResult\s+result=\{task\.result\}/);
  });
});
