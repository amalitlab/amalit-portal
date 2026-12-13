/** #1002 — the Approve control: a checkmark, a filled primary look, one centre line. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import ApproveRevisionButton from './ApproveRevisionButton.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});
function mountButton(props: Record<string, unknown>) {
  const m = mountComponent(ApproveRevisionButton as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target.querySelector<HTMLButtonElement>('[data-testid="approve-revision"]')!;
}

/** What the button is called: its text, less what is hidden from assistive technology. */
const nameOf = (b: HTMLElement) => {
  const copy = b.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[aria-hidden="true"], .invisible, .hidden').forEach((el) => el.remove());
  return copy.textContent!.replace(/\s+/g, ' ').trim();
};

// Tailwind v4 emerald fills the button may use, with their sRGB hex.
const EMERALD: Record<string, string> = { '600': '#059669', '700': '#047857', '800': '#065f46', '900': '#064e3b' };
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrastOnWhite = (hex: string) => 1.05 / (lum(hex) + 0.05);

describe('ApproveRevisionButton (#1002)', () => {
  it('keeps white text at WCAG AA (4.5:1) on every fill it can show: rest and hover', () => {
    const b = mountButton({ revision: 7 });
    const fills = [...b.className.matchAll(/(?:^|\s)(?:[\w-]+:)*bg-emerald-(\d{3})\b/g)].map((m) => m[1]);
    // The ratios below assume a white foreground; pin it.
    expect(b.className).toMatch(/\btext-white\b/);
    expect(fills.length).toBeGreaterThanOrEqual(2); // rest + hover
    for (const shade of fills) {
      expect(EMERALD[shade], `unknown shade ${shade}`).toBeDefined();
      expect(contrastOnWhite(EMERALD[shade])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('carries a decorative checkmark and the revision label', () => {
    const b = mountButton({ revision: 7 });
    expect(b.textContent).toContain('Approve revision 7');
    const icon = b.querySelector('svg[data-testid="approve-check"]')!;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute('aria-hidden')).toBe('true');
  });

  it('is vertically centred (inline-flex + items-center) and filled, not an outline link', () => {
    const b = mountButton({ revision: 7 });
    expect(b.className).toMatch(/\binline-flex\b/);
    expect(b.className).toMatch(/\bitems-center\b/);
    expect(b.className).toMatch(/\bbg-emerald-\d{3}\b/);
    expect(b.className).not.toMatch(/\bborder-zinc-300\b/);
  });

  // portal#3134
  it('while submitting it is aria-disabled, not disabled, and a press does not submit', () => {
    const b = mountButton({ revision: 7, submitting: true });
    expect(b.disabled).toBe(false);
    expect(b.getAttribute('aria-disabled')).toBe('true');
    const press = new MouseEvent('click', { bubbles: true, cancelable: true });
    b.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it('at rest it is neither, and a press goes through', () => {
    const b = mountButton({ revision: 7, submitting: false });
    expect(b.disabled).toBe(false);
    expect(b.getAttribute('aria-disabled')).toBeNull();
    const press = new MouseEvent('click', { bubbles: true, cancelable: true });
    b.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);
  });

  it('says "Approving..." through a status region that is always mounted', () => {
    const b = mountButton({ revision: 7, submitting: true });
    const status = b.parentElement!.querySelector('[data-testid=approve-revision-status]')!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe('Approving...');
    expect(mountButton({ revision: 7 }).parentElement!.querySelector('[data-testid=approve-revision-status]')!.textContent).toBe('');
  });

  // portal#3187: the pending state is visible, and the status region stays the only thing that announces it. A change to
  // the focused button's name would be read out a second time, so the name does not change.
  it('while submitting it visibly reads "Approving..." without changing its name', () => {
    const b = mountButton({ revision: 7, submitting: true });
    const shown = b.querySelector('[data-testid=approve-revision-pending]')!;
    expect(shown.textContent).toBe('Approving...');
    expect(shown.getAttribute('aria-hidden')).toBe('true');
    const label = b.querySelector('[data-testid=approve-revision-label]')!;
    // opacity, not `hidden`/`invisible`: those would take the text out of the accessible name.
    expect(label.classList.contains('opacity-0')).toBe(true);
    expect(label.classList.contains('invisible')).toBe(false);
    expect(label.classList.contains('hidden')).toBe(false);
    expect(label.getAttribute('aria-hidden')).toBeNull();
    expect(nameOf(b)).toBe('Approve revision 7');
  });

  it('at rest only the label shows, and the two share one cell so the button does not change width', () => {
    const rest = mountButton({ revision: 7 });
    const label = rest.querySelector('[data-testid=approve-revision-label]')!;
    expect(label.classList.contains('opacity-0')).toBe(false);
    // The pending text holds its width at rest without being seen or read.
    const held = rest.querySelector('[data-testid=approve-revision-pending]')!;
    expect(held.classList.contains('invisible')).toBe(true);
    for (const el of [label, held]) expect(el.classList.contains('col-start-1') && el.classList.contains('row-start-1')).toBe(true);
    expect(label.parentElement).toBe(held.parentElement);
    expect(label.parentElement!.classList.contains('grid')).toBe(true);
    const busy = mountButton({ revision: 7, submitting: true });
    expect(busy.querySelector('[data-testid=approve-revision-pending]')!.classList.contains('invisible')).toBe(false);
  });
});
