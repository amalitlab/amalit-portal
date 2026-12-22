import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { chromiumControlsGate } from './chromium-controls-gate.mjs';

// portal#3114. CI's browser group sets REQUIRE_CHROMIUM_CONTROLS=1, so a missing browser fails there
// by name instead of skipping; the unit-test job installs none and skips.
const gate = chromiumControlsGate({
  required: process.env.REQUIRE_CHROMIUM_CONTROLS === '1',
  executablePath: () => chromium.executablePath(),
  exists: existsSync,
});
if (gate.mode === 'fail') {
  it('Chromium is available for the required native controls', () => {
    throw new Error(gate.reason);
  });
}

/** Run the real entrypoint with one control preloaded. */
function run(control: string, { passes = false } = {}) {
  const r = spawnSync(
    'node',
    ['--import', './scripts/lib/install-grant-report-control.mjs', 'scripts/test-install-grant-report-layout.mjs'],
    { env: { ...process.env, REPORT_CONTROL: control }, encoding: 'utf8', timeout: 150_000 },
  );
  expect(r.error, 'entrypoint must complete, not time out or fail to spawn').toBeUndefined();
  const output = `${r.stdout}\n${r.stderr}`;
  expect(output).toContain(`CONTROL ACTIVE: ${control}`);
  if (passes) expect(r.status, output).toBe(0);
  else expect(r.status).not.toBe(0);
  return output;
}

describe.skipIf(gate.mode !== 'run')('install grant report layout failure controls (#3114)', { timeout: 180_000 }, () => {
  // portal#3582: a reload while the fixture opens is survived: the open runs again and the check passes.
  it('survives a Vite full reload while the fixture opens', () => {
    const output = run('vite-reload-open', { passes: true });
    expect(output).toContain('Grant report layout passes at 390px and 1280px, light and dark');
    expect(output).toContain('opening the fixture again');
    expect(output).not.toContain('ViteReloadError');
  });

  it('survives a navigation while the fixture opens that Vite never reported', () => {
    const output = run('navigate-open', { passes: true });
    expect(output).toContain('Grant report layout passes at 390px and 1280px, light and dark');
    expect(output).not.toContain('ViteReloadError');
    expect(output).toContain('opening the fixture again');
  });

  it('names a Vite full reload under an assertion, after the open, not the page.evaluate error it causes', () => {
    const output = run('vite-reload');
    expect(output).toContain('ViteReloadError: 390px light: Vite sent 1 full reload(s) under the mounted fixture');
    expect(output).not.toMatch(/^page\.evaluate: /m);
  });

  it('fails a broken layout with its own message', () => {
    const output = run('page-overflow');
    expect(output).toContain('390px light: page overflow (short)');
    expect(output).not.toContain('ViteReloadError');
  });
});
