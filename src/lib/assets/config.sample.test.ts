/**
 * portal#3579: the sample config names the folder the setup bundle writes, `.amalit/`.
 * (The word "Hadron" in its prose is counted by brand-name-guard.test.ts and is not this test's business.)
 */
import { describe, expect, it } from 'vitest';
import sample from './config.sample.yml?raw';

describe('config.sample.yml (#3579)', () => {
  it('names the .amalit/ folder and no .hadron/ path', () => {
    expect(sample.split(/\r?\n/)[0]).toBe('# .amalit/config.yml');
    expect(sample).not.toMatch(/\.hadron\b/);
  });
});
