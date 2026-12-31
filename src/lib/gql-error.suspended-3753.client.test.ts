/** portal#3753: in the browser the helper only reads; it never navigates (a component calls it while rendering). */
import { GraphQLError } from 'graphql';
import { ClientError } from 'graphql-request';
import { expect, it } from 'vitest';
import { extractGqlError, internalErrorText } from './gql-error';

it('in the browser a suspended refusal is read as text, not thrown', () => {
  const err = new ClientError(
    { status: 403, headers: new Headers(), body: '', errors: [new GraphQLError('refused', { extensions: { code: 'ACCOUNT_SUSPENDED' } })] },
    { query: 'q' },
  );
  expect(extractGqlError(err, 'Failed')).toBe(internalErrorText());
});
