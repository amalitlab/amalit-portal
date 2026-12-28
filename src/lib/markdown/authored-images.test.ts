/**
 * portal#3727 (slice 2 of #3723, QAKO = memory): whether authored remote images show as images or as the text written.
 * One rule, fail closed: an image shows only when EVERY memory its text came from says so, in a well-formed answer.
 * Anything else (not read, malformed, absent, a memory missing from the list) is text.
 */
import { describe, expect, it } from 'vitest';
import { imagesAllowedBy, mentionsAnImage, readAuthoredImageSetting } from './authored-images';

const ON = { enabled: true, isSet: true };
const OFF = { enabled: false, isSet: false };

describe('readAuthoredImageSetting', () => {
  it('reads a well-formed answer, and nothing else', () => {
    expect(readAuthoredImageSetting(ON)).toEqual(ON);
    expect(readAuthoredImageSetting(OFF)).toEqual(OFF);
    for (const bad of [null, undefined, {}, [], 'true', 1, true, { enabled: 'true', isSet: true }, { enabled: 1, isSet: true }, { enabled: true }, { isSet: true }, { enabled: true, isSet: 'yes' }]) {
      expect(readAuthoredImageSetting(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('imagesAllowedBy', () => {
  it('a memory that says on allows images', () => {
    expect(imagesAllowedBy(ON)).toBe(true);
    expect(imagesAllowedBy({ enabled: true, isSet: false })).toBe(true); // the class default is on for an owner-only private memory
  });

  it('a memory that says off, or says nothing readable, does not', () => {
    expect(imagesAllowedBy(OFF)).toBe(false);
    for (const unread of [null, undefined, {}, 'on', { enabled: 'true', isSet: true }, { enabled: true }]) {
      expect(imagesAllowedBy(unread), JSON.stringify(unread)).toBe(false);
    }
  });

  it('with no memory named at all, images are text: nothing was asked, so nothing is allowed', () => {
    expect(imagesAllowedBy()).toBe(false);
    expect(imagesAllowedBy(...[])).toBe(false);
  });

  it('text from several memories needs every one of them to allow it', () => {
    expect(imagesAllowedBy(ON, ON)).toBe(true);
    expect(imagesAllowedBy(ON, OFF)).toBe(false);
    expect(imagesAllowedBy(OFF, ON)).toBe(false);
    expect(imagesAllowedBy(ON, null)).toBe(false);
    expect(imagesAllowedBy(ON, undefined)).toBe(false);
    expect(imagesAllowedBy(ON, ON, OFF)).toBe(false);
  });
});

describe('mentionsAnImage', () => {
  it('sees an inline Markdown image, a reference-style one, and one written as HTML', () => {
    expect(mentionsAnImage('a ![x](https://a.example/i.png) b')).toBe(true);
    expect(mentionsAnImage('![x][ref]\n\n[ref]: https://a.example/i.png')).toBe(true);
    expect(mentionsAnImage('![](/api/assets/abc/content)')).toBe(true);
    expect(mentionsAnImage('<img src="https://a.example/i.png">')).toBe(true);
    expect(mentionsAnImage('<IMG SRC=x>')).toBe(true);
    expect(mentionsAnImage('<img\nsrc="x">')).toBe(true);
  });

  it('says no to text with no image, and to a link, which is not one', () => {
    expect(mentionsAnImage('plain text')).toBe(false);
    expect(mentionsAnImage('a [link](https://a.example/i.png) here')).toBe(false);
    expect(mentionsAnImage('an exclamation! and [brackets]')).toBe(false);
    expect(mentionsAnImage('<image-gallery>')).toBe(false);
    expect(mentionsAnImage('')).toBe(false);
  });

  it('looks at every text it is given, and ignores what is not text', () => {
    expect(mentionsAnImage('none', '![x](y)')).toBe(true);
    expect(mentionsAnImage('none', null, undefined, 42 as never)).toBe(false);
    expect(mentionsAnImage()).toBe(false);
  });
});
