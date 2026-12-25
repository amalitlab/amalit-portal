/**
 * portal#3551 — the one sentence an impersonated session's refused act shows, and the one place the server code is spelled.
 *
 * hrn:node:hadronmemory.com:specs:cor:acl:100:02: every mutation is refused for an impersonated
 * credential. That refusal is the rule working, not a fault, so the person is told it is a refusal, in words that name
 * neither a key, a role nor the admin, and offer no retry. The words are a client choice (the spec calls the code and message shape
 * tunable), so the code is pinned in ONE module and a rename is one edit.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { IMPERSONATION_READ_ONLY_CODE, impersonationReadOnlySentence, isImpersonationReadOnly } from './impersonation-read-only';

const refusal = (code: string | null) => ({ response: { errors: [{ message: 'server prose', extensions: code ? { code } : {} }] }, request: {} });

describe('the impersonation read-only sentence', () => {
  it('is the sentence the issue states, word for word', () => {
    expect(impersonationReadOnlySentence()).toBe('You are viewing as another user, and this session is read-only. Nothing was changed.');
  });

  it('names no key, role or admin and offers no retry', () => {
    expect(impersonationReadOnlySentence()).not.toMatch(/\b(key|role|admin|owner|retry|try again)\b/i);
  });

  it('recognises exactly the server code', () => {
    expect(IMPERSONATION_READ_ONLY_CODE).toBe('IMPERSONATION_READ_ONLY');
    expect(isImpersonationReadOnly(refusal('IMPERSONATION_READ_ONLY'))).toBe(true);
    for (const other of ['FORBIDDEN', 'INTERNAL_SERVER_ERROR', 'PASSKEY_CONFIRMATION_UNAVAILABLE', null]) {
      expect(isImpersonationReadOnly(refusal(other))).toBe(false);
    }
    expect(isImpersonationReadOnly(new Error('IMPERSONATION_READ_ONLY'))).toBe(false);
  });
});

describe('the server code is spelled once', () => {
  function sources(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) sources(path, out);
      else if (/\.(ts|js|mjs|svelte)$/.test(name) && !/\.(test|spec)\.(ts|js|mjs)$/.test(name)) out.push(path);
    }
    return out;
  }

  it('appears as a string literal in no production source but impersonation-read-only.ts', () => {
    // Anchored at the repo's src, not the working directory the runner happens to have.
    const root = fileURLToPath(new URL('../', import.meta.url));
    const spelled = sources(root)
      .filter((file) => /['"`]IMPERSONATION_READ_ONLY['"`]/.test(readFileSync(file, 'utf8')))
      .map((file) => `src/${relative(root, file).replaceAll('\\', '/')}`);
    expect(spelled).toEqual(['src/lib/impersonation-read-only.ts']);
  });
});
