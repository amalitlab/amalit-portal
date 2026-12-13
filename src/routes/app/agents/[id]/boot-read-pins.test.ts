import { describe, expect, it } from 'vitest';
import { SERVING_OR_SIGNING, namesIn, selectedFields } from './boot-read-pins';

// portal#3209: the helper behind the boot-read pins, which pins nothing if it reads a document wrongly.

describe('SERVING_OR_SIGNING', () => {
  it.each([
    'bootPromptRef', 'served', 'serve', 'servedPrompt', 'servingMode', 'signer', 'signers', 'signed', 'signedAt',
    'isUnsigned', 'sign', 'signing', 'signature', 'signatures', 'node.signature.state', 'SIGNING_KEY',
  ])('matches %s', (name) => {
    expect(SERVING_OR_SIGNING.test(name)).toBe(true);
  });

  it.each(['assigned', 'assignee', 'observed', 'reserved', 'design', 'server', 'serverInfo', 'bootstrap', 'signal', 'agent.name'])(
    'does not match %s',
    (name) => {
      expect(SERVING_OR_SIGNING.test(name)).toBe(false);
    },
  );
});

describe('selectedFields', () => {
  it('expands fragments, including one spread inside another', () => {
    expect(selectedFields('query Q { node { ...A } } fragment A on Node { id ...B } fragment B on Node { owner { name } }'))
      .toEqual(['node.id', 'node.owner.name']);
  });

  it('reports the field behind an alias', () => {
    expect(selectedFields('query Q { first: node { title: name } }')).toEqual(['node.name']);
  });

  it('expands inline fragments', () => {
    expect(selectedFields('query Q { node { ... on Doc { body } ... { id } } }')).toEqual(['node.body', 'node.id']);
  });

  it('names the fragment a document spreads and does not define', () => {
    expect(() => selectedFields('query Q { node { ...Missing } }')).toThrow('Fragment "Missing" is not defined');
  });
});

describe('namesIn', () => {
  it('lists the names selectedFields leaves out: variables, arguments, aliases, fragments and values', () => {
    const names = namesIn(
      'query Op($varName: ID! = "textValue") { alias: field(argName: $varName, mode: ENUM_VALUE) { ...FragName } } fragment FragName on TypeName { leaf }',
    );
    expect(names).toEqual(expect.arrayContaining(['Op', 'varName', 'textValue', 'alias', 'field', 'argName', 'ENUM_VALUE', 'FragName', 'TypeName', 'leaf']));
  });
});
