/**
 * portal#1550 (MCP cut P2): the refresh honors hadron-server's disabled-tool
 * switch by name. A disabled tool is skipped because it is registered through
 * the switch, not because its call text happens to miss the regex.
 *
 * The fixtures are written in S1's shape (hadron-server#3208, merge 99246d46):
 * `const off = offTeamTool(server);`, then `off(` with the quoted name on the
 * same line or the next one.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { MIN_HOSTED, SWITCH, decodeModule, mcpModules, renderAsset, scanSource, serverTools } from './refresh-hosted-mcp-tools.mjs';
import { HOSTED_MCP_TOOLS, SWITCHED_OFF_MCP_TOOLS } from '../src/lib/assets/hosted-mcp-tools';

const kept = `
  server.tool(
    'hadron_kept',
    'A tool that stays.',
  );
`;
const switched = `
import { offTeamTool } from './disabledTools.js';
export function register(server: McpServer) {
  const off = offTeamTool(server); // #3082
  off(
    'hadron_gone',
    'A tool S1 disables.',
  );
  off('hadron_gone_inline',
    'Written the way agentTaskTools writes three of them.',
  );
  server.tool('hadron_kept_beside', 'Kept, in a module that also disables.');
}
`;
// A different local name, one the literal `off(` can't find.
const otherAlias = `
  const disabled = offTeamTool(server);
  disabled(
    'hadron_gone_other',
    'Disabled through a second alias.',
  );
`;
// An alias the generic regex also matches, so only the subtraction removes it.
const genericLooking = `
  const tool = offTeamTool(server);
  tool('hadron_gone_generic', 'Reads as a registration, and is disabled.');
`;
// Enough kept names to clear the floor, so the refusals below are the only reason to throw.
const many = Array.from({ length: MIN_HOSTED }, (_, i) => `server.tool('hadron_filler_${i}', 'x');`).join('\n');

describe('scanSource', () => {
  it('lists a kept tool as registered and not as switched off', () => {
    expect(scanSource(kept)).toEqual({ registered: ['hadron_kept'], switchedOff: [] });
  });

  it('reads a switched-off tool on the same line as off( and on the next', () => {
    const { switchedOff } = scanSource(switched);
    expect(switchedOff).toEqual(['hadron_gone', 'hadron_gone_inline']);
  });

  it('counts a switched-off tool as registered: the switch is a registration', () => {
    expect(scanSource(switched).registered).toEqual(['hadron_gone', 'hadron_gone_inline', 'hadron_kept_beside']);
  });

  it('resolves the alias per module, not the literal off(', () => {
    expect(scanSource(otherAlias).switchedOff).toEqual(['hadron_gone_other']);
  });

  it('resolves an alias with a type annotation', () => {
    const source = `const off: McpServer['tool'] = offTeamTool(server);\noff('hadron_gone_typed', 'x');`;
    expect(scanSource(source).switchedOff).toEqual(['hadron_gone_typed']);
  });

  it('reads a call straight through the helper', () => {
    expect(scanSource(`offTeamTool(server)('hadron_gone_direct', 'x');`).switchedOff).toEqual(['hadron_gone_direct']);
  });

  it('does not take an unrelated function called off for the switch', () => {
    expect(scanSource(`function off(n: string) {}\noff('hadron_unrelated');`).switchedOff).toEqual([]);
  });

  it('reads only the alias itself, not a longer name or a method ending in it', () => {
    const source = `const off = offTeamTool(server);\nkickoff('hadron_longer', 'x');\nthing.off('hadron_method', 'x');`;
    expect(scanSource(source).switchedOff).toEqual([]);
  });

  it('keeps one module\'s alias out of another: each source is read alone', () => {
    expect(scanSource(`off('hadron_elsewhere', 'x');`).switchedOff).toEqual([]);
  });
});

describe('serverTools', () => {
  it('hosts only the kept tool of a module pair in S1\'s shape', () => {
    const { hosted } = serverTools([kept, switched, many]);
    expect(hosted).toContain('hadron_kept');
    expect(hosted).toContain('hadron_kept_beside');
    expect(hosted.filter((n) => n.startsWith('hadron_gone'))).toEqual([]);
  });

  it('collects the switched-off names of every module', () => {
    // Each tool under both prefixes (portal#3556).
    expect(serverTools([switched, otherAlias, many]).switchedOff).toEqual(
      ['hadron_gone', 'hadron_gone_inline', 'hadron_gone_other'].flatMap((n) => [n, n.replace('hadron_', 'amalit_')]).sort(),
    );
  });

  it('subtracts a disabled call the generic regex also matches', () => {
    const { hosted, switchedOff } = serverTools([genericLooking, many]);
    expect(switchedOff).toEqual(['amalit_gone_generic', 'hadron_gone_generic']);
    expect(hosted).not.toContain('hadron_gone_generic');
    expect(hosted).not.toContain('amalit_gone_generic');
  });

  it('adds up: hosted is registered minus switched off', () => {
    const { registered, switchedOff, hosted } = serverTools([kept, switched, otherAlias, many]);
    expect(registered).toHaveLength(hosted.length + switchedOff.length);
  });

  it('refuses a ref that shows no switched-off names', () => {
    expect(() => serverTools([kept, many])).toThrow(SWITCH.helper);
  });

  // portal#3356: the refusal points a maintainer at the switch, which hadron-server#6908 moved.
  it('names where the server keeps the switch', () => {
    expect(SWITCH.module).toBe('src/shared/mcp/disabledTools.ts');
    expect(() => serverTools([kept, many])).toThrow('src/shared/mcp/disabledTools.ts');
  });

  it('refuses a helper renamed out from under it, instead of hosting the disabled tools', () => {
    const renamed = switched.replaceAll('offTeamTool', 'teamToolOff');
    expect(() => serverTools([renamed, many])).toThrow(SWITCH.helper);
  });

  it('refuses a source below the hosted floor', () => {
    expect(() => serverTools([switched])).toThrow(/registration shape/);
  });

  // The kept tools change shape and the regex finds none; the switched-off names still count.
  it('does not let switched-off names clear the floor', () => {
    const offOnly = Array.from({ length: 71 }, (_, i) => `off('hadron_off_${i}', 'x');`).join('\n');
    expect(() => serverTools([`const off = offTeamTool(server);\n${offOnly}`])).toThrow(/registration shape/);
  });
});

describe('mcpModules', () => {
  const entry = (path: string) => ({ path });

  it('keeps the modules under src/mcp and leaves out tests and other files', () => {
    const tree = ['src/mcp/server.ts', 'src/mcp/nested/tools.ts', 'src/mcp/server.test.ts', 'src/lib/other.ts', 'src/mcp/notes.md'].map(entry);
    expect(mcpModules({ tree, truncated: false })).toEqual(['src/mcp/server.ts', 'src/mcp/nested/tools.ts']);
  });

  // hadron-server#6153 gave each module its own mcp folder; the old one is gone from those trees.
  it('keeps the modules of every mcp folder after the hadron-server#6153 move', () => {
    const tree = [
      'src/composition/mcp/server.ts',
      'src/composition/mcp/disabledTools.ts',
      'src/modules/core/mcp/nested/tools.ts',
      'src/modules/team/mcp/agentTaskTools.ts',
      'src/tools/gh/mcp/tools.ts',
      'src/modules/core/mcp/server.test.ts',
      'src/modules/team/lib/agentTasks/teamMetricsCaps.ts',
      'src/modules/team/lib/mcpClient.ts',
      'scripts/mcp/probe.ts',
      'src/modules/core/mcp/notes.md',
    ].map(entry);
    expect(mcpModules({ tree, truncated: false })).toEqual([
      'src/composition/mcp/server.ts',
      'src/composition/mcp/disabledTools.ts',
      'src/modules/core/mcp/nested/tools.ts',
      'src/modules/team/mcp/agentTaskTools.ts',
      'src/tools/gh/mcp/tools.ts',
    ]);
  });

  it('refuses a truncated tree', () => {
    expect(() => mcpModules({ tree: [entry('src/mcp/server.ts')], truncated: true })).toThrow(/truncated/);
  });
});

describe('decodeModule', () => {
  it('decodes a base64 body', () => {
    const content = Buffer.from(`server.tool('hadron_kept')`).toString('base64');
    expect(decodeModule('src/mcp/a.ts', { content, encoding: 'base64' })).toBe(`server.tool('hadron_kept')`);
  });

  // What the contents API sends above 1 MB. server.ts is 765 KB at 99246d46.
  it('refuses a file sent without a body and names it', () => {
    expect(() => decodeModule('src/mcp/server.ts', { content: '', encoding: 'none' })).toThrow('src/mcp/server.ts');
  });
});

describe('renderAsset', () => {
  const sha = '99246d46434256bb977babc2a64fb8a3d9761aa8';
  const input = { sha, date: '2026-11-04', hosted: ['hadron_a', 'hadron_b'], switchedOff: ['hadron_c'] };

  // Evaluated, not grepped: the header's prose names tools of its own.
  function evaluated(source: string) {
    const exports: Record<string, ReadonlySet<string>> = {};
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    new Function('exports', outputText)(exports);
    return exports;
  }

  it('declares both sets', () => {
    const asset = evaluated(renderAsset(input));
    expect([...asset.HOSTED_MCP_TOOLS]).toEqual(['hadron_a', 'hadron_b']);
    expect([...asset.SWITCHED_OFF_MCP_TOOLS]).toEqual(['hadron_c']);
  });

  it('names the commit, the switch and both counts in its header', () => {
    const header = renderAsset(input).split('export const')[0];
    expect(header).toContain(sha.slice(0, 12));
    expect(header).toContain(SWITCH.helper);
    expect(header).toMatch(/2 names hosted/);
    expect(header).toMatch(/1 switched off/);
  });

  it('names the folder it is given, and src/mcp/ when given none', () => {
    expect(renderAsset(input)).toContain('the modules under hadron-server `src/mcp/` at');
    const moved = renderAsset({ ...input, folder: 'src/.../mcp/' });
    expect(moved).toContain('the modules under hadron-server `src/.../mcp/` at');
    // Still one comment and two sets: a folder spelled `src/**/mcp/` would close the header early.
    expect([...evaluated(moved).HOSTED_MCP_TOOLS]).toEqual(['hadron_a', 'hadron_b']);
  });

  it('says the switched-off set is a parity input, not a list to show', () => {
    const [, docblock] = renderAsset(input).split('HOSTED_MCP_TOOLS');
    expect(docblock).toContain('only the parity test');
    expect(docblock).toContain('isn\'t a list of tools that are available');
  });
});

// Here rather than in the asset's parity test: importing this script from src/
// would pull it into `pnpm check`, which doesn't type it.
describe('the committed asset', () => {
  it('stays above the floor the script refuses under', () => {
    expect(HOSTED_MCP_TOOLS.size).toBeGreaterThanOrEqual(MIN_HOSTED);
  });
});

/**
 * portal#3556: server step 4 (amalit-server#4534) registers `amalit_*` where the server registered `hadron_*`, and
 * translates an old name once before its gates. The script reads both spellings and writes one list for any of them:
 * every tool under both prefixes (the old name stays callable through the alias table, so both are real names), so
 * the committed asset is the same before and after the server merge.
 */
describe('both prefixes (portal#3556)', () => {
  // Server source text for three trees of the same tools, in the three spellings a server can be in while
  // amalit-server#4534 lands: every name `hadron_*`, every name `amalit_*`, or each under one prefix, alternating.
  const readStems = Array.from({ length: 55 }, (_, i) => `fx_read_${String(i + 1).padStart(2, '0')}`);
  const teamStems = Array.from({ length: 5 }, (_, i) => `fx_team_0${i + 1}`);
  const prefixIn = { 'old-host': () => 'hadron_', renamed: () => 'amalit_', mixed: (i: number) => (i % 2 ? 'amalit_' : 'hadron_') };
  const treeSources = (tree: keyof typeof prefixIn) => {
    const calls = (stems: string[], call: (i: number) => string) =>
      stems.map((stem, i) => `  ${call(i)}(\n    '${prefixIn[tree](i)}${stem}',\n    'A tool.',\n  );`).join('\n');
    const methods = ['server.tool', 'server.registerTool', 'server.addTool'];
    return [calls(readStems, (i) => methods[i % methods.length]), `const off = offTeamTool(server);\n${calls(teamStems, () => 'off')}`];
  };
  const both = (stem: string) => [`hadron_${stem}`, `amalit_${stem}`];

  it('reads an amalit_ registration, a switched-off one and one through the helper', () => {
    expect(scanSource(`server.tool('amalit_kept', 'x');`).registered).toEqual(['amalit_kept']);
    expect(scanSource(`const off = offTeamTool(server);\noff('amalit_gone', 'x');`).switchedOff).toEqual(['amalit_gone']);
    expect(scanSource(`offTeamTool(server)('amalit_gone_direct', 'x');`).switchedOff).toEqual(['amalit_gone_direct']);
  });

  it('still reads only a tool-shaped name: another prefix is not a registration', () => {
    expect(scanSource(`server.tool('other_kept', 'x');`).registered).toEqual([]);
  });

  it.each(['old-host', 'renamed', 'mixed'] as const)('finds the same 55 hosted tools and 5 switched-off ones in the %s tree, each under both prefixes', (tree) => {
    const { hosted, switchedOff } = serverTools(treeSources(tree));
    expect(hosted).toEqual(readStems.flatMap(both).sort());
    expect(switchedOff).toEqual(teamStems.flatMap(both).sort());
  });

  it('writes one list for the old, the renamed and the mixed tree', () => {
    const [old, renamed, mixed] = ['old-host', 'renamed', 'mixed'].map((t) => serverTools(treeSources(t)));
    expect(renamed).toEqual(old);
    expect(mixed).toEqual(old);
  });

  it('a name registered under only one prefix is hosted under both', () => {
    const { hosted } = serverTools([`server.tool('amalit_only_new', 'x');`, `const off = offTeamTool(server);\noff('hadron_only_old', 'x');`, many]);
    expect(hosted).toEqual(expect.arrayContaining(both('only_new')));
    expect(hosted).not.toContain('hadron_only_old');
  });

  it('a tool switched off under one prefix is off under both, even if registered under the other', () => {
    const { hosted, switchedOff } = serverTools([`server.tool('amalit_split', 'x');`, `const off = offTeamTool(server);\noff('hadron_split', 'x');`, many]);
    expect(switchedOff).toEqual(both('split').sort());
    expect(hosted.filter((n) => n.endsWith('_split'))).toEqual([]);
  });

  it('counts tools, not spellings, against the floor: half the floor under both prefixes is still below it', () => {
    const half = Array.from({ length: MIN_HOSTED / 2 }, (_, i) => `server.tool('amalit_half_${i}', 'x');`).join('\n');
    // `switched` adds one hosted tool of its own to the half.
    expect(() => serverTools([switched, half])).toThrow(`only ${MIN_HOSTED / 2 + 1} hosted tools found`);
  });

  it('still refuses an empty tree', () => {
    expect(() => serverTools([''])).toThrow(SWITCH.helper);
    expect(() => serverTools([`const off = offTeamTool(server);\noff('amalit_gone', 'x');`])).toThrow(/registration shape/);
  });

  it('keeps a tool and its twin together in the rendered asset header counts', () => {
    const { hosted, switchedOff } = serverTools(treeSources('renamed'));
    const header = renderAsset({ sha: 'a'.repeat(40), date: '2026-12-21', hosted, switchedOff }).split('export const')[0];
    expect(header).toContain('110 names hosted');
    expect(header).toContain('10 switched off');
    expect(header).toContain('Every tool is listed under both prefixes,\n * `hadron_*` and `amalit_*` (portal#3556)');
  });
});

// portal#3560: the steps the script's main takes between `gh` and the asset, on a git tree and contents bodies.
describe('from a git tree to the tool list (portal#3560)', () => {
  it('reads an amalit_ registration and a switched-off one through module selection and decoding', () => {
    const files: Record<string, string> = {
      'src/modules/core/mcp/tools.ts': `${many}\nserver.tool('amalit_from_module', 'x');`,
      'src/composition/mcp/server.ts': `const off = offTeamTool(server);\noff('amalit_off_module', 'x');`,
      'src/composition/mcp/server.test.ts': `server.tool('amalit_from_test', 'x');`,
      'src/modules/core/lib/other.ts': `server.tool('amalit_outside_mcp', 'x');`,
    };
    const paths = mcpModules({ tree: Object.keys(files).map((path) => ({ path })), truncated: false });
    const sources = paths.map((path) => decodeModule(path, { content: Buffer.from(files[path]).toString('base64'), encoding: 'base64' }));
    const { hosted, switchedOff } = serverTools(sources);
    expect(hosted).toContain('amalit_from_module');
    expect(hosted).not.toContain('amalit_from_test');
    expect(hosted).not.toContain('amalit_outside_mcp');
    expect(switchedOff).toEqual(['amalit_off_module', 'hadron_off_module']);
  });
});

// portal#3560: the asset had been edited by hand, and nothing tied it to the script's output.
describe('the committed asset is the script\'s own output (portal#3560)', () => {
  const committed = readFileSync(new URL('../src/lib/assets/hosted-mcp-tools.ts', import.meta.url), 'utf8');

  it('renders back byte for byte from its own commit, date, folder and sets', () => {
    const [, folder] = committed.match(/under hadron-server `([^`]+)` at/) ?? [];
    const [, sha, date] = committed.match(/^ \* ([0-9a-f]{12}) \((\d{4}-\d{2}-\d{2})\)/m) ?? [];
    // A renamed header must fail here, naming the header, not as a confusing mismatch below.
    expect(folder, 'the asset header no longer says "under hadron-server `<folder>` at"').toBeDefined();
    expect(sha, 'the asset header no longer carries "<12-hex sha> (<date>)" on a line of its own').toBeDefined();
    expect(renderAsset({ sha, date, folder, hosted: [...HOSTED_MCP_TOOLS], switchedOff: [...SWITCHED_OFF_MCP_TOOLS] })).toBe(committed);
  });

  // A server from before amalit-server#4534 step 4 serves `hadron_*` only, so the list cannot vouch for `amalit_*`.
  it('does not claim that production answers both spellings', () => {
    expect(committed).not.toContain('both are real names');
    expect(committed).toContain('not proof that production answers it in that spelling');
  });
});

describe('the committed asset holds both prefixes (portal#3556)', () => {
  it('has the twin of every name, hosted and switched off', () => {
    const twin = (n: string) => (n.startsWith('hadron_') ? `amalit_${n.slice(7)}` : `hadron_${n.slice(7)}`);
    expect([...HOSTED_MCP_TOOLS].filter((n) => !HOSTED_MCP_TOOLS.has(twin(n)))).toEqual([]);
    expect([...SWITCHED_OFF_MCP_TOOLS].filter((n) => !SWITCHED_OFF_MCP_TOOLS.has(twin(n)))).toEqual([]);
    expect([...HOSTED_MCP_TOOLS].some((n) => n.startsWith('amalit_'))).toBe(true);
  });
});
