/** portal#3056: no start-position badge on the canvas card (hrn:node:hadronmemory.com:specs:cor:cht:020:02). */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

vi.mock('@xyflow/svelte', () => ({ Handle: () => {}, Position: { Left: 'left', Right: 'right' } }));

import ConversationGroupCard from './ConversationGroupCard.svelte';

describe('ConversationGroupCard', () => {
  it('shows no start position, whatever its data carries', () => {
    const { body } = render(ConversationGroupCard, {
      props: {
        data: { label: 'Intake', loc: 'conversations:intake', isSetup: false, isFallback: false, startOrder: 2, startTotal: 4, goalCount: 1, isSelected: false },
      } as never,
    });
    expect(body).toContain('Intake');
    expect(body).not.toContain('Start #');
    expect(body).not.toContain('Starts 2 of 4');
  });
});
