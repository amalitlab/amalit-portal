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
  it('finds an input type=submit (#3488)', () => {
    expect(defaultSubmitter(formOf('<input type="text" id="t"><input type="submit" id="s">'))?.id).toBe('s');
  });

  it('finds an input type=image, which form.elements never lists but a browser submits with (#3488)', () => {
    expect(defaultSubmitter(formOf('<input type="image" id="img" alt="Go">'))?.id).toBe('img');
  });

  it('takes the first of an image input and a button, in document order (#3488)', () => {
    expect(defaultSubmitter(formOf('<input type="image" id="img" alt="Go"><button id="b"></button>'))?.id).toBe('img');
    expect(defaultSubmitter(formOf('<button id="b"></button><input type="image" id="img" alt="Go">'))?.id).toBe('b');
  });

  it('skips a disabled image input (#3488)', () => {
    expect(defaultSubmitter(formOf('<input type="image" id="img" alt="Go" disabled><button id="b"></button>'))?.id).toBe('b');
  });

  it('counts an image input outside the form that names it, and skips one that names another form (#3488)', () => {
    const f = formOf('');
    f.id = 'f2';
    document.body.append(f);
    const mine = document.createElement('input');
    mine.type = 'image';
    mine.setAttribute('form', 'f2');
    mine.id = 'mine';
    const other = document.createElement('input');
    other.type = 'image';
    other.setAttribute('form', 'elsewhere');
    other.id = 'other';
    document.body.append(other, mine);
    try { expect(defaultSubmitter(f)?.id).toBe('mine'); } finally { f.remove(); mine.remove(); other.remove(); }
  });

  it('skips a button inside a disabled fieldset, which :disabled covers and the .disabled property does not (#3488)', () => {
    const f = formOf('<fieldset disabled><button id="a"></button></fieldset><button id="b"></button>');
    expect(defaultSubmitter(f)?.id).toBe('b');
  });

  it('keeps a button in the legend of a disabled fieldset, which the fieldset does not disable (#3488)', () => {
    const f = formOf('<fieldset disabled><legend><button id="a"></button></legend></fieldset>');
    expect(defaultSubmitter(f)?.id).toBe('a');
  });
  it('skips an image input inside the form that names another form with form="other" (#3488)', () => {
    const f = formOf('<input type="image" id="img" alt="Go" form="other"><button id="b"></button>');
    expect(defaultSubmitter(f)?.id).toBe('b');
  });
});
