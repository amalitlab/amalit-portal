/** Shared by the real App layout and its Chromium layout oracle (portal#2096). */
export const APP_SHELL_ROW = 'flex gap-3 px-4 py-8 sm:gap-4 sm:px-6';
export const APP_SHELL_CONTENT = 'min-w-0 flex-1';

/**
 * The aside is mounted only when menuOpen !== false; null follows the viewport.
 * The shared frame: the top bar sticks (root layout, `--nav-h` is its height) and the sidebar sticks directly under it.
 * `-mt-8` cancels the row's 2rem top padding, so the panel meets the bar with no gap (Holger, 2026-12-30) and never moves
 * when sticky engages.
 * `-ml-4 sm:-ml-6` cancels the row's left gutter, so the panel meets the window's left edge (Holger, 2026-12-30); the content
 * keeps its gutter, and a folded sidebar leaves the expand button inside it.
 */
export function appShellNavClass(menuOpen: boolean | null): string {
  return `sticky top-[var(--nav-h,3.5625rem)] -mt-8 -ml-4 sm:-ml-6 self-start w-48 shrink-0 flex-col ${menuOpen === null ? 'hidden sm:flex' : 'flex'}`;
}
