import { describe, expect, it } from 'vitest';
import { SETUP_BUNDLE_DIR, yamlDoubleQuoted } from './setup-bundle';

describe('setup-bundle (#3579)', () => {
  it('writes the .amalit folder', () => {
    expect(SETUP_BUNDLE_DIR).toBe('.amalit');
  });

  it('writes a value as one YAML double-quoted string', () => {
    expect(yamlDoubleQuoted('')).toBe('""');
    expect(yamlDoubleQuoted('a@b.test')).toBe('"a@b.test"');
    expect(yamlDoubleQuoted('a"b')).toBe('"a\\"b"');
    expect(yamlDoubleQuoted('a\\b')).toBe('"a\\\\b"');
    expect(yamlDoubleQuoted('a\nb\rc')).toBe('"a\\nb\\rc"');
  });
});
