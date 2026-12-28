/**
 * #1116: the agent instructions name only tools the hosted MCP has. The App
 * page ships hadron-instructions.md to agents as-is (`?raw`), and it listed
 * hadron_resume_session, hadron_save_session_task, hadron_save_plan and
 * hadron_create_pr, none of which hadron-server registers. An agent following
 * it got tool-not-found errors, and no way to recover its session.
 */
import { describe, expect, it } from 'vitest';
import instructions from './hadron-instructions.md?raw';
import { HOSTED_MCP_TOOLS } from './hosted-mcp-tools';

const named = [...new Set(instructions.match(/\b(?:hadron|amalit)_[a-z_]+\b/g) ?? [])];

// portal#3717: the floor under `named` is what the instructions teach, not a constant. TAUGHT pins the tools an agent must be taught to
// start, recover, read and write, and each must have its own row in the tool tables: a tool still mentioned in prose does not stand in
// for a dropped row. If a removal is intended, remove the name from TAUGHT in the same change; a tool added to the instructions needs
// nothing here.
const TAUGHT: readonly string[] = [
  'amalit_start_session', 'amalit_whoami', 'amalit_end_session',
  'amalit_get_node', 'amalit_get_next_node', 'amalit_find_nodes', 'amalit_list_nodes', 'amalit_set_active_memory',
  'amalit_create_node', 'amalit_create_parent_node', 'amalit_update_node', 'amalit_move_node',
];
const tableTools = [
  ...new Set(
    instructions
      .split('\n')
      .map((l) => /^\|\s*`((?:hadron|amalit)_[a-z_]+)`/.exec(l)?.[1])
      .filter((n): n is string => !!n),
  ),
];

describe('hadron-instructions.md names only registered MCP tools (#1116)', () => {
  it('has a table row for every tool it teaches', () => {
    // A missing name here means a row was dropped (or renamed): update TAUGHT only if that was meant.
    expect(TAUGHT.filter((n) => !tableTools.includes(n))).toEqual([]);
  });

  it('every tool it names is registered on the server', () => {
    expect(named.filter((n) => !HOSTED_MCP_TOOLS.has(n))).toEqual([]);
  });

  // portal#3556 item 3: the server registers amalit_* from amalit-server#4534 step 4; a hadron_* name is only a translated alias.
  it('names every tool by its amalit_* spelling, never the hadron_* alias', () => {
    // `named` reads both prefixes, so a hadron_* name left in the text is found, not skipped; the floor keeps `every` from being vacuous.
    expect(named.length).toBeGreaterThanOrEqual(TAUGHT.length);
    expect(named.filter((n) => n.startsWith('hadron_'))).toEqual([]);
    expect(named.every((n) => n.startsWith('amalit_'))).toBe(true);
  });

  it('recovers a session through hadron_whoami, never a fresh bind', () => {
    expect(instructions).toMatch(/`amalit_whoami`/);
    // Binding again after a compaction abandons the handoff the open session
    // owes; the instructions must not suggest it.
    expect(instructions).not.toMatch(/(start|bind)[^.\n]*new session[^.\n]*(compaction|context)/i);
  });
});

/**
 * #1123 described the MCP resume claim. portal#1496 (MCP cut P1, D1) removes
 * it: a team worker recovers through the CLI, and the recovery note keeps
 * `amalit_whoami` for the agent's own session.
 */
describe('hadron-instructions.md recovery note (#1123, #1496)', () => {
  const row = (tool: string) =>
    instructions.split('\n').find((l) => l.startsWith(`| \`${tool}\``));

  it('has no rows for the resume claim tools', () => {
    // Both spellings: a row under the old name would be as wrong as one under the new.
    for (const prefix of ['hadron_', 'amalit_']) {
      expect(row(`${prefix}create_resume_claim`)).toBeUndefined();
      expect(row(`${prefix}resume_session`)).toBeUndefined();
      expect(row(`${prefix}get_worker`)).toBeUndefined();
    }
  });

  it("drops amalit_end_session's resumeClaim", () => {
    expect(row('amalit_end_session')).toBeDefined();
    expect(row('amalit_end_session')).not.toMatch(/resumeClaim/);
  });

  it('keeps the recovery note, with amalit_whoami and the CLI for a team worker', () => {
    expect(instructions).toContain(
      "**Recovering after a context reset.** If your conversation loses its context\n" +
        "(a compaction, or a new chat window), don't start a new session: the open one\n" +
        'is still yours, and starting another leaves it behind. Call `amalit_whoami` to\n' +
        'get your open session id, then carry on with the same session id. A team\n' +
        'worker recovers with `amalit team session whoami` and\n' +
        '`amalit team worker get <name>`.',
    );
  });
});

/**
 * #1125 described hadron_team_chat_post's authorship. portal#1496 (MCP cut P1,
 * D2) replaces the section with the one CLI sentence.
 */
describe('hadron-instructions.md team chat (#1125, #1496)', () => {
  const section = instructions.slice(instructions.indexOf('### Team Chat'), instructions.indexOf('### Reading & Searching'));

  it('is one sentence naming the CLI command', () => {
    expect(section.replace('### Team Chat', '').trim()).toBe('Team workers post with `amalit team chat post <message>`.');
  });
});
