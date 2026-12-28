import { INSTRUCTION_NODE_TYPE, ROLE_BOOT_PROMPT_SOURCE } from '$lib/definition-nodes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_BOOT_POINTER_QUERY, AGENT_BOOT_START_QUERY, APPROVE_NODE_MUTATION, BOOT_COMPILED_QUERY, CREATE_NODE_MUTATION, COMPILE_AGENT_BOOT_PROMPT_MUTATION } from '$lib/server/queries';
import { BOOT_SELECTIONS, SERVING_OR_SIGNING, operationName, selectedFields } from './boot-read-pins';
const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
beforeEach(() => { request.mockReset(); request.mockResolvedValue({}); });
describe('portal#1485 the tab no longer saves the source', () => {
  it('saveBootSource is not a handled action, so a forged POST writes nothing', async () => {
    const { actions } = await import('./+page.server');
    expect(Object.keys(actions)).not.toContain('saveBootSource');
    expect(Object.keys(actions)).toEqual(expect.arrayContaining(['compileBootPrompt', 'approveBootPrompt', 'startBootSource']));
  });
});

describe('portal#1377 S2 compile and approve actions', () => {
  const refusal = (code: string, extensions: Record<string, unknown> = {}) => Object.assign(new Error('private {{secret}}'), { response: { errors: [{ message: 'server prose', extensions: { code, ...extensions } }] } });
  async function run(name: 'compileBootPrompt' | 'approveBootPrompt', fields: Record<string, string>) {
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return actions[name]!({ request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never) as Promise<{ status?: number; form?: { message: { text: string } }; data?: { form: { message: { text: string } } } }>;
  }
  it('compile sends only the agent ref (server default setPointer) and claims nothing about approval', async () => {
    request.mockResolvedValueOnce({ compileAgentBootPrompt: { revNo: 6 } });
    const r = await run('compileBootPrompt', { _kind: 'bootCompile' });
    expect(request).toHaveBeenCalledWith(COMPILE_AGENT_BOOT_PROMPT_MUTATION, { agentRef: 'agent-1' });
    expect(r.form!.message.text).toBe('Built revision 6.');
  });
  it('a refused compile maps by code, names the position, never echoes server prose, and says nothing changed', async () => {
    request.mockRejectedValueOnce(refusal('BOOT_PROMPT_INCLUDE_MALFORMED', { position: 12 }));
    request.mockResolvedValueOnce({ agent: { bootPromptRef: 'ref' } }).mockResolvedValueOnce({ node: { id: 'c', urn: 'u', revision: 3, content: '', approvalStatus: { state: 'APPROVED', approval: { revision: 3 } }, lintWarnings: null } });
    const r = await run('compileBootPrompt', { _kind: 'bootCompile' });
    expect(r.status).toBe(422);
    const text = r.data!.form.message.text;
    expect(text).toContain('character 12');
    expect(text).toContain('Nothing changed; revision 3 is the latest approved revision.');
    expect(text).not.toContain('server prose');
    expect(text).not.toContain('secret');
  });
  // portal#3708 (amalit-server#9052): through the real action, a literal-template refusal is a 422 with its own text, not "couldn't confirm".
  it('a literal-template refusal is a 422 that names the position and never says the outcome is unknown', async () => {
    request.mockRejectedValueOnce(refusal('BOOT_PROMPT_INCLUDE_LITERAL_TEMPLATE', { position: 31 }));
    request.mockResolvedValueOnce({ agent: { bootPromptRef: 'ref' } }).mockResolvedValueOnce({ node: { id: 'c', urn: 'u', revision: 3, content: '', approvalStatus: { state: 'APPROVED', approval: { revision: 3 } }, lintWarnings: [] } });
    const r = await run('compileBootPrompt', { _kind: 'bootCompile' });
    expect(r.status).toBe(422);
    const text = r.data!.form.message.text;
    expect(text).toContain('The included node at character 31 is a literal node whose text holds template syntax');
    expect(text).not.toMatch(/Couldn’t confirm|Reload the page/);
    expect(text).not.toContain('server prose');
  });
  it('approve sends the compiled node id and the revision the manager read', async () => {
    request.mockResolvedValueOnce({ approveNode: { nodeId: 'c1' } });
    const r = await run('approveBootPrompt', { _kind: 'bootApprove', nodeId: 'c1', revision: '5' });
    expect(request).toHaveBeenCalledWith(APPROVE_NODE_MUTATION, { nodeRef: 'c1', revision: 5 });
    expect(r.form!.message.text).toBe('Revision 5 approved.');
  });
  it.each([
    ['REVISION_MISMATCH', 409, 'nothing was approved. Review the current revision, then approve it.'],
    ['BOOT_PROMPT_APPROVAL_FORBIDDEN', 403, 'Only whoever manages this Agent'],
  ])('approve %s is %i with fixed copy', async (code, status, copy) => {
    request.mockRejectedValueOnce(refusal(code));
    const r = await run('approveBootPrompt', { _kind: 'bootApprove', nodeId: 'c1', revision: '5' });
    expect(r.status).toBe(status);
    expect(r.data!.form.message.text).toContain(copy);
    expect(r.data!.form.message.text).not.toContain('server prose');
  });
});

describe('portal#1378 startBootSource', () => {
  async function startSource() {
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    fd.set('_kind', 'bootStart');
    return actions.startBootSource!({ request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never) as Promise<{ status?: number; form?: { message: { type: string; text: string } }; data?: { form: { message: { type: string; text: string } } } }>;
  }
  const refusal = (code: string) => Object.assign(new Error('private upstream detail {{secret}}'), { response: { errors: [{ message: 'server prose', extensions: { code } }] } });
  const text = (r: Awaited<ReturnType<typeof startSource>>) => (r.form ?? r.data!.form).message.text;
  const compiledNode = { node: { id: 'c1', urn: 'cu', revision: 4, content: 'COMPILED {{worker.name}}', approvalStatus: { state: 'APPROVED', approval: { revision: 4 } }, lintWarnings: null } };

  it('case 1 seeds the source from the compiled text read server-side, at the fixed loc and role', async () => {
    request.mockResolvedValueOnce({ agent: { systemMemoryId: 'sys-1', bootPromptRef: 'hrn:node:ada:sys:boot:compiled' } }).mockResolvedValueOnce(compiledNode).mockResolvedValueOnce({ createNode: { id: 'n1' } });
    const r = await startSource();
    expect(request).toHaveBeenNthCalledWith(1, AGENT_BOOT_START_QUERY, { ref: 'agent-1' });
    expect(request).toHaveBeenNthCalledWith(3, CREATE_NODE_MUTATION, { input: { memoryRef: 'sys-1', loc: 'boot:source', name: 'Boot prompt source', nodeType: INSTRUCTION_NODE_TYPE, role: ROLE_BOOT_PROMPT_SOURCE, content: 'COMPILED {{worker.name}}' } });
    expect(text(r)).toContain('compiled and approved');
  });
  it('case 2 starts EMPTY and never reads or copies the legacy systemPrompt', async () => {
    request.mockResolvedValueOnce({ agent: { systemMemoryId: 'sys-1', bootPromptRef: null } }).mockResolvedValueOnce({ createNode: { id: 'n1' } });
    const r = await startSource();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenNthCalledWith(2, CREATE_NODE_MUTATION, { input: { memoryRef: 'sys-1', loc: 'boot:source', name: 'Boot prompt source', nodeType: INSTRUCTION_NODE_TYPE, role: ROLE_BOOT_PROMPT_SOURCE, content: '' } });
    expect(JSON.stringify(request.mock.calls)).not.toContain('systemPrompt');
    expect(text(r)).toBe('Source started. Compile and approve a revision next.');
  });
  it('an unreadable compiled prompt never starts an empty source over it', async () => {
    request.mockResolvedValueOnce({ agent: { systemMemoryId: 'sys-1', bootPromptRef: 'r' } }).mockRejectedValueOnce(new Error('boom'));
    const r = await startSource();
    expect(request).not.toHaveBeenCalledWith(CREATE_NODE_MUTATION, expect.anything());
    expect(r.status).toBe(502);
    expect(text(r)).toContain('Nothing changed');
  });
  it('a failure after the write was attempted never promises that nothing changed', async () => {
    request.mockResolvedValueOnce({ agent: { systemMemoryId: 'sys-1', bootPromptRef: null } }).mockRejectedValueOnce(new Error('lost response'));
    const r = await startSource();
    expect(r.status).toBe(500);
    expect(text(r)).toContain('Reload the page to check');
    expect(text(r)).not.toContain('Nothing changed');
  });
  it('an Agent without a system memory writes nothing', async () => {
    request.mockResolvedValueOnce({ agent: { systemMemoryId: null, bootPromptRef: null } });
    const r = await startSource();
    expect(request).not.toHaveBeenCalledWith(CREATE_NODE_MUTATION, expect.anything());
    expect(r.status).toBe(500);
  });
  it.each([
    ['FORBIDDEN', 403, 'Only whoever manages this Agent'],
    ['BOOT_PROMPT_WORKER_SESSION_REFUSED', 403, 'not through a worker session'],
    ['NodeLocConflictError', 409, 'already has a source'],
    ['SOMETHING_ELSE', 500, 'Could not confirm the source was started'],
  ])('%s maps to fixed copy and never echoes server prose or the seed', async (code, status, copy) => {
    request.mockResolvedValueOnce({ agent: { systemMemoryId: 'sys-1', bootPromptRef: null } }).mockRejectedValueOnce(refusal(code));
    const r = await startSource();
    expect(r.status).toBe(status);
    expect(text(r)).toContain(copy);
    expect(text(r)).not.toContain('private upstream detail');
    expect(text(r)).not.toContain('server prose');
  });
});

describe('portal#1666 Agent compile unknown-outcome regression', () => {
  it.each([null, 'INTERNAL_SERVER_ERROR', 'UNKNOWN'])('does not assert no commit for %s after the compile request was sent', async code => {
    const { actions } = await import('./+page.server');
    const fd = new FormData(); fd.set('_kind', 'bootCompile');
    request.mockRejectedValueOnce(code ? { response: { errors: [{ extensions: { code }, message: 'private upstream detail' }] } } : new Error('transport private detail'));
    const r = await actions.compileBootPrompt!({ request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'viewer' } } as never) as { data: { form: { message: { text: string } } } };
    expect(r.data.form.message.text).toContain('Couldn’t confirm whether the prompt was built');
    expect(r.data.form.message.text).not.toMatch(/Nothing changed|private/);
  });
});

describe('portal#3158 pin 8: the actions read neither the served prompt nor the signing switch', () => {
  const compiled = { node: { id: 'c1', urn: 'cu', memoryId: 'sys', revision: 4, content: 'x', approvalStatus: { state: 'APPROVED', approval: { revision: 4 } }, lintWarnings: null } };
  const refused = { response: { errors: [{ extensions: { code: 'BOOT_PROMPT_NO_SOURCE' } }] } };
  // Every request each path makes, in order: a new read of any kind fails here.
  it.each([
    ['a compile', 'compileBootPrompt', { _kind: 'bootCompile' }, [{ compileAgentBootPrompt: { revNo: 6 } }], [COMPILE_AGENT_BOOT_PROMPT_MUTATION]],
    ['a refused compile', 'compileBootPrompt', { _kind: 'bootCompile' }, [refused, { agent: { bootPromptRef: 'ref' } }, compiled], [COMPILE_AGENT_BOOT_PROMPT_MUTATION, AGENT_BOOT_POINTER_QUERY, BOOT_COMPILED_QUERY]],
    ['an approve', 'approveBootPrompt', { _kind: 'bootApprove', nodeId: 'c1', revision: '5' }, [{ approveNode: { nodeId: 'c1' } }], [APPROVE_NODE_MUTATION]],
    ['an empty start', 'startBootSource', { _kind: 'bootStart' }, [{ agent: { systemMemoryId: 'sys-1', bootPromptRef: null } }, { createNode: { id: 'n1' } }], [AGENT_BOOT_START_QUERY, CREATE_NODE_MUTATION]],
    ['a seeded start', 'startBootSource', { _kind: 'bootStart' }, [{ agent: { systemMemoryId: 'sys-1', bootPromptRef: 'ref' } }, compiled, { createNode: { id: 'n1' } }], [AGENT_BOOT_START_QUERY, BOOT_COMPILED_QUERY, CREATE_NODE_MUTATION]],
  ] as const)('%s', async (_name, action, fields, answers, documents) => {
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    for (const answer of answers) {
      if ('response' in answer) request.mockRejectedValueOnce(answer);
      else request.mockResolvedValueOnce(answer);
    }
    await actions[action]!({ request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never);
    expect(request.mock.calls.map(([q]) => q)).toEqual(documents);
    // portal#3194: what each of those documents selects, so a field added to one fails here.
    for (const [q] of request.mock.calls as [string][]) {
      const name = operationName(q);
      // The write echoes the shared node fragment, which is not listed here: only that no field in it
      // is named like serving or signing. `createNode.role` shows the fragment was expanded.
      if (name === 'CreateNode') {
        expect(selectedFields(q)).toContain('createNode.role');
        expect(selectedFields(q).filter((f) => SERVING_OR_SIGNING.test(f))).toEqual([]);
      } else expect(selectedFields(q), name).toEqual(BOOT_SELECTIONS[name]);
    }
  });
});
