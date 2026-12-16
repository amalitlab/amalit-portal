import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import TaskRejection from './TaskRejection.svelte';

const mounted: { unmount: () => void }[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

async function mountWith(rejection: unknown, status: string | null = 'BACKLOG', hasAssignee = false) {
  const m = mountComponent(TaskRejection as never, { rejection, status, hasAssignee } as never);
  mounted.push(m);
  await tick(2);
  return m.target as HTMLElement;
}

// portal#3004 (hadron-server#6054): the reason on AgentTask.rejection, never read from the event.
describe('TaskRejection (portal#3004)', () => {
  it('shows the reason label, the time and the text', async () => {
    const root = await mountWith({ code: 'CANNOT_DO', text: 'I have no access to that repo.', rejectedAt: '2026-12-16T10:00:00Z' });
    const line = root.querySelector('[data-testid="task-rejection"]')!;
    expect(line.textContent).toContain('Rejected');
    expect(line.textContent).toContain('Can’t do it');
    expect(line.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-16T10:00:00Z');
    expect(line.textContent).toContain('I have no access to that repo.');
  });

  it('shows the label alone when there is no text', async () => {
    const root = await mountWith({ code: 'DUPLICATE', text: null, rejectedAt: '2026-12-16T10:00:00Z' });
    expect(root.textContent).toContain('Duplicate');
    expect(root.querySelector('[data-testid="task-rejection-text"]')).toBeNull();
  });

  it('shows a code the portal does not know as itself', async () => {
    const root = await mountWith({ code: 'SOMETHING_NEW', text: null, rejectedAt: '2026-12-16T10:00:00Z' });
    expect(root.textContent).toContain('SOMETHING_NEW');
  });

  // Jill's P2 on #3368: the server keeps the latest rejection for good, so it only reads as news while the task is parked.
  it('reads as news while the task is parked in the backlog', async () => {
    const root = await mountWith({ code: 'REFUSED', text: null, rejectedAt: '2026-12-16T10:00:00Z' }, 'BACKLOG');
    const line = root.querySelector('[data-testid="task-rejection"]')!;
    expect(line.getAttribute('data-parked')).toBe('true');
    expect(line.querySelector('h2')?.textContent).toContain('Rejected');
    expect(line.className).toContain('amber');
  });

  // Jill's P2 on the delta: the current state is Backlog AND no assignee, as the ruling says.
  it('reads as an earlier rejection when a backlog task has been given an assignee', async () => {
    const root = await mountWith({ code: 'REFUSED', text: null, rejectedAt: '2026-12-16T10:00:00Z' }, 'BACKLOG', true);
    const line = root.querySelector('[data-testid="task-rejection"]')!;
    expect(line.getAttribute('data-parked')).toBe('false');
    expect(line.querySelector('h2')?.textContent).toContain('Earlier rejection');
  });

  it.each(['PENDING', 'STARTED', 'FINISHED', 'CANCELLED'])('reads as an earlier rejection, in neutral colours, once the task is %s', async (status) => {
    const root = await mountWith({ code: 'REFUSED', text: 'old reason', rejectedAt: '2026-12-16T10:00:00Z' }, status);
    const line = root.querySelector('[data-testid="task-rejection"]')!;
    expect(line.getAttribute('data-parked')).toBe('false');
    expect(line.querySelector('h2')?.textContent).toContain('Earlier rejection');
    expect(line.querySelector('h2')?.textContent).not.toMatch(/^\s*Rejected/);
    expect(line.className).not.toContain('amber');
    expect(line.textContent).toContain('old reason');
  });

  it('renders nothing at all when there is no rejection', async () => {
    for (const none of [null, undefined]) {
      const root = await mountWith(none);
      expect(root.querySelector('[data-testid="task-rejection"]')).toBeNull();
      expect(root.textContent?.trim()).toBe('');
    }
  });

  it('shows text as text, never as markup', async () => {
    const root = await mountWith({ code: 'REFUSED', text: '<img src=x onerror=alert(1)>', rejectedAt: '2026-12-16T10:00:00Z' });
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});
