import { describe, expect, it } from 'vitest';
import { formatAge } from './format';

describe('formatAge', () => {
  it.each([
    [0, 'Under a minute'], [59, 'Under a minute'], [60, '1 minute'], [119, '1 minute'], [120, '2 minutes'],
    [3599, '59 minutes'], [3600, '1 hour'], [7199, '1 hour'], [7200, '2 hours'], [86399, '23 hours'],
    [86400, '1 day'], [172799, '1 day'], [172800, '2 days'],
  ])('%i seconds is %s', (s, words) => expect(formatAge(s)).toBe(words));

  it('a negative age clamps to under a minute, never a negative figure', () => {
    expect(formatAge(-500)).toBe('Under a minute');
  });
});
