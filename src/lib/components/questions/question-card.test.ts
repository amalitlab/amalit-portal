/** portal#3111 — what the server renders, before the card's script runs. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import QuestionCard from './QuestionCard.svelte';
import type { QuestionCardView } from '$lib/questions/types';

const answer = { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-11-18T11:00:00Z', via: 'PORTAL', by: null };
const question: QuestionCardView = {
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which one?', background: null, whyNow: null,
  priority: 'NORMAL', tier: 'ANSWERED', authorizes: false, state: 'DECIDED', answered: true, revSeq: 7, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: null, answeredAt: null,
  options: ['A', 'B'].map((key) => ({ key, label: `Option ${key}`, whyChoose: null, whyNot: null, risks: null })),
  recommendation: null, noRecommendationReason: null, answer, answers: [answer], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  viewerId: null, impersonating: false, deciders: [], assignee: null, effectiveAssignee: null, askedBy: null, withdrawn: null, private: false,
};

/** One option's row of the server's HTML, from its `<li>` to the next. */
const optionRow = (html: string, key: string) => {
  const from = html.indexOf(`data-key="${key}"`);
  const next = html.indexOf('data-testid="question-option"', from + 1);
  return html.slice(from, next === -1 ? undefined : next);
};

describe('question card, server render', () => {
  it('the standing answer has no Choose button in the HTML, so it cannot be posted again at all (#3764)', () => {
    const { body } = render(QuestionCard, { props: { question, canAct: true } });
    // No form, so nothing for a native post before hydration either (this was a `disabled` button, #3111).
    expect(optionRow(body, 'A')).not.toContain('<form');
    expect(optionRow(body, 'A')).not.toContain('<button');
    expect(optionRow(body, 'A')).toMatch(/Your answer|Answered/);
    // The other option is unchanged: a form with an enabled Choose button.
    expect(optionRow(body, 'B')).toMatch(/<button type="submit"[^>]*>[^<]*Choose/);
    expect(optionRow(body, 'B').match(/<button type="submit"[^>]*>/)![0]).not.toMatch(/\sdisabled/);
  });
});
