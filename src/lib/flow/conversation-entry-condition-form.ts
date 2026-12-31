import { z } from 'zod';

import { t } from '$lib/i18n/t';
import { parseConditionField } from './edge-form';
import { isConversationLoc } from './conversation-canvas';
import { VALUE_WORD_SCOPES, VALUE_WORD_SCOPES_UNAVAILABLE_AT_START } from '$lib/edge-conditions/known-variables';

/**
 * The fact scopes a conversation's start condition may read (Q15). Kept here,
 * once. The builder's variable list and the client-side guard both follow it; the
 * value words come from `VALUE_WORD_SCOPES` (known-variables.ts), minus those a chat
 * that has not started has none of. `entryConditionScopeMessage` names the same set
 * in words, so a change here changes that sentence too.
 */
export const ENTRY_CONDITION_SCOPES: readonly string[] = [
  'memory',
  'agent',
  // portal#3751: the chatbot's value words that exist before a chat does (all but channel).
  ...VALUE_WORD_SCOPES.filter((s) => !VALUE_WORD_SCOPES_UNAVAILABLE_AT_START.includes(s)),
];

/** Shown for both the server's SCOPE_NOT_AVAILABLE_AT_START and the client-side guard. */
export const entryConditionScopeMessage = () =>
  t(
    'conversation.infoPanel.start.scopeNotAvailable',
    "A start condition can use memory, agent, App, task and user values. A chat that hasn't started has no channel or chat values yet, so use one of the others.",
  );

/** The first `var` path whose scope is not allowed, or null. Walks any JSONLogic shape. */
export function entryConditionScopeViolation(condition: unknown): string | null {
  if (Array.isArray(condition)) {
    for (const item of condition) {
      const hit = entryConditionScopeViolation(item);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof condition !== 'object' || condition === null) return null;
  for (const [key, value] of Object.entries(condition as Record<string, unknown>)) {
    if (key === 'var') {
      const path = Array.isArray(value) ? value[0] : value;
      if (typeof path === 'string' && !ENTRY_CONDITION_SCOPES.includes(path.split('.')[0])) return path;
      continue;
    }
    // missing / missing_some carry literal field paths too (server S6 checks them).
    if (key === 'missing' || key === 'missing_some') {
      const fields = key === 'missing' ? value : Array.isArray(value) ? value[1] : null;
      if (Array.isArray(fields)) {
        for (const f of fields) {
          if (typeof f === 'string' && !ENTRY_CONDITION_SCOPES.includes(f.split('.')[0])) return f;
        }
      } else if (typeof fields === 'string' && !ENTRY_CONDITION_SCOPES.includes(fields.split('.')[0])) {
        return fields;
      }
      continue;
    }
    const hit = entryConditionScopeViolation(value);
    if (hit) return hit;
  }
  return null;
}

export const conversationEntryConditionSchema = z.object({
  // Defaulted _kind accepts omitted hidden inputs while still rejecting a
  // defined discriminator from the wrong action.
  _kind: z.literal('updateEntryCondition').default('updateEntryCondition'),
  systemMemoryId: z.string().trim().min(1, 'Missing system memory id').prefault(''),
  convLoc: z.string()
    .trim()
    .min(1, 'Missing conversation loc')
    .refine((loc) => isConversationLoc(loc), 'Invalid conversation loc')
    .prefault(''),
  // 'null' is the builder's "no condition".
  condition: z.string().default('null').superRefine((value, ctx) => {
    const parsed = parseConditionField(value);
    if (!parsed.ok) {
      ctx.addIssue({ code: 'custom', message: parsed.error });
      return;
    }
    if (entryConditionScopeViolation(parsed.value)) {
      ctx.addIssue({ code: 'custom', message: entryConditionScopeMessage() });
    }
  }),
  // Save and Clear are two buttons; the intent stays in the action, not in a visible mode control.
  intent: z.enum(['save', 'clear']).default('save'),
});

export type ConversationEntryConditionSchema = typeof conversationEntryConditionSchema;

export function conversationEntryConditionDefaults(
  conversation: { loc: string; entryCondition: unknown },
  systemMemoryId: string,
) {
  return {
    _kind: 'updateEntryCondition' as const,
    systemMemoryId,
    convLoc: conversation.loc,
    condition: JSON.stringify(conversation.entryCondition ?? null),
    intent: 'save' as const,
  };
}
