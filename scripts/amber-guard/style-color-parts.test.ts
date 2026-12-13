/**
 * #3242: a `style:color` value assembled from static text and expression parts
 * is assessed like the assembled colour. The style="..." attribute is out of scope.
 */
import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const FILE = 'src/example.svelte';
const scan = (source: string) => inspectSource(FILE, source, fixtureColors);
const el = (directive: string) => `<script lang="ts"></script><p ${directive}>x</p>`;
const weakOf = (directive: string) => ({ file: FILE, kind: 'weak', signature: `style color @ ${directive}` });
const unresolvedOf = (directive: string) => ({ file: FILE, kind: 'unresolved', signature: `dynamic style @ ${directive}` });

describe('style:color assembled across parts', () => {
  it('weak: static prefix plus expression', () => {
    const d = `style:color="#c467{'00'}"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: expression prefix plus static suffix', () => {
    const d = `style:color="{'#c4'}6700"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: offset in the middle of three parts', () => {
    const d = `style:color="#c4{'67'}{'00'}"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: var() split across parts', () => {
    const d = `style:color="var(--color-amber-{'500'})"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: one conditional alternative assembles to the weak colour, one finding', () => {
    const d = `style:color="#c467{flag ? '00' : '11'}"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('safe: assembled colour is not in the palette', () => {
    expect(scan(el(`style:color="#1111{'11'}"`))).toEqual([]);
  });
  it('safe: every conditional alternative is safe', () => {
    expect(scan(el(`style:color="#1111{flag ? '11' : '22'}"`))).toEqual([]);
  });
  it('unknown branch stays unresolved, never safe', () => {
    const d = `style:color="#c467{suffix}"`;
    expect(scan(el(d))).toEqual([unresolvedOf(d)]);
  });
  it('unknown alternative beside a weak one reports both', () => {
    const d = `style:color="#c467{flag ? '00' : suffix}"`;
    expect(scan(el(d))).toEqual([unresolvedOf(d), weakOf(d)]);
  });
  it('too many combinations stay unresolved', () => {
    const pick = `{a ? '1' : '2'}`;
    const d = `style:color="#${pick}${pick}${pick}${pick}${pick}${pick}${pick}"`;
    expect(scan(el(d))).toEqual([unresolvedOf(d)]);
  });
  it('an unrelated style directive is not reported', () => {
    expect(scan(el(`style:background="#c467{'00'}"`))).toEqual([]);
  });
  it('a single weak literal is still one finding (no duplicate)', () => {
    const d = `style:color="#c46700"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: colour split inside color-mix()', () => {
    const d = `style:color="color-mix(in srgb, #c467{'00'} 50%, white)"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: amber variable split inside color-mix()', () => {
    const d = `style:color="color-mix(in srgb, var(--color-amber-{'500'}) 50%, white)"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('weak: split colour inside a var() fallback', () => {
    const d = `style:color="var(--x, #c467{'00'})"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
  it('safe: an assembled 8-digit hex is not the 6-digit weak colour', () => {
    expect(scan(el(`style:color="#c467{'00ff'}"`))).toEqual([]);
  });
  it('duplicate alternatives do not count towards the cap', () => {
    const noop = `{flag ? '' : ''}`;
    const d = `style:color="#c46700${noop.repeat(7)}"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
    const safe = `style:color="#c467{'00'}${noop.repeat(7)}"`;
    expect(scan(el(safe))).toEqual([weakOf(safe)]);
  });
  it('distinct alternatives beyond the cap stay unresolved', () => {
    const pick = `{a ? '1' : '2'}`;
    const d = `style:color="#${pick.repeat(7)}"`;
    expect(scan(el(d))).toEqual([unresolvedOf(d)]);
  });
  it('a step whose raw product passes the cap but whose distinct results fit is still assessed', () => {
    const zeros = `{x ? '' : '0'}`.repeat(8);
    const wide = `{a ? '' : b ? '0' : c ? '00' : d ? '000' : e ? '0000' : f ? '00000' : g ? '000000' : '0000000'}`;
    const d = `style:color="#c467${zeros}${wide}"`;
    expect(scan(el(d))).toEqual([weakOf(d)]);
  });
});
