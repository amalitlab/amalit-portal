/**
 * portal#3194 — what the boot-prompt reads and writes may select, written out here on purpose.
 * Comparing a request with the production constant it was built from cannot see a field added to
 * that constant: both sides change together.
 */
import { Kind, parse, type DocumentNode, type FragmentDefinitionNode, type OperationDefinitionNode, type SelectionSetNode } from 'graphql';

export function operationName(document: string): string {
  const operation = parse(document).definitions.find((d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION);
  return operation?.name?.value ?? '';
}

/** Every field a document selects, as dotted paths, with fragments expanded. An alias does not hide its field. */
export function selectedFields(document: string): string[] {
  const { definitions }: DocumentNode = parse(document);
  const fragments = new Map(definitions.filter((d): d is FragmentDefinitionNode => d.kind === Kind.FRAGMENT_DEFINITION).map((f) => [f.name.value, f.selectionSet]));
  const paths: string[] = [];
  const walk = (set: SelectionSetNode, prefix: string) => {
    for (const selection of set.selections) {
      if (selection.kind === Kind.FIELD) {
        const path = prefix + selection.name.value;
        if (selection.selectionSet) walk(selection.selectionSet, `${path}.`);
        else paths.push(path);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) walk(selection.selectionSet, prefix);
      else walk(fragments.get(selection.name.value)!, prefix);
    }
  };
  for (const d of definitions) if (d.kind === Kind.OPERATION_DEFINITION) walk(d.selectionSet, '');
  return paths;
}

/**
 * A field NAME that reads as the served prompt or as signing. It cannot know a field it does not
 * match, so the boot documents are also pinned field by field below.
 */
export const SERVING_OR_SIGNING = /boot|served|serving|signing|signature|signed/i;

const approval = ['node.approvalStatus.state', 'node.approvalStatus.approval.revision'];
const lint = (at: string, fields: string[]) => [...fields.map((f) => `${at}.items.${f}`), `${at}.total`, `${at}.nextCursor`];

export const BOOT_SELECTIONS: Record<string, string[]> = {
  AgentBootPointer: ['agent.id', 'agent.bootPromptRef', 'agent.bootPromptTargetDeleted'],
  AgentBootStart: ['agent.id', 'agent.systemMemoryId', 'agent.bootPromptRef', 'agent.bootPromptTargetDeleted'],
  BootSource: ['node.id', 'node.urn', 'node.revision', 'node.content'],
  BootSourceApproval: ['node.id', 'node.revision', ...approval],
  BootCompiled: [
    'node.id', 'node.urn', 'node.memoryId', 'node.revision', 'node.content', ...approval,
    ...lint('node.lintWarnings', ['kind', 'position', 'text', 'targetUrn', 'pinnedRevision', 'newerRevision', 'workerField']),
  ],
  CompileAgentBootPrompt: [
    ...['revNo', 'contentHash', 'pointerSet', 'node.id', 'node.urn', 'node.revision'].map((f) => `compileAgentBootPrompt.${f}`),
    ...lint('compileAgentBootPrompt.node.lintWarnings', ['kind', 'position', 'text', 'targetUrn', 'pinnedRevision', 'newerRevision', 'workerField']),
  ],
  ApproveNode: ['approveNode.nodeId', 'approveNode.approval.revision', 'approveNode.approval.approvedAt'],
};
