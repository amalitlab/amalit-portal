import { describe, expect, it } from 'vitest';
import { sanitizeChatHtml, sanitizeEmailHtml } from './authored-html';

describe('with no DOM (server render) the helpers give nothing, never unsanitized text', () => {
  it('node lane has no window', () => {
    expect(typeof window).toBe('undefined');
  });
  it.each([
    ['chat', sanitizeChatHtml],
    ['email', sanitizeEmailHtml],
  ])('%s', (_n, sanitize) => {
    expect(sanitize('<form action="/x"><button>go</button></form><b>text</b>')).toBe('');
  });
});
