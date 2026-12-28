/**
 * portal#3727: the one server-side read of a memory's authored-images switch. It never throws and never guesses: whatever is not a
 * well-formed answer (a refusal, a failed request, a server without the field, a memory the caller cannot see) is `null`, which every
 * renderer reads as "show the text written".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAuthoredImageSetting } from './authored-images';
import { MEMORY_AUTHORED_IMAGES_QUERY } from './queries';

const client = (request: (...a: unknown[]) => unknown) => ({ request }) as never;

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('loadAuthoredImageSetting', () => {
  it('asks for exactly the switch, by the memory ref', async () => {
    const request = vi.fn().mockResolvedValue({ memory: { id: 'm', authoredRemoteImages: { enabled: true, isSet: false } } });
    await loadAuthoredImageSetting(client(request), 'hrn:mem:acme.com:docs');
    expect(request).toHaveBeenCalledWith(MEMORY_AUTHORED_IMAGES_QUERY, { ref: 'hrn:mem:acme.com:docs' });
  });

  it('the document selects the switch and nothing else of the memory', () => {
    const body = MEMORY_AUTHORED_IMAGES_QUERY.replace(/#.*$/gm, '').replace(/\s+/g, ' ');
    expect(body).toMatch(/memory\(ref: \$ref\) \{ id authoredRemoteImages \{ enabled isSet \} \}/);
    expect(body).not.toMatch(/content|nodes|members|owner/);
  });

  it('returns the answer when it is well formed', async () => {
    const request = vi.fn().mockResolvedValue({ memory: { authoredRemoteImages: { enabled: true, isSet: true } } });
    await expect(loadAuthoredImageSetting(client(request), 'm')).resolves.toEqual({ enabled: true, isSet: true });
    const off = vi.fn().mockResolvedValue({ memory: { authoredRemoteImages: { enabled: false, isSet: false } } });
    await expect(loadAuthoredImageSetting(client(off), 'm')).resolves.toEqual({ enabled: false, isSet: false });
  });

  it.each([
    ['a memory the caller cannot see', { memory: null }],
    ['a switch the server will not show', { memory: { authoredRemoteImages: null } }],
    ['no field at all', { memory: {} }],
    ['an answer of the wrong shape', { memory: { authoredRemoteImages: { enabled: 'true', isSet: true } } }],
    ['an answer that is only half there', { memory: { authoredRemoteImages: { enabled: true } } }],
    ['no data at all', null],
  ])('is null for %s, and says nothing alarming', async (_n, answer) => {
    const request = vi.fn().mockResolvedValue(answer);
    await expect(loadAuthoredImageSetting(client(request), 'm')).resolves.toBeNull();
  });

  it('is null when the request fails, and logs it: a failure is not silent, and it is not a thrown page error', async () => {
    const request = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(loadAuthoredImageSetting(client(request), 'm')).resolves.toBeNull();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(console.warn).mock.calls[0][0])).toContain('authored images');
  });

  it('is null for a server that does not know the field (a validation refusal), never an error', async () => {
    const request = vi.fn().mockRejectedValue(Object.assign(new Error('Cannot query field "authoredRemoteImages" on type "Memory".'), { response: { errors: [{ extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] } }));
    await expect(loadAuthoredImageSetting(client(request), 'm')).resolves.toBeNull();
  });

  it('with no memory to ask about it does not ask, and is null', async () => {
    const request = vi.fn();
    for (const none of [null, undefined, '']) await expect(loadAuthoredImageSetting(client(request), none as never)).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});
