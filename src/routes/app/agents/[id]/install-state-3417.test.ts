/**
 * portal#3417: what the Apps tab says about an install is the server's answer and nothing finer.
 * `classifyInstall` turns one App's `agentInstallation` (or its absence) into the four states the tab can show.
 */
import { describe, expect, it } from 'vitest';
import { classifyInstall, KNOWN_UNUSABLE_REASONS } from './install-state';

const REASONS = [
  'APP_UNINSTALLED', 'LICENSE_UNAVAILABLE', 'OWNER_NOT_ELIGIBLE', 'LICENSE_MISSING',
  'LICENSE_REVOKED', 'LICENSE_EXPIRED', 'LICENSE_NOT_YET_ACTIVE',
];

describe('classifyInstall (portal#3417)', () => {
  it('knows exactly the seven reasons the server enum has', () => {
    expect([...KNOWN_UNUSABLE_REASONS].sort()).toEqual([...REASONS].sort());
  });

  it('reads usable: true as usable', () => {
    expect(classifyInstall({ usable: true, reason: null })).toEqual({ kind: 'usable' });
  });

  it.each(REASONS)('reads %s as unusable, with that reason', (reason) => {
    expect(classifyInstall({ usable: false, reason })).toEqual({ kind: 'unusable', reason });
  });

  it('reads a reason this build does not know as unusable, and drops the raw code', () => {
    const state = classifyInstall({ usable: false, reason: 'LICENSE_ON_FIRE' });
    expect(state).toEqual({ kind: 'unusable', reason: null });
    expect(JSON.stringify(state)).not.toContain('ON_FIRE');
  });

  it('reads usable: false with no reason as unusable without a reason', () => {
    expect(classifyInstall({ usable: false, reason: null })).toEqual({ kind: 'unusable', reason: null });
  });

  it('reads a null answer as hidden: neither usable nor unusable', () => {
    expect(classifyInstall(null)).toEqual({ kind: 'hidden' });
  });

  it('reads an answer that contradicts itself (usable with a reason) as unchecked, never as usable', () => {
    expect(classifyInstall({ usable: true, reason: 'LICENSE_REVOKED' })).toEqual({ kind: 'unchecked' });
  });

  it('reads a shape it cannot read as unchecked, never as usable', () => {
    expect(classifyInstall({} as never)).toEqual({ kind: 'unchecked' });
    expect(classifyInstall({ usable: 'yes' } as never)).toEqual({ kind: 'unchecked' });
  });
});
