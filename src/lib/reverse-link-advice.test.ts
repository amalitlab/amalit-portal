/**
 * portal#3310: what a link write's response says about an opposite-direction link with the same name
 * (amalit-server `reverseEdgeWarning.ts`: `edge.create.reverse-exists` and `edge.create.reverse-more`, in
 * `extensions.warnings` beside the task and include advice).
 */
import { describe, expect, it } from 'vitest';
import { REVERSE_EXISTS, REVERSE_MORE, readReverseLinkAdvice } from './reverse-link-advice';

const EDGE = 'ama:edge:acme.com:kb:notes:a';
const exists = (path: string, over: Record<string, unknown> = {}) => ({
  path, code: REVERSE_EXISTS, text: 'A link with the same name already points in the opposite direction.', remedy: 'Keep one direction.', edgeUrn: EDGE, ...over,
});
const more = (path: string) => ({ path, code: REVERSE_MORE, text: 'More links in this call have a link with the same name in the opposite direction. Only the first ones are named.', remedy: 'Check the other new links.' });
const res = (data: Record<string, unknown>, warnings: unknown[], errors?: unknown[]) => ({ data, extensions: { warnings }, ...(errors ? { errors } : {}) });

describe('readReverseLinkAdvice', () => {
  it('reads a create that warned: the text, the remedy and the existing link\'s URN', () => {
    expect(readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, [exists('createEdge')]))).toEqual([
      { code: REVERSE_EXISTS, text: 'A link with the same name already points in the opposite direction.', remedy: 'Keep one direction.', edgeUrn: EDGE },
    ]);
  });
  it('says nothing when the server did not warn (differing names, unnamed, unreadable link)', () => {
    expect(readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, []))).toEqual([]);
    expect(readReverseLinkAdvice({ data: { createEdge: { id: 'e1' } } })).toEqual([]);
    expect(readReverseLinkAdvice({ data: { createEdge: { id: 'e1' } }, extensions: {} })).toEqual([]);
  });
  it('says nothing for a write that failed: its path is in errors, or its data is null', () => {
    expect(readReverseLinkAdvice(res({ createEdge: null }, [exists('createEdge')], [{ message: 'no', path: ['createEdge'] }]))).toEqual([]);
    expect(readReverseLinkAdvice(res({ createEdge: null }, [exists('createEdge')]))).toEqual([]);
    expect(readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, [exists('createEdge')], [{ message: 'no', path: ['createEdge'] }]))).toEqual([]);
  });
  it('an error on another key does not hide a write that went through', () => {
    const r = res({ a: { id: '1' }, b: null }, [exists('a'), exists('b', { edgeUrn: 'ama:edge:acme.com:kb:notes:b' })], [{ message: 'no', path: ['b'] }]);
    expect(readReverseLinkAdvice(r).map((w) => w.edgeUrn)).toEqual([EDGE]);
  });
  it('a warning with no URN shows no URN, never an empty one', () => {
    for (const edgeUrn of [undefined, null, '', 'not a urn', 'ama:node:acme.com:kb:notes:a', 'ama:edge:acme.com::kb::notes', 42]) {
      const [w] = readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, [exists('createEdge', { edgeUrn })]));
      expect(w.edgeUrn).toBeNull();
    }
  });
  it('a warning with no text is skipped; an absent remedy is null', () => {
    expect(readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, [exists('createEdge', { text: '' })]))).toEqual([]);
    expect(readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, [exists('createEdge', { remedy: undefined })]))[0].remedy).toBeNull();
  });
  it('reverse-more is its fixed text, once, with no link and no count, after the named ones', () => {
    const w = [exists('mergeNodes'), more('mergeNodes'), more('mergeNodes')];
    const out = readReverseLinkAdvice(res({ mergeNodes: { id: 'n' } }, w));
    expect(out.map((x) => x.code)).toEqual([REVERSE_EXISTS, REVERSE_MORE]);
    expect(out[1]).toEqual({ code: REVERSE_MORE, text: expect.any(String), remedy: 'Check the other new links.', edgeUrn: null });
  });
  it('shows at most four named links before the more line, five items in all', () => {
    const many = Array.from({ length: 9 }, (_, i) => exists('mergeMemories', { edgeUrn: `ama:edge:acme.com:kb:notes:l${i}` }));
    const out = readReverseLinkAdvice(res({ mergeMemories: { id: 'm' } }, [...many, more('mergeMemories')]));
    expect(out).toHaveLength(5);
    expect(out[4].code).toBe(REVERSE_MORE);
    expect(out.slice(0, 4).every((x) => x.code === REVERSE_EXISTS)).toBe(true);
  });
  it('the same existing link named twice is shown once', () => {
    expect(readReverseLinkAdvice(res({ a: { id: '1' }, b: { id: '2' } }, [exists('a'), exists('b')]))).toHaveLength(1);
  });
  it('two entries with no usable URN collapse to one line, the first, with no chip (#3811)', () => {
    const data = { a: { id: '1' }, b: { id: '2' }, c: { id: '3' } };
    const out = readReverseLinkAdvice(res(data, [
      exists('a', { edgeUrn: undefined, text: 'First.' }),
      exists('b', { edgeUrn: 'not-an-urn', text: 'Second.' }),
      exists('c', { edgeUrn: 'ama:node:acme.com:kb:notes:a', text: 'Third.' }), // a node URN, not an edge: also no URN
    ]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ text: 'First.', edgeUrn: null });
  });
  it('a URN-less entry and a named one are both shown: only the URN-less ones share a key (#3811)', () => {
    const out = readReverseLinkAdvice(res({ a: { id: '1' }, b: { id: '2' } }, [exists('a', { edgeUrn: null }), exists('b')]));
    expect(out.map((x) => x.edgeUrn)).toEqual([null, EDGE]);
  });
  it('leaves every other code to its own reader', () => {
    const other = [{ path: 'createEdge', code: 'include.pin.unkept', text: 'x' }, { path: 'createEdge', code: 'task.thing', text: 'y' }];
    expect(readReverseLinkAdvice(res({ createEdge: { id: 'e1' } }, other))).toEqual([]);
  });
  it('is not thrown by a malformed response', () => {
    for (const bad of [null, undefined, 'x', 3, [], { data: null }, { data: [], extensions: { warnings: 'no' } }, { data: { a: 1 }, extensions: { warnings: [null, 1, 'x'] } }]) {
      expect(readReverseLinkAdvice(bad)).toEqual([]);
    }
  });
});
