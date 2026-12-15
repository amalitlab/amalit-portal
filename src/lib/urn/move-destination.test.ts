import { describe, expect, it } from 'vitest';
import { isFullNodeUrn, locOfSameMemoryTarget, moveTargetProblem, resolveMoveLocationInput } from './move-destination';

const MEM = 'hrn:mem:acme.com:flows';
const CHAIN = 'hrn:memory:micromentor.org::coding-app::coding-agent::system';

describe('move destination, Location mode (#1164)', () => {
  it('reads the loc of a target in the current memory', () => {
    expect(locOfSameMemoryTarget(MEM, 'hrn:node:acme.com:flows:a:b')).toBe('a:b');
  });

  it('returns null for a target in another memory, so the full URN stays authoritative', () => {
    expect(locOfSameMemoryTarget(MEM, 'hrn:node:acme.com:other:a')).toBeNull();
  });

  it('does not treat a memory whose slug merely starts with ours as the same memory', () => {
    expect(locOfSameMemoryTarget(MEM, 'hrn:node:acme.com:flows-two:a')).toBeNull();
  });

  it('composes a typed Location back into the current memory, round-tripping', () => {
    const target = resolveMoveLocationInput(MEM, ' a:b ');
    expect(target).toBe('hrn:node:acme.com:flows:a:b');
    expect(locOfSameMemoryTarget(MEM, target)).toBe('a:b');
  });

  it('keeps an ownership-chain memory in its v1 form rather than flattening it', () => {
    const target = resolveMoveLocationInput(CHAIN, 'review:x');
    expect(target).toContain('::');
    expect(locOfSameMemoryTarget(CHAIN, target)).toBe('review:x');
  });

  it('yields an empty target for an empty Location, so Move stays disabled', () => {
    expect(resolveMoveLocationInput(MEM, '   ')).toBe('');
  });
});

describe('Move dialog wiring (#1164)', () => {
  it('submits one target through a hidden input in Location mode and resets mode on open/node change/pick', async () => {
    const { readFileSync } = await import('node:fs');
    const page = readFileSync('src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte', 'utf8');
    expect(page).toContain('bind:target={$moveFormData.target}');
    expect(page).toContain("t('node-actions.move-location', 'Location')");
    // the mode comes from moveFullUrn alone: a blank/odd target must not swap the field (#1192 review)
    expect(page).toContain('{#if !moveFullUrn}');
    // open from menu and node change both fall back to Location mode
    expect(page.match(/moveFullUrn = false;/g)?.length).toBeGreaterThanOrEqual(2);
    // a memory pick re-derives the mode from the new target, never keeps a stale Location
    expect(page).toContain("moveFullUrn = locOfSameMemoryTarget(data.graph.urn ?? '', $moveFormData.target) === null;");
  });
});

// #3298 — a full node URN typed into Location is the destination as written.
// The value below is the one that was pasted in the report: it used to come out
// as hrn:node:<this memory>:hrn:node:micromentor.org:eng-shared:… .
const HUGO = 'hrn:mem:hadronmemory.com:hadron-dev-team-hugo';
const PASTED = 'hrn:node:micromentor.org:eng-shared:findings:some-finding';

describe('a full node URN typed into Location (#3298)', () => {
  it('takes the pasted URN from another memory as written, composing nothing in front', () => {
    expect(resolveMoveLocationInput(HUGO, PASTED)).toBe(PASTED);
    expect(locOfSameMemoryTarget(HUGO, PASTED)).toBeNull();
  });

  it('takes a full URN in the same memory as written, so it reads back as that loc (a rename)', () => {
    const own = 'hrn:node:hadronmemory.com:hadron-dev-team-hugo:a:b';
    expect(resolveMoveLocationInput(HUGO, own)).toBe(own);
    expect(locOfSameMemoryTarget(HUGO, resolveMoveLocationInput(HUGO, own))).toBe('a:b');
  });

  it('takes a legacy :: URN as written', () => {
    expect(resolveMoveLocationInput(HUGO, 'acme.com::archive::flows:x')).toBe('acme.com::archive::flows:x');
  });

  it('trims the pasted value and keeps a bare loc composing into the memory', () => {
    expect(resolveMoveLocationInput(HUGO, `  ${PASTED}\n`)).toBe(PASTED);
    expect(resolveMoveLocationInput(HUGO, 'a:b')).toBe('hrn:node:hadronmemory.com:hadron-dev-team-hugo:a:b');
  });

  it('does not compose a prefix in front of a URN that is not a node URN either', () => {
    expect(resolveMoveLocationInput(HUGO, 'hrn:mem:micromentor.org:eng-shared')).toBe('hrn:mem:micromentor.org:eng-shared');
  });
});

describe('the one full-URN detector (#3298)', () => {
  it.each([
    ['hrn:node:a.com:m:x', true],
    ['urn:node:a.com:m:x', true],
    ['a.com::m::x', true],
    ['flows:classify', false],
    ['a', false],
    ['hrn:mem:a.com:m', false],
    ['hrn:agent:a.com:b', false],
    ['hrn:memory:a.com::app::agent::m', false],
  ])('%s is a full node URN: %s', (value, expected) => {
    expect(isFullNodeUrn(value)).toBe(expected);
  });
});

describe('a URN that is not a node URN (#3298)', () => {
  it.each(['hrn:mem:a.com:m', 'hrn:memory:a.com::app::agent::m', 'hrn:agent:a.com:b', 'urn:org:a.com'])(
    'refuses %s with a message that names the expected form',
    (value) => {
      expect(moveTargetProblem(value)).toMatch(/hrn:node:/);
      expect(moveTargetProblem(value)).toMatch(/node URN/i);
    },
  );

  it.each([PASTED, 'a.com::m::x', 'flows:classify', '', '  '])('accepts %j', (value) => {
    expect(moveTargetProblem(value)).toBeNull();
  });
});

// #3299 BLIND delta F1: a string that looks like a URN but does not parse as a
// node URN is neither a destination nor a loc. It is refused, never composed
// under this memory's prefix (the #3298 defect again, by another door).
describe('a URN-shaped string that is not a valid node URN (#3299)', () => {
  it.each(['a::', 'hrn:node:', 'hrn:node:junk', '::x', 'HRN:NODE:acme.com:flows:c'])(
    'refuses %j and composes nothing in front of it',
    (value) => {
      expect(moveTargetProblem(value)).toMatch(/node URN/i);
      expect(resolveMoveLocationInput(HUGO, value)).toBe(value);
    },
  );

  it.each(['rules:copy', 'a', 'review:render-urn', 'loc:rules:x', 'acme.com:flows:a'])('still treats %j as a bare loc', (value) => {
    expect(moveTargetProblem(value)).toBeNull();
  });
});
