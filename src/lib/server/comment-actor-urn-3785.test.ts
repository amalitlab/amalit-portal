/**
 * portal#3785 (amalit-server#9745, merged as #9747): the server sends a person's URN on a decider (\`CommentActorRef.urn\`, built from the handle
 * it returns, null when there is none). The portal composes nothing; it selects the field and shows the chip when it is not null. The committed
 * schema snapshot has to be one that carries that contract, and the decider read has to select the field.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_QUESTION_DECIDERS_QUERY } from '$lib/server/queries';

const sdl = readFileSync('schema/schema.graphql', 'utf8');
const block = sdl.match(/type CommentActorRef \{[\s\S]*?\n\}/)?.[0] ?? '';

describe('the schema snapshot carries a person URN on CommentActorRef (#3785)', () => {
  it('has a nullable urn field', () => {
    expect(block).toMatch(/\n\s+urn: String\n/);
  });
  it('documents it for a person too (amalit-server#9745), not only for workers, agents and Apps', () => {
    // The server reworded this description (snapshot refresh for #3833); the contract is the same: a person's URN is built from the handle.
    expect(block).toMatch(/A person: the user URN built from the handle/);
    expect(block).not.toMatch(/Workers, agents and Apps: the canonical URN/);
  });
});

describe('the decider read', () => {
  it('selects urn on each decider', () => {
    expect(APP_QUESTION_DECIDERS_QUERY).toMatch(/deciders \{[^}]*\burn\b[^}]*\}/);
  });
});
