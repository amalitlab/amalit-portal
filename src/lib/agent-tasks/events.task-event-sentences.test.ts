/**
 * portal#3375: the task events History had no sentence for. Each reads as a sentence, and no sentence shows what the
 * event's specs keep off it (hrn:node:hadronmemory.com:specs:cor:agt:050:11, :29, :15): no hand-back text, no waiting
 * reason, no question option, text or reason, no property value.
 */
import { describe, expect, it } from 'vitest';
import { eventSentence } from './events';
import { formatPortalDateTime } from '$lib/format-portal-date';

const ev = (type: string, payload: Record<string, unknown> = {}) => ({ type, payload, subjectWorker: null });
const text = (type: string, payload: Record<string, unknown> = {}) => {
  const s = eventSentence(ev(type, payload));
  if (!s.known) throw new Error(`${type} is not a sentence`);
  return s;
};

describe('task.handed-back (#3375)', () => {
  // The event stores the spec's lowercase spelling; the labels are keyed on the uppercase GraphQL enum.
  it.each([
    ['missing_input', 'handed it back: Missing input'],
    ['cannot_do', 'handed it back: Can’t do it'],
    ['refused', 'handed it back: Refused'],
    ['out_of_scope', 'handed it back: Out of scope'],
    ['duplicate', 'handed it back: Duplicate'],
  ])('code %s reads the label, not the code', (code, expected) => {
    expect(text('task.handed-back', { code }).text).toBe(expected);
  });

  it('an unknown or absent code reads neutrally, never as a guessed or raw reason', () => {
    expect(text('task.handed-back', { code: 'new_code' }).text).toBe('handed it back');
    expect(text('task.handed-back', {}).text).toBe('handed it back');
    expect(text('task.handed-back', { code: 42 }).text).toBe('handed it back');
  });

  it('never shows hand-back text that rides the payload (the text is on the task row, never the event)', () => {
    expect(text('task.handed-back', { code: 'refused', text: 'private reason', reason: 'private reason' }).text).not.toContain('private');
  });
});

describe('task.warning (#3375)', () => {
  it.each([
    ['task.create.no-source', 'recorded a warning: created without a source'],
    ['task.finish.open-children', 'recorded a warning: finished with open subtasks'],
  ])('code %s reads as a label', (code, expected) => {
    expect(text('task.warning', { code }).text).toBe(expected);
  });

  it('an unknown code or free text is never shown', () => {
    expect(text('task.warning', { code: 'task.brand.new', text: 'free text' }).text).toBe('recorded a warning');
  });
});

describe('task.finding-disposed (#3375)', () => {
  it.each(['fixed', 'accepted', 'deferred', 'rejected'])('names the disposition %s', (disposition) => {
    expect(text('task.finding-disposed', { findingId: 'F3', disposition }).text).toBe(`coded a finding as ${disposition}`);
  });
  it('an unknown disposition reads neutrally', () => {
    expect(text('task.finding-disposed', { findingId: 'F3', disposition: 'whatever' }).text).toBe('coded a finding');
  });
});

describe('task.external-id-released (#3375)', () => {
  it('names the released id, which the event records', () => {
    expect(text('task.external-id-released', { externalId: 'GH-123' }).text).toBe('released the external id GH-123');
  });
  it('reads bare without one', () => {
    expect(text('task.external-id-released', {}).text).toBe('released the external id');
  });
});

describe('task.properties-changed (#3375)', () => {
  it('says the properties changed and shows nothing of the fingerprints', () => {
    const s = text('task.properties-changed', { from: null, to: { bytes: 12, sha256: 'a'.repeat(64) } });
    expect(s.text).toBe('changed the task properties');
    expect(JSON.stringify(s)).not.toContain('aaaa');
  });
});

describe('task.waiting.set and .cleared (#3375)', () => {
  const until = '2026-12-21T09:00:00.000Z';
  it('set names the end of the mark', () => {
    expect(text('task.waiting.set', { until, renewed: false }).text).toBe(`marked it as waiting until ${formatPortalDateTime(until)}`);
  });
  it('a renewed mark says so', () => {
    expect(text('task.waiting.set', { until, renewed: true }).text).toBe(`renewed the waiting mark, now until ${formatPortalDateTime(until)}`);
  });
  it('an end that does not parse is not shown', () => {
    expect(text('task.waiting.set', { until: 'soon', renewed: false }).text).toBe('marked it as waiting');
  });
  it('never shows a reason that rides the payload', () => {
    expect(text('task.waiting.set', { until, renewed: false, reason: 'secret reason' }).text).not.toContain('secret');
  });
  it.each([
    ['cleared', 'cleared the waiting mark'],
    ['finished', 'the waiting mark ended: the task was finished'],
    ['cancelled', 'the waiting mark ended: the task was cancelled'],
    ['handed-back', 'the waiting mark ended: the task was handed back'],
    ['reassigned', 'the waiting mark ended: the task was reassigned'],
    ['rejected', 'the waiting mark ended: the task was rejected'],
  ])('cleared by %s', (cause, expected) => {
    expect(text('task.waiting.cleared', { cause }).text).toBe(expected);
  });
  it('an unknown or absent cause reads neutrally', () => {
    expect(text('task.waiting.cleared', { cause: 'new' }).text).toBe('ended the waiting mark');
    expect(text('task.waiting.cleared', {}).text).toBe('ended the waiting mark');
  });
});

describe('question.answered and question.answer-retracted (#3375)', () => {
  it('names the question by its code', () => {
    expect(text('question.answered', { questionId: 'q1', code: 'QJB', revision: 2, state: 'answered' }).text).toBe('answered question QJB');
    expect(text('question.answer-retracted', { questionId: 'q1', code: 'QJB', revision: 3, state: 'open' }).text).toBe('took back the answer to question QJB');
  });
  it('reads bare without a code', () => {
    expect(text('question.answered', {}).text).toBe('answered a question that blocked it');
    expect(text('question.answer-retracted', {}).text).toBe('took back the answer to a question');
  });
  it('never shows the option, text or reason', () => {
    const s = text('question.answered', { code: 'QJB', option: 'A', text: 'chosen text', reason: 'why', answer: { text: 'x' } });
    expect(JSON.stringify(s)).not.toMatch(/chosen text|why|"A"/);
  });
});

describe('review.verdict.withdrawn (#3375)', () => {
  const head = 'ed4ccc95e0de6d693270cef3987de861f2c749f6';
  it('reads the withdrawn verdict for its seat at the short head, with the receipt as a link', () => {
    expect(eventSentence(ev('review.verdict.withdrawn', { slot: 'blind', head, verdictEventId: 'x', verdict: 'CHANGES_REQUESTED', receipt: 'https://github.com/o/r/pull/1#c' }))).toEqual({
      known: true,
      text: 'withdrew the CHANGES_REQUESTED verdict for the blind seat at ed4ccc9',
      links: [{ label: 'Receipt', kind: 'url', value: 'https://github.com/o/r/pull/1#c' }],
    });
  });
  it('reads bare when the payload is short', () => {
    expect(text('review.verdict.withdrawn', {}).text).toBe('withdrew a review verdict');
  });
});

describe('review.defect-linked (#3375)', () => {
  it('links the defect and names the head it was introduced at', () => {
    expect(eventSentence(ev('review.defect-linked', { defect: 'https://github.com/o/r/issues/9', introducedAtHead: 'ed4ccc95e0de6d693270cef3987de861f2c749f6' }))).toEqual({
      known: true,
      text: 'linked a defect introduced at ed4ccc9',
      links: [{ label: 'Defect', kind: 'url', value: 'https://github.com/o/r/issues/9' }],
    });
  });
  it('a null head reads without it', () => {
    expect(text('review.defect-linked', { defect: 'https://github.com/o/r/issues/9', introducedAtHead: null }).text).toBe('linked a defect');
  });
});

describe('the unknown-event fallback stays (#3375)', () => {
  it('a type the portal does not describe still shows its raw type', () => {
    expect(eventSentence(ev('task.brand-new'))).toEqual({ known: false, type: 'task.brand-new' });
  });
  it('task.rejected is left to its own change', () => {
    expect(text('task.rejected', { code: 'refused' }).text).toBe('rejected it: Refused');
  });
});
