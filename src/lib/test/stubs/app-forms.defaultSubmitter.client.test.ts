import { describe, expect, it } from 'vitest';
import { defaultSubmitter } from './app-forms';

describe('#3471: defaultSubmitter is the first button a browser would submit with', () => {
  const formOf = (html: string) => {
    const f = document.createElement('form');
    f.innerHTML = html;
    return f;
  };

  it('finds a button with no type, which submits', () => {
    expect(defaultSubmitter(formOf('<button id="a">Go</button>'))?.id).toBe('a');
  });

  it('finds type=submit, and skips type=button and type=reset ahead of it', () => {
    const f = formOf('<button type="button" id="x"></button><button type="reset" id="y"></button><button type="submit" id="z"></button>');
    expect(defaultSubmitter(f)?.id).toBe('z');
  });

  it('is null when nothing in the form submits', () => {
    expect(defaultSubmitter(formOf('<button type="button"></button>'))).toBeNull();
  });
});
