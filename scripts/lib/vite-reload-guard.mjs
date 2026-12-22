// portal#2818: a Vite full reload under a mounted fixture, caught at its source.
//
// A cold `cacheDir` can discover a dependency while the harness page is already importing (an
// excluded package's own imports are not seen by the entry scan). Vite then re-optimises and
// sends the client a `full-reload`. A page served by `route.fulfill` runs no Vite client until a
// module pulls one in, so it need not navigate: it can keep running on old and new chunks at once
// and fail with an unrelated-looking error (Svelte's `lifecycle_outside_component`). A
// `framenavigated` count cannot see that. The server's own `full-reload` message can.

/** What Playwright says when a navigation destroys the context an `evaluate` was running in. */
export const NAVIGATION_FAILURE = /Execution context was destroyed|because of a navigation/i;

export class ViteReloadError extends Error {
  name = 'ViteReloadError';
}

/**
 * Record every full reload `server` sends to its client environment.
 * Call it before `server.listen()`, then `mark()` before a leg and `explain(mark, label, failure)`
 * after it, on success and on failure. Open the leg's fixture through `openFixture()` so a reload that
 * lands while the page is still being set up (portal#3582) is survived instead of failing the leg.
 *
 * @param {import('vite').ViteDevServer} server
 */
export function watchViteReloads(server) {
  const hot = server.environments.client.hot;
  const send = hot.send;
  let reloads = 0;
  // Reloads that `openFixture` saw break an open and then repeated it: not the leg's to answer for.
  let absorbed = 0;
  hot.send = function (...args) {
    if (args[0]?.type === 'full-reload') reloads += 1;
    return send.apply(this, args);
  };
  return {
    mark: () => reloads - absorbed,
    /**
     * Run `open`, the step that creates and mounts a leg's fixture page. A reload while it runs can
     * destroy the page's context under an `evaluate`, or leave the page on old and new chunks even when
     * `open` returns: either way what it opened proves nothing. So the page is dropped (`discard`, by
     * default its `close()`) and `open` runs again, on the optimizer's settled cache, up to `attempts`
     * times. Only the open is repeated: an assertion made after it still fails on a reload, through
     * `explain`, and a failure with no reload beside it is thrown as it came, from a single run.
     * `open` must close what it created when it throws.
     *
     * Precondition: no other page of the leg is live while `open` runs. Vite sends a full reload to every
     * connected client, so a page opened earlier and still being asserted on would be reloaded too, and this
     * step would not blame the leg for it. Close the earlier page first (the install-grant report does).
     *
     * @template T
     * @param {() => Promise<T>} open
     * @param {{ label?: string, attempts?: number, discard?: (value: T) => unknown }} [options]
     * @returns {Promise<T>}
     */
    async openFixture(open, { label = 'open', attempts = 3, discard = (value) => /** @type {any} */ (value)?.close?.() } = {}) {
      if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError(`${label}: attempts must be a whole number, 1 or more; got ${attempts}`);
      let reloadsSeen = false;
      for (let attempt = 1; ; attempt += 1) {
        const before = reloads;
        let value;
        let failure;
        let failed = false;
        try {
          value = await open();
        } catch (error) {
          failed = true;
          failure = error;
        }
        const count = reloads - before;
        if (count > 0) reloadsSeen = true;
        // CI's failures on main (portal#3582) show a page that navigated with no full-reload counted here: a
        // destroyed context under the open is that navigation itself, whatever Vite did or did not send.
        const navigated = failed && NAVIGATION_FAILURE.test(String(/** @type {any} */ (failure)?.message));
        if (count === 0 && !navigated) {
          if (failed) throw failure;
          return value;
        }
        if (!failed) await Promise.resolve().then(() => discard(value)).catch(() => {});
        if (attempt >= attempts) {
          const advice = reloadsSeen
            ? 'The usual cause is a dependency re-optimisation that never settles: find the "[vite] new dependencies optimized: …" ' +
              "line above and add that dependency to the script's optimizeDeps.include."
            : 'Vite sent no full reload, so the page navigated by itself: look for app or fixture code that navigates while it mounts.';
          throw new ViteReloadError(
            `${label}: the page reloaded or navigated during each of ${attempts} attempts to open the fixture. ${advice}`,
            failed ? { cause: failure } : undefined,
          );
        }
        absorbed += count;
        // A retry that says nothing cannot be counted: how often it fires is what tells a flaky cache from a fixed one.
        console.warn(`${label}: attempt ${attempt} of ${attempts} was reloaded or navigated (${count} full reload(s) counted); opening the fixture again${failed ? `: ${String(/** @type {any} */ (failure)?.message).split('\n')[0]}` : ''}`);
      }
    },
    /**
     * What the leg should throw. With no reload since `mark`, `failure` unchanged (`undefined` for a
     * leg that passed). With one, a `ViteReloadError` naming it, with `failure` kept as its cause:
     * whatever else went wrong under a reload is its symptom.
     */
    explain(mark, label, failure) {
      const count = reloads - absorbed - mark;
      if (failure instanceof ViteReloadError) return failure;
      if (count === 0) {
        // portal#3591: a page that navigated under an assertion with no full reload counted still ends the leg's proof.
        if (!NAVIGATION_FAILURE.test(String(/** @type {any} */ (failure)?.message))) return failure;
        return new ViteReloadError(
          `${label}: the page navigated under the mounted fixture, though Vite sent no full reload, so this leg proves nothing. ` +
            'Look for app or fixture code that navigates while the leg runs.',
          { cause: failure },
        );
      }
      return new ViteReloadError(
        `${label}: Vite sent ${count} full reload(s) under the mounted fixture, so this leg proves nothing. ` +
          'The usual cause is a late dependency re-optimisation: find the "[vite] new dependencies optimized: …" ' +
          "line above and add that dependency to the script's optimizeDeps.include.",
        failure === undefined ? undefined : { cause: failure },
      );
    },
  };
}
