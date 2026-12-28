/** portal#3730: the Parts view's tree, and the words for a change. */
import { describe, expect, it } from 'vitest';
import { PART_CHANGE_LABELS, partChangeOf, partTree, type PartNode, type PartState } from './boot-bulk';

const p = (order: number, parent: number | null, kind = 'include'): PartState => ({ order, parent, kind, nodeId: `n${order}`, revNo: 1, change: 'unchanged', node: null });
const shape = (nodes: PartNode[]): unknown => nodes.map((n) => [n.part.order, shape(n.children)]);

describe('partChangeOf', () => {
  it('reads the two plain answers, and everything else as unknown, never unchanged', () => {
    expect(partChangeOf('CHANGED')).toBe('changed');
    expect(partChangeOf('UNCHANGED')).toBe('unchanged');
    for (const v of ['UNKNOWN', 'changed', '', 'NEW_STATE', null, undefined]) expect(partChangeOf(v as never)).toBe('unknown');
  });

  it('the three words differ, so unknown is never shown as unchanged', () => {
    const words = (['changed', 'unchanged', 'unknown'] as const).map((k) => PART_CHANGE_LABELS[k]());
    expect(new Set(words).size).toBe(3);
  });
});

describe('partTree', () => {
  it('nests a part under the part whose order is its parent, in the order given', () => {
    expect(shape(partTree([p(0, null, 'source'), p(1, 0), p(2, 1), p(3, 0)]))).toEqual([[0, [[1, [[2, []]]], [3, []]]]]);
  });

  it('a part whose parent is not in the list is shown at the top, not dropped', () => {
    expect(shape(partTree([p(0, null), p(5, 9)]))).toEqual([[0, []], [5, []]]);
  });

  it('a loop in the parents cannot hang it, and loses no part', () => {
    const tree = partTree([p(0, null), p(1, 2), p(2, 1), p(3, 3)]);
    const flat: number[] = [];
    const walk = (ns: PartNode[]) => ns.forEach((n) => { flat.push(n.part.order); walk(n.children); });
    walk(tree);
    expect(flat.sort()).toEqual([0, 1, 2, 3]);
  });

  it('no parts is no tree', () => {
    expect(partTree([])).toEqual([]);
  });
});
