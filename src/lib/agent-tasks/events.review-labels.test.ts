import { describe, expect, it } from 'vitest';
import { eventSentence } from './events';

const head = 'ed4ccc95e0de6d693270cef3987de861f2c749f6';
const ev = (type: string, payload: unknown) => ({ type, payload }) as never;
const text = (type: string, payload: unknown) => (eventSentence(ev(type, payload)) as { text: string }).text;

// portal#3395: the six verdicts of REVIEW_VERDICTS (hadron-server prProtocol.ts) and the three team slots read as labels.
const VERDICTS: Array<[string, string]> = [
  ['APPROVE', 'approval'], ['CHANGES_REQUESTED', 'changes requested'], ['PASS', 'pass'],
  ['FAIL', 'fail'], ['CARRY', 'carry'], ['REFUSED', 'refusal'],
];
const SLOTS: Array<[string, string]> = [['local', 'local review'], ['blind', 'blind review'], ['qa', 'QA']];

describe('review.verdict reads labels, never the raw words (#3395)', () => {
  it.each(VERDICTS)('verdict %s reads "%s"', (raw, label) => {
    const t = text('review.verdict', { slot: 'local', head, verdict: raw });
    expect(t).toBe(`recorded ${label} for the local review seat at ed4ccc9`);
    expect(t).not.toContain(raw);
  });
  it.each(SLOTS)('slot %s reads "%s"', (raw, label) => {
    const t = text('review.verdict', { slot: raw, head, verdict: 'APPROVE' });
    expect(t).toBe(`recorded approval for the ${label} seat at ed4ccc9`);
    expect(t).not.toMatch(new RegExp(`\\b${raw}\\b`));
  });
  it('an unknown verdict and an unknown slot read as sent', () => {
    expect(text('review.verdict', { slot: 'sec10', head, verdict: 'MAYBE' })).toBe('recorded MAYBE for the sec10 seat at ed4ccc9');
  });
  it('a partial payload reads bare', () => {
    expect(text('review.verdict', { slot: 'blind' })).toBe('recorded a review verdict');
  });
});

describe('review.verdict.withdrawn reads labels, never the raw words (#3395)', () => {
  it.each(VERDICTS)('verdict %s reads "%s"', (raw, label) => {
    const t = text('review.verdict.withdrawn', { slot: 'blind', head, verdict: raw });
    expect(t).toBe(`withdrew the ${label} verdict for the blind review seat at ed4ccc9`);
    expect(t).not.toContain(raw);
  });
  it.each(SLOTS)('slot %s reads "%s"', (raw, label) => {
    expect(text('review.verdict.withdrawn', { slot: raw, head, verdict: 'PASS' })).toBe(`withdrew the pass verdict for the ${label} seat at ed4ccc9`);
  });
  it('an unknown verdict and an unknown slot read as sent', () => {
    expect(text('review.verdict.withdrawn', { slot: 'sec10', head, verdict: 'MAYBE' })).toBe('withdrew the MAYBE verdict for the sec10 seat at ed4ccc9');
  });
  it('a partial payload reads bare', () => {
    expect(text('review.verdict.withdrawn', { slot: 'blind', head })).toBe('withdrew a review verdict');
  });
});
