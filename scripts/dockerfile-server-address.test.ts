import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * AT0.15485: the Dockerfile takes the server address as a build input for an
 * image served against another hadron-server, WITHOUT changing the image we
 * build for our own. Docker builds the LAST stage when no --target is given, and
 * a stage's cache key is its instruction text plus its parents', so "our image
 * is unchanged" is a property of the file's shape, pinned here:
 *   - the default path keeps its Doppler build, its Doppler runtime and stays last;
 *   - the own-server path is a separate target that never touches Doppler and
 *     refuses to build without the address.
 */

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');

type Stage = { name: string | null; from: string; body: string };

function stages(src: string): Stage[] {
  const out: Stage[] = [];
  let cur: Stage | null = null;
  for (const line of src.split('\n')) {
    const m = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?\s*$/i.exec(line);
    if (m) {
      cur = { name: m[2] ?? null, from: m[1], body: '' };
      out.push(cur);
    } else if (cur && !/^\s*#/.test(line)) cur.body += `${line}\n`; // instructions only: a comment is not part of a layer
  }
  return out;
}

const all = stages(dockerfile);
const last = all[all.length - 1];
const own = all.find((s) => s.name === 'own-server');
const ownBuild = all.find((s) => s.name === 'build-own-server');

describe('the default image (no --target) is the one built today', () => {
  it('is the last stage, anonymous, with the Doppler runtime', () => {
    expect(last.name).toBeNull();
    expect(last.body).toContain('CMD ["doppler", "run", "--", "node", "build"]');
    expect(last.body).toContain('COPY --from=build /app/build ./build');
  });

  it('builds with Doppler, from the same dependency layers', () => {
    const build = all.find((s) => s.name === 'build');
    expect(build).toBeDefined();
    expect(build!.body).toContain('ARG DOPPLER_TOKEN');
    expect(build!.body).toContain('RUN doppler run -- pnpm run build');
  });

  it('does not take the server address as an argument', () => {
    expect(last.body).not.toContain('PUBLIC_SERVER_URL');
    expect(all.find((s) => s.name === 'build')!.body).not.toContain('PUBLIC_SERVER_URL');
  });
});

describe('the own-server target', () => {
  it('exists as a build stage and a runtime stage, both before the default one', () => {
    expect(ownBuild).toBeDefined();
    expect(own).toBeDefined();
    expect(all.indexOf(own!)).toBeLessThan(all.length - 1);
    expect(all.indexOf(ownBuild!)).toBeLessThan(all.length - 1);
  });

  it('takes the address as the PUBLIC_SERVER_URL build arg and refuses to build without it', () => {
    expect(ownBuild!.body).toMatch(/^ARG PUBLIC_SERVER_URL$/m);
    expect(ownBuild!.body).toMatch(/test -n "\$PUBLIC_SERVER_URL"/);
  });

  it('proves the address was baked, right after the build', () => {
    const b = ownBuild!.body;
    expect(b.indexOf('pnpm run build')).toBeGreaterThan(-1);
    expect(b.indexOf('scripts/assert-baked-server-origin.mjs')).toBeGreaterThan(b.indexOf('pnpm run build'));
  });

  it('runs no Doppler command in its two stages (the CLI sits in the shared deps layer, and the final stage has none)', () => {
    expect(ownBuild!.body.toLowerCase()).not.toContain('doppler');
    expect(own!.body.toLowerCase()).not.toContain('doppler');
  });

  it('defaults the runtime address to the one baked in, and does not run as root', () => {
    expect(own!.body).toMatch(/^ARG PUBLIC_SERVER_URL$/m);
    expect(own!.body).toMatch(/^ENV PUBLIC_SERVER_URL=\$PUBLIC_SERVER_URL$/m);
    expect(own!.body).toMatch(/^USER node$/m);
  });

  it('runs node directly and serves the same port', () => {
    expect(own!.body).toContain('CMD ["node", "build"]');
    expect(own!.body).toContain('EXPOSE 10400');
    expect(own!.body).toContain('COPY --from=build-own-server /app/build ./build');
  });
});

describe('the CI job that proves the own-server image builds', () => {
  const workflow = readFileSync(new URL('../.github/workflows/own-server-image.yml', import.meta.url), 'utf8');
  const instructions = workflow
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');

  it('builds the own-server target with a placeholder address', () => {
    expect(instructions).toContain('--target own-server --build-arg PUBLIC_SERVER_URL="$SERVER"');
    expect(instructions).toMatch(/SERVER: https:\/\/api\.example\.com/);
  });

  it('reads no secret and names no Doppler value', () => {
    expect(instructions).not.toMatch(/secrets\./);
    expect(instructions.toLowerCase()).not.toContain('doppler_token');
  });

  it('pushes nothing and logs in nowhere', () => {
    expect(instructions).not.toMatch(/docker\s+push|--push|docker\s+login|docker\/login-action|push:\s*true/);
  });

  it('runs on every pull request: a src/ change can break the build, so no path filter', () => {
    expect(instructions).not.toMatch(/^\s*paths(-ignore)?:/m);
  });

  it('judges a CSP directive by its tokens, not by a substring that a longer origin would satisfy', () => {
    expect(instructions).not.toContain("connect-src 'self' $SERVER ");
    expect(instructions).toMatch(/grep -qxF "\$SERVER"/);
  });

  it('fails loudly when the container never answers', () => {
    expect(instructions).toMatch(/did not answer/);
  });

  it('uses only example.com addresses', () => {
    const hosts = [...instructions.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]);
    for (const h of hosts) expect(h === 'example.com' || h.endsWith('.example.com') || h === '127.0.0.1').toBe(true);
  });

  it('checks the refusal without the arg, the absence of Doppler and the served CSP', () => {
    expect(instructions).toContain('built without PUBLIC_SERVER_URL');
    expect(instructions).toContain("command -v doppler");
    expect(instructions).toContain('built without PUBLIC_SERVER_URL');
    expect(instructions).toContain('build arg PUBLIC_SERVER_URL is required');
    expect(instructions).toContain('connect-src');
    expect(instructions).toContain('form-action');
  });
});
