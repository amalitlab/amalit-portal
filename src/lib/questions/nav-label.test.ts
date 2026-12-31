/** portal#3763: the count never shows a number below the real one. A log past one page counts at least what the page holds, and says so. */
import { describe, expect, it } from 'vitest';
import { questionNavHint, questionNavLabel } from './nav-label';

describe('question nav label', () => {
  it('an exact count reads as it did', () => {
    expect(questionNavLabel({ position: 2, total: 5, more: false })).toBe('2 of 5 unanswered');
    expect(questionNavLabel({ position: null, total: 5, more: false })).toBe('5 unanswered');
  });
  it('a log past the page counts "at least": 200+', () => {
    expect(questionNavLabel({ position: 2, total: 200, more: true })).toBe('2 of 200+ unanswered');
    expect(questionNavLabel({ position: null, total: 200, more: true })).toBe('200+ unanswered');
  });
  it('a page whose open questions are fewer than the page says the number it holds, with the plus', () => {
    expect(questionNavLabel({ position: 1, total: 120, more: true })).toBe('1 of 120+ unanswered');
  });
});

describe('question nav hint', () => {
  it('says what the plus means only when the log is longer than the page', () => {
    expect(questionNavHint({ more: false })).toBeUndefined();
    expect(questionNavHint({ more: true })).toBe('The real number may be higher than this one.');
    expect(questionNavHint({ more: true })).not.toMatch(/listed here/i);
  });
});
