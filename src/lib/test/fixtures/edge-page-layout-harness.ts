// portal#3441: the REAL node edge page with a flat or a nested condition group, mounted in real
// Chromium by scripts/test-edge-page-layout.mjs. Synthetic data: no server, no form is submitted.
import { mount, tick, unmount, type ComponentProps } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { setStubPage } from '../stubs/app-stores';
import Page from '../../../routes/app/memories/[id]/nodes/[nodeId]/edges/[edgeId]/+page.svelte';
import { edgeDeleteSchema, edgeUpdateSchema } from '../../../routes/app/memories/[id]/nodes/[nodeId]/edges/[edgeId]/schema';

const literal = { '==': [{ var: 'memory.business_type' }, 'tech'] };
const variable = { '==': [{ var: 'memory.business_type' }, { var: 'agent.config.threshold' }] };
// portal#3462: a variable name with no break point, as hostile or unusual input would give.
const unbreakable = { '>': [{ var: 'memory.' + 'x'.repeat(70) }, 3] };
export const CONDITIONS = {
  flat: { and: [literal, variable] },
  nested: { and: [literal, variable, { or: [literal, variable] }] },
  'twice nested': { and: [literal, { or: [variable, { and: [literal, variable] }] }] },
  'long name': { and: [literal, unbreakable] },
  'three deep': { and: [literal, { or: [variable, { and: [literal, { or: [literal, variable] }] }] }] },
};

export async function mountEdgePage(target: HTMLElement, shape: keyof typeof CONDITIONS, { canWriteMemory = true }: { canWriteMemory?: boolean } = {}) {
  setStubPage('https://example.test/app/memories/m1/nodes/n1/edges/e1', { id: 'm1', nodeId: 'n1', edgeId: 'e1' });
  const memory = { id: 'm1', urn: 'ama:mem:example.com:flows' };
  const edge = {
    id: 'e1', name: 'next.1', loc: 'classify:next-1:act', description: null, isRunnable: false,
    condition: CONDITIONS[shape], priority: 0, data: null,
    target: { id: 'n2', loc: 'act', name: 'Act', description: null, tags: [], memory },
  };
  const options = { errors: false } as const;
  const data = {
    graph: { ...memory, name: 'Flows' },
    host: { id: 'n1', loc: 'classify', name: 'Classify', memory, outgoingEdges: [edge] },
    edge, flowFields: [], canWriteMemory,
    form: await superValidate(
      { _kind: 'updateEdge' as const, name: edge.name, description: '', isRunnable: false, priority: '0', condition: JSON.stringify(edge.condition), data: '' },
      zod4(edgeUpdateSchema), options,
    ),
    deleteForm: await superValidate(zod4(edgeDeleteSchema), options),
  };
  const component = mount(Page, { target, props: { data, form: null } as unknown as ComponentProps<typeof Page> });
  await tick();
  return () => unmount(component);
}
