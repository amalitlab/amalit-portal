/**
 * portal#3697: a Worker's URN text changes on rename and its slug may come to name another Worker, so a link to a Worker that the
 * caller knows by id goes to the id, not to the URN's resolver.
 */
import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import Urn from './Urn.svelte';

const WORKER = 'hrn:worker:hadronmemory.com:hadron-dev-team:gil';

describe('Urn.svelte, a linked worker chip given the worker id (#3697)', () => {
  it('links to /app/workers/<id>, not to the URN resolver', () => {
    const { body } = render(Urn, { props: { value: WORKER, type: 'worker', linked: true, workerId: 'w-1' } });
    expect(body).toContain('href="/app/workers/w-1"');
    expect(body).not.toContain('/app/u/');
  });

  it('encodes the id in the path', () => {
    const { body } = render(Urn, { props: { value: WORKER, type: 'worker', linked: true, workerId: 'a/b c' } });
    expect(body).toContain('href="/app/workers/a%2Fb%20c"');
  });

  it('keeps the resolver link when no id is known', () => {
    const { body } = render(Urn, { props: { value: WORKER, type: 'worker', linked: true } });
    expect(body).toContain('href="/app/u/');
  });

  it('still shows the URN text it was given', () => {
    const { body } = render(Urn, { props: { value: WORKER, type: 'worker', linked: true, workerId: 'w-1' } });
    expect(body).toContain('hadron-dev-team');
  });
});
