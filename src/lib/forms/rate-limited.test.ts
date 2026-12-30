import { describe, expect, it } from 'vitest';
import { rateLimitedText } from './rate-limited';

const refusal = (code: string, extensions: Record<string, unknown> = {}) =>
  Object.assign(new Error('refused'), { response: { errors: [{ message: 'Too many', extensions: { code, ...extensions } }] } });

describe('rateLimitedText (portal#3743)', () => {
  it.each([
    [1, '1 minute'],
    [59, '1 minute'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [125, '3 minutes'],
    [3600, '60 minutes'],
  ])('retryAfterSeconds %i reads "%s", rounded up', (seconds, wait) => {
    expect(rateLimitedText(refusal('RATE_LIMITED', { retryAfterSeconds: seconds }))).toBe(
      `Too many tries from your connection. Please try again in ${wait}.`,
    );
  });

  it.each([[0], [-5], [Number.NaN], ['90'], [null], [undefined]])('a hint of %s still says at least one minute', (hint) => {
    expect(rateLimitedText(refusal('RATE_LIMITED', { retryAfterSeconds: hint }))).toBe(
      'Too many tries from your connection. Please try again in 1 minute.',
    );
  });

  it('a refusal with no extensions at all still says at least one minute', () => {
    expect(rateLimitedText({ response: { errors: [{ message: 'x', extensions: { code: 'RATE_LIMITED' } }] } })).toContain('in 1 minute.');
  });

  it.each([['INTERNAL_SERVER_ERROR'], ['UNAUTHENTICATED'], ['rate_limited'], ['']])('the code %j is not a rate limit', (code) => {
    expect(rateLimitedText(refusal(code, { retryAfterSeconds: 120 }))).toBeNull();
  });

  it('a plain Error, a string and nothing are not a rate limit', () => {
    expect(rateLimitedText(new Error('RATE_LIMITED'))).toBeNull();
    expect(rateLimitedText('RATE_LIMITED')).toBeNull();
    expect(rateLimitedText(undefined)).toBeNull();
  });

  it('never carries the server message', () => {
    expect(rateLimitedText(refusal('RATE_LIMITED', { retryAfterSeconds: 60 }))).not.toContain('Too many requests from 10.0.0.1');
    const e = Object.assign(new Error('x'), { response: { errors: [{ message: 'Too many requests from 10.0.0.1', extensions: { code: 'RATE_LIMITED', retryAfterSeconds: 60 } }] } });
    expect(rateLimitedText(e)).not.toContain('10.0.0.1');
  });
});
