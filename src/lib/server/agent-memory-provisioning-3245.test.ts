import { parse, visit } from 'graphql';
import { describe, expect, it } from 'vitest';
import { AGENT_QUERY } from './queries';

describe('Agent query after memory provisioning removal (#3245)', () => {
  it('does not request memoryProvisioning and retains the other installation fields', () => {
    const fields: string[] = [];
    visit(parse(AGENT_QUERY), { Field(node) { fields.push(node.name.value); } });
    expect(fields).not.toContain('memoryProvisioning');
    expect(fields).toEqual(expect.arrayContaining(['installationPolicy', 'maxMembers', 'memberRoles', 'appCount']));
    // portal#3741: the bundled agents are read through importsPage, not selected here.
    expect(fields).not.toContain('imports');
  });
});
