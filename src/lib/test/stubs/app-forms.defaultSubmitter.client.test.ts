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

  it('skips a disabled button', () => {
    expect(defaultSubmitter(formOf('<button disabled id="a"></button><button id="b"></button>'))?.id).toBe('b');
  });

  it('counts an invalid type, which submits, and skips a button that names another form', () => {
    const f = formOf('<button form="other" id="a"></button><button type="foo" id="b"></button>');
    expect(defaultSubmitter(f)?.id).toBe('b');
  });

  it('counts a button outside the form that names it', () => {
    const f = formOf('');
    f.id = 'f1';
    document.body.append(f);
    const out = document.createElement('button');
    out.setAttribute('form', 'f1');
    out.id = 'out';
    document.body.append(out);
    try { expect(defaultSubmitter(f)?.id).toBe('out'); } finally { f.remove(); out.remove(); }
  });
});
