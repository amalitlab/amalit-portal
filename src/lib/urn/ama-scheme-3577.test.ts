/**
 * portal#3577: the portal reads `ama:`, `hrn:` and `urn:` alike. Every literal scheme check in `src/` is pinned here
 * through the function that makes it, once per scheme, and the answer must not depend on which of the three was typed.
 * The library (`@amalit/urn-lib-js` 0.1.0) writes `ama:`; the stored rows and a pasted link may still say `hrn:`.
 */
import { describe, expect, it } from 'vitest';
import { composeNodeUrn } from './compose-node-urn';
import { openUrnCandidates } from './open-urn-candidates';
import { isOwnershipChainUrn, moveHintGrammar } from './move-hint-grammar';
import { isFullNodeUrn, isNonNodeUrn, locOfSameMemoryTarget, moveTargetProblem } from './move-destination';
import { memoryOwnerOrgUrn } from './memory-owner-attribution';
import { buildResolverUrl } from './parse-urn';
import { canonicalUrnScheme, hasUrnScheme, hasUrnType, sameUrn, stripUrnScheme } from './scheme';
import { isQualifiedRef } from '../install-customisation';
import { taskLink } from '../node-provenance';
import { parseHandle } from '../agent-tasks/handle';
import { sourceKind } from '../agent-tasks/status';
import { isNodeUrn } from '../agent-tasks/references';
import { memoryUrnFromAssetUrn } from '../assets/asset-urn';
import { normalizeUserRef } from '../components/commands/command-field';
import { rowKind } from '../action-register/present';
import { renderChatMarkdown } from '../markdown/chat-markdown';

const SCHEMES = ['ama', 'hrn', 'urn'] as const;

describe.each(SCHEMES)('%s: URNs read the same whichever scheme they carry', (s) => {
  it('compose-node-urn takes a memory URN of either type word and emits the canonical node URN', () => {
    expect(composeNodeUrn(`${s}:mem:acme.com:docs`, 'a:b')).toBe('ama:node:acme.com:docs:a:b');
    expect(composeNodeUrn(`${s}:memory:acme.com:docs`, 'a:b')).toBe('ama:node:acme.com:docs:a:b');
  });

  it('compose-node-urn still refuses a URN of another type', () => {
    expect(() => composeNodeUrn(`${s}:agent:acme.com:docs`, 'a')).toThrow(/memoryUrn must start with/);
  });

  it('open-urn-candidates answers a scheme-prefixed node URN with the canonical form, and never guesses a kind', () => {
    expect(openUrnCandidates(`${s}:node:acme.com:docs:intro`)).toEqual(['ama:node:acme.com:docs:intro']);
    expect(openUrnCandidates(`${s}:nonsense:acme.com`)).toEqual([]);
  });

  it('move-hint-grammar and move-destination see a node URN, a non-node URN and a chain for each scheme', () => {
    expect(isOwnershipChainUrn(`${s}:node:acme.com::app::agent::system::review:x`)).toBe(true);
    expect(moveHintGrammar(`${s}:node:acme.com::app::agent::system::review:x`)).toBe(`${s}:node:acme.com::app::agent::system::<loc>`);
    expect(isNonNodeUrn(`${s}:mem:acme.com:docs`)).toBe(true);
    expect(isNonNodeUrn(`${s}:node:acme.com:docs:intro`)).toBe(false);
    expect(isFullNodeUrn(`${s}:node:acme.com:docs:intro`)).toBe(true);
    expect(moveTargetProblem(`${s}:mem:acme.com:docs`)).toMatch(/not a node URN/);
    expect(moveTargetProblem(`${s}:node:acme.com:docs:intro`)).toBeNull();
  });

  it('a destination in the node\'s own memory reads back as its loc, whichever scheme it was written in', () => {
    expect(locOfSameMemoryTarget('ama:mem:acme.com:flows', `${s}:node:acme.com:flows:a:b`)).toBe('a:b');
    expect(locOfSameMemoryTarget('ama:mem:acme.com:flows', `${s}:node:acme.com:other:a:b`)).toBeNull();
  });

  it('a memory URN names its owner organization', () => {
    expect(memoryOwnerOrgUrn(`${s}:mem:acme.com:docs`)).toBe('ama:org:acme.com');
  });

  it('the resolver URL keeps a #data fragment a browser fragment', () => {
    expect(buildResolverUrl('http://x', `${s}:node:acme.com:docs:intro#data`)).toBe(`http://x/app/u/${s}:node:acme.com:docs:intro#data`);
    expect(buildResolverUrl('http://x', `${s}:apprun:acme.com:team:r1#data`)).toBe(`http://x/app/u/${s}:apprun:acme.com:team:r1#data`);
  });

  it('a qualified customisation ref is refused', () => {
    expect(isQualifiedRef(`${s}:node:acme.com:docs:intro`)).toBe(true);
    expect(isQualifiedRef('review:intro')).toBe(false);
  });

  it('a task reference links when it is a node URN', () => {
    expect(taskLink(`${s}:node:acme.com:docs:intro`, 3)).toMatchObject({ href: `/app/u/${s}:node:acme.com:docs:intro`, revision: 3 });
    expect(taskLink(`${s}:mem:acme.com:docs`, 3)).toBeNull();
  });

  it('a task handle qualified by its App reads', () => {
    expect(parseHandle(`${s}:agenttask:acme.com:team:AT1.2`)).toEqual({ handle: 'AT1.2', appUrn: 'acme.com:team' });
  });

  it('a task source that is a URN is a URN', () => {
    expect(sourceKind(`${s}:node:acme.com:docs:intro`)).toBe('urn');
  });

  it('a NODE reference is a node URN in any scheme and not a URN of another type', () => {
    expect(isNodeUrn(`${s}:node:acme.com:docs:intro`)).toBe(true);
    expect(isNodeUrn(`${s}:mem:acme.com:docs`)).toBe(false);
  });

  it('an asset URN names its memory', () => {
    expect(memoryUrnFromAssetUrn(`${s}:asset:acme.com:docs:assets:a1`)).toBe('ama:mem:acme.com:docs');
  });

  it('a legacy user ref is qualified to the canonical scheme', () => {
    expect(normalizeUserRef(`${s}:user:ada`)).toBe('ama:user:ada');
  });

  it('a markdown link to a node URN becomes a portal link', () => {
    expect(renderChatMarkdown(`[n](${s}:node:acme.com:docs:intro)`)).toContain('/app/u/ama:node:acme.com:docs:intro');
  });
});

describe('code that compares two URNs compares their scheme too (the library keeps the scheme it is given)', () => {
  it('the same URN under two schemes is one URN', () => {
    expect(sameUrn('hrn:node:acme.com:docs:intro', 'ama:node:acme.com:docs:intro')).toBe(true);
    expect(sameUrn('urn:node:acme.com:docs:intro', 'ama:node:acme.com:docs:intro')).toBe(true);
    expect(sameUrn('ama:node:acme.com:docs:intro', 'ama:node:acme.com:docs:other')).toBe(false);
    expect(sameUrn(null, null)).toBe(false);
  });

  it('the action register reads a task sent here when the two rows spell their scheme differently', () => {
    expect(rowKind({ state: 'MAPPED', taskUrn: 'hrn:node:acme.com:sys:tasks:a' }, 'ama:node:acme.com:sys:tasks:a')).toBe('sends-here');
    expect(rowKind({ state: 'MAPPED', taskUrn: 'ama:node:acme.com:sys:tasks:a' }, 'ama:node:acme.com:sys:tasks:b')).toBe('resolves-elsewhere');
  });

  it('scheme helpers', () => {
    expect(hasUrnScheme('urn:x')).toBe(true);
    expect(hasUrnScheme('xurn:x')).toBe(false);
    expect(stripUrnScheme('hrn:node:a')).toBe('node:a');
    expect(hasUrnType('ama:node:a', 'node')).toBe(true);
    expect(hasUrnType('node:a', 'node')).toBe(false);
    expect(canonicalUrnScheme('hrn:mem:a')).toBe('ama:mem:a');
  });
});

describe('sameUrn on input that is not a URN (portal#3577)', () => {
  it('is plain string equality, and never throws', () => {
    expect(sameUrn('abc', 'abc')).toBe(true);
    expect(sameUrn('', '')).toBe(true);
    expect(sameUrn('abc', 'ama:agent:x')).toBe(false);
    expect(sameUrn('abc', '')).toBe(false);
    expect(sameUrn(undefined, 'abc')).toBe(false);
  });
});
