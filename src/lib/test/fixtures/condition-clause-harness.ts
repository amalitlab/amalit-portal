// portal#3432: the REAL ConditionBuilder with one literal and one variable clause, at the root and in
// a nested group, mounted in real Chromium by scripts/test-condition-clause-layout.mjs. Synthetic data.
import { mount, unmount } from 'svelte';
import ConditionBuilder from '../../edge-conditions/ConditionBuilder.svelte';
import type { UiCondition, UiGroup } from '../../edge-conditions/types';

export function mountConditionClauses(target: HTMLElement) {
  const clauses = (): UiGroup['children'] => [
    { kind: 'clause', field: 'memory.business_type', operator: '==', value: { kind: 'literal', literal: 'tech' } },
    { kind: 'clause', field: 'memory.business_type', operator: '==', value: { kind: 'variable', path: 'agent.config.threshold' } },
  ];
  const value: UiCondition = {
    kind: 'group',
    combinator: 'and',
    children: [...clauses(), { kind: 'group', combinator: 'or', children: clauses() }],
  };
  const component = mount(ConditionBuilder, { target, props: { value } });
  return () => unmount(component);
}
