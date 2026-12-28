import { describe, expect, it } from 'vitest';
import { approvalRefusalStatus, approveRefusalText } from './node-approval';
import { compileRefusalStatus, compileRefusalText } from './boot-compile';

describe('compileRefusalText', () => {
  it.each([
    ['BOOT_PROMPT_COMPILE_NOT_PERMITTED', 'whoever manages this Agent'],
    ['BOOT_PROMPT_NO_SOURCE', 'There is no source to build from.'],
    ['BOOT_PROMPT_SOURCE_INVALID', 'isn’t a boot-prompt source'],
    ['BOOT_PROMPT_NODE_TYPE', 'isn’t a boot-prompt source'],
  ])('%s has fixed copy and says nothing changed', (code, copy) => {
    const text = compileRefusalText(code, undefined, 4);
    expect(text).toContain(copy);
    expect(text).toContain('Nothing changed; revision 4 is the latest approved revision.');
  });
  it('an include refusal names its kind and position and nothing about the target', () => {
    const text = compileRefusalText('BOOT_PROMPT_INCLUDE_REVISION_UNAVAILABLE', 17, 4);
    expect(text).toContain('revision unavailable');
    expect(text).toContain('character 17');
  });
  // portal#3708 (amalit-server#9052): an included literal node (record, chat message, or a node a run wrote) holds template syntax.
  describe('BOOT_PROMPT_INCLUDE_LITERAL_TEMPLATE', () => {
    const code = 'BOOT_PROMPT_INCLUDE_LITERAL_TEMPLATE';
    const FIXES = 'Take the braces out of the included text, or leave the include out.';
    it('with a position: says what is wrong, where, and gives both fixes, then that nothing was built or changed', () => {
      const text = compileRefusalText(code, 17, 4);
      expect(text).toBe(`The included node at character 17 is a literal node whose text holds template syntax, so it can’t be included as is and the prompt wasn’t built. ${FIXES} Nothing changed; revision 4 is the latest approved revision.`);
    });
    it('without a position: the same two fixes, and no character', () => {
      const text = compileRefusalText(code, undefined, 4);
      expect(text).toBe(`An included node is a literal node whose text holds template syntax, so it can’t be included as is and the prompt wasn’t built. ${FIXES} Nothing changed; revision 4 is the latest approved revision.`);
      expect(text).not.toMatch(/character/);
    });
    it('every variant offers both fixes, each exactly once, ahead of the nothing-changed line', () => {
      for (const position of [17, 0, undefined, null, '17', 1.5]) {
        for (const level of ['Agent', 'App', 'worker'] as const) {
          const text = compileRefusalText(code, position, null, level);
          expect(text.match(/Take the braces out of the included text/g)).toHaveLength(1);
          expect(text.match(/leave the include out/g)).toHaveLength(1);
          expect(text.indexOf('leave the include out')).toBeLessThan(text.indexOf('Nothing changed'));
        }
      }
    });
    it('the fixes are plain text: no braces or other markup of their own to be taken for a template', () => {
      expect(compileRefusalText(code, 3, 1)).not.toMatch(/[{}<>`]/);
    });
    it('is never the "couldn’t confirm" text, which is for an outcome nobody knows', () => {
      for (const position of [17, undefined, null, '17']) {
        const text = compileRefusalText(code, position, null);
        expect(text).not.toMatch(/Couldn’t confirm|Reload the page/);
        expect(text).not.toMatch(/literal template/); // not the generic include sentence with the code's tail as its "kind"
        expect(text).toContain('no revision is approved yet');
      }
    });
    it('is a 422 like the other include refusals, and names no target', () => {
      expect(compileRefusalStatus(code)).toBe(422);
      expect(compileRefusalText(code, 3, 1, 'worker')).not.toMatch(/hrn:/);
    });
  });
  it('BOOT_PROMPT_TARGET_RETIRED blames the Agent, not an include', () => {
    const text = compileRefusalText('BOOT_PROMPT_TARGET_RETIRED', undefined, 4);
    expect(text).toContain('This Agent has been retired');
    expect(text).not.toMatch(/include/i);
  });
  it('is honest when the served revision is none or unknown', () => {
    expect(compileRefusalText('BOOT_PROMPT_NO_SOURCE', undefined, null)).toContain('no revision is approved yet');
    expect(compileRefusalText('BOOT_PROMPT_NO_SOURCE', undefined, undefined)).toMatch(/Nothing changed\.$/);
    expect(compileRefusalText('BOOT_PROMPT_NO_SOURCE', undefined, undefined)).not.toContain('revision');
  });
  it('maps statuses', () => {
    expect(compileRefusalStatus('BOOT_PROMPT_COMPILE_NOT_PERMITTED')).toBe(403);
    expect(compileRefusalStatus('BOOT_PROMPT_INCLUDE_X')).toBe(422);
    expect(compileRefusalStatus('CONFLICT')).toBe(409);
    expect(compileRefusalStatus('WHAT')).toBe(500);
  });
});

describe('boot prompt approval refusals (shared with the node page)', () => {
  it('BOOT_PROMPT_APPROVAL_FORBIDDEN and BOOT_PROMPT_WORKER_SESSION_REFUSED are 403 with their own copy, not the generic 500', () => {
    for (const code of ['BOOT_PROMPT_APPROVAL_FORBIDDEN', 'BOOT_PROMPT_WORKER_SESSION_REFUSED']) {
      expect(approvalRefusalStatus(code)).toBe(403);
      expect(approveRefusalText(code)).not.toContain('Try again');
    }
  });
});
