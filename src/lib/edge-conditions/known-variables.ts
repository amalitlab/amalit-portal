/**
 * Curated catalog of common variable paths the structured builder
 * surfaces with friendly labels. Authors can still type any path —
 * this list just powers autocomplete and the plain-language label
 * mentioned in spec User Story 5.
 *
 * Memory-scope fields are intentionally absent: those are agent-
 * specific (extraction specs vary per agent). A future enhancement
 * loads them from the agent's extraction spec at edit time.
 */

export interface KnownVariable {
  /** Dot-path used in JSONLogic. */
  path: string;
  /** Plain-language label for the picker. */
  label: string;
  /** Tooltip / helper text (optional). */
  hint?: string;
}

/**
 * portal#3751 (amalit-server#9663): the chatbot's four value words, read by a condition as `app.x`, `task.x`, `channel.x` and `user.x`
 * (and the person forms `task.user.x` and `channel.user.x`, which start with the same word). The one list of them: the picker's
 * starters below and the start-condition guard (`ENTRY_CONDITION_SCOPES`) both read it. The edge-condition editor has no client-side
 * scope check, so it keeps whatever the author typed and the server decides.
 */
export const VALUE_WORD_SCOPES = ['app', 'task', 'channel', 'user'] as const;

/** Of the four, the ones a chat that has not started yet has no values for: a start condition cannot read them. */
export const VALUE_WORD_SCOPES_UNAVAILABLE_AT_START: ReadonlyArray<string> = ['channel'];

export const KNOWN_VARIABLES: ReadonlyArray<KnownVariable> = [
  // Chat / session
  { path: 'chat.message_count', label: 'Number of messages in this chat' },
  { path: 'chat.started_at', label: 'When this chat started (ISO timestamp)' },
  { path: 'chat.stage', label: 'Current stage name' },
  { path: 'chat.duration_seconds', label: 'How long this chat has been open (seconds)' },
  // Agent
  { path: 'agent.config.confidence_threshold', label: 'Agent confidence threshold (0–1)' },
  { path: 'agent.subscription.expiresAt', label: "When the agent's subscription expires" },
  // The chatbot's saved values: pick the word, then type the value's name after the dot.
  { path: 'app.', label: 'A value saved for the App (type its name after the dot)' },
  { path: 'task.', label: 'A value saved for the task (type its name after the dot)' },
  { path: 'channel.', label: 'A value saved for the channel (type its name after the dot)' },
  { path: 'user.', label: 'A value saved for the person (type its name after the dot)' },
  // Time builtins
  { path: 'now()', label: 'Current date and time (ISO timestamp)' },
  { path: 'today()', label: "Today's date (YYYY-MM-DD)" },
];

/** Look up a friendly label for a known path, or null when unknown. */
export function labelFor(path: string): string | null {
  const hit = KNOWN_VARIABLES.find((v) => v.path === path);
  return hit ? hit.label : null;
}
