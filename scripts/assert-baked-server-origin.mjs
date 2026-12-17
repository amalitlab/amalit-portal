#!/usr/bin/env node
/**
 * AT0.15485 — prove, right after `vite build`, that the build carries the
 * server origin it was asked for.
 *
 * svelte.config.js bakes `new URL(PUBLIC_SERVER_URL).origin` into the CSP
 * `connect-src` at build time (the browser's one cross-origin call, the sign-in
 * POST, goes to that origin). An image built for another hadron-server takes the
 * address as a build arg; if it did not reach the build, the image would be a
 * portal whose browser cannot reach its own server, and nothing at build time
 * would say so. The Dockerfile runs this after the build and fails the image.
 *
 * Usage: PUBLIC_SERVER_URL=<origin> node scripts/assert-baked-server-origin.mjs [build/server]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Every `.js` file under `dir` (source maps repeat the text and prove nothing). */
function jsFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** The quoted entries of every `"connect-src": [ ... ]` directive in `text`. */
function connectSrcEntries(text) {
  const entries = [];
  for (const m of text.matchAll(/"connect-src"\s*:\s*\[([^\]]*)\]/g)) {
    for (const s of m[1].matchAll(/"([^"]*)"/g)) entries.push(s[1]);
  }
  return entries;
}

/**
 * @param {string | undefined} serverUrl the PUBLIC_SERVER_URL the build was given
 * @param {string} serverBuildDir adapter-node's `build/server`
 * @returns {string | null} what is wrong, or null when the origin is baked in
 */
export function bakedServerOriginProblem(serverUrl, serverBuildDir) {
  if (!serverUrl) return 'PUBLIC_SERVER_URL is not set, so there is no server origin to check for.';
  let origin;
  try {
    origin = new URL(serverUrl).origin;
  } catch {
    return `PUBLIC_SERVER_URL is not a URL: ${JSON.stringify(serverUrl)}.`;
  }
  if (origin === 'null') return `PUBLIC_SERVER_URL has no origin (use https://host): ${JSON.stringify(serverUrl)}.`;
  if (!existsSync(serverBuildDir)) return `no build output at ${serverBuildDir}: did the build run?`;
  for (const file of jsFiles(serverBuildDir)) {
    if (connectSrcEntries(readFileSync(file, 'utf8')).includes(origin)) return null;
  }
  return `the build's CSP connect-src does not carry ${origin}: the address did not reach svelte.config.js.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'build/server';
  const problem = bakedServerOriginProblem(process.env.PUBLIC_SERVER_URL, dir);
  if (problem) {
    console.error(`assert-baked-server-origin: ${problem}`);
    process.exit(1);
  }
  console.log(`assert-baked-server-origin: ${new URL(process.env.PUBLIC_SERVER_URL).origin} is an entry of the CSP connect-src in ${dir}`);
}
