import { tick } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

/**
 * portal#3074 / #3079: one focus policy for a control that asks for a read again (Retry, Load more).
 *
 * - While the read runs the control stays MOUNTED and carries `aria-disabled="true"` (never `disabled`: the browser
 *   blurs a focused button that becomes disabled, which is the bug). A second activation does nothing.
 * - If the read fails the control is still there, and still focused.
 * - If the read succeeds and the control goes away, focus moves to the first item the read added; when it added none,
 *   to the surface's status region (given `tabindex="-1"` so it can take focus).
 * - Focus the reader moved elsewhere while the read ran is left where it is.
 *
 * A form submit (portal#3111) passes `restoreAfterFormSubmit`: kit resets focus to <body> when it applies a successful
 * action, so the control can still be there and no longer focused, and focus goes back to it. Leaving is focus that moved to another
 * element, or a COMPLETED press elsewhere (even on plain text); a touch scroll (`pointercancel`) or a drag is not. Kit's
 * reset also blurs the element the reader moved to, so it gets focus back, or the target when it is gone or disabled
 * (portal#3134). A stale `#fragment` does not take focus afterwards.
 *
 * The surface renders its control while `status === 'error' || retry.pending`, so the control is not unmounted by the
 * `loading` state the read passes through, and binds `aria-disabled={retry.ariaDisabled()}`.
 */
export class RetryFocus {
  /** The keys of the reads in flight. One instance serves several items (one key each, e.g. a node loc), so a read for one
   *  item never blocks another item's Retry. */
  private active = new SvelteSet<string>();
  /** Bumped by `invalidate()`: a read that started under an older generation no longer owns the surface. */
  private generation = 0;
  /** portal#3191: per key, how the run in flight takes a place for focus to wait in (see `hold`). */
  private holders = new Map<string, (place: HTMLElement) => void>();

  /** A read for `key` is in flight (any read when no key is given). */
  isPending(key?: string): boolean {
    return key === undefined ? this.active.size > 0 : this.active.has(key);
  }

  /** Short for `isPending()`, for the common single-item surface. */
  get pending(): boolean {
    return this.active.size > 0;
  }

  ariaDisabled(key?: string): 'true' | undefined {
    return this.isPending(key) ? 'true' : undefined;
  }

  /**
   * The surface now shows something else (a new feed, another scope). Reads still in flight stop counting as pending and
   * never move focus: what they would focus belongs to the old surface.
   */
  invalidate(): void {
    this.generation++;
    this.active.clear();
    this.holders.clear();
  }

  /**
   * portal#3191: the read has taken the control off the page, so focus waits on `place` until it answers. Only a focus
   * that fell to <body> is moved, and `place` still counts as free: the handoff after the read goes where it would have.
   * A reader who moved meanwhile keeps their place. No-op with no run in flight for `key`.
   */
  hold(place: HTMLElement | null | undefined, key = ''): void {
    if (place) this.holders.get(key)?.(place);
  }

  /**
   * Run `read` for `control`. `target` and `region` are looked up AFTER the read has rendered, so they see the new DOM.
   */
  async run(
    control: HTMLElement,
    read: () => Promise<unknown>,
    target: () => MaybePromise<HTMLElement | null | undefined>,
    region: () => MaybePromise<HTMLElement | null | undefined>,
    key = '',
    { restoreAfterFormSubmit = false }: { restoreAfterFormSubmit?: boolean } = {},
  ): Promise<void> {
    if (this.active.has(key)) return;
    const generation = this.generation;
    this.active.add(key);
    // Focus the reader sent elsewhere while the read ran is theirs: a later removal of that element must not hand it back.
    // The listener stays on through the final render (`tick()`), so focus assigned there counts too.
    let movedAway = false;
    // Where the reader went, when it was a focusable element. A completed tap on plain text is a move with no element.
    let movedTo: HTMLElement | null = null;
    // The element the address's `#fragment` named when the write began (portal#3134). Kit's reset after a successful
    // action focuses it on a timer, at a moment this code cannot pin down, so a focus landing on it is not the reader's
    // move. Following a link to a fragment during the write changes the address (`hashchange`), and that is.
    let stale: HTMLElement | null = restoreAfterFormSubmit ? fragmentTarget() : null;
    // Matched by id, not by node: a render may replace the element with another of the same id before kit's timer runs.
    const staleId = stale?.id ?? null;
    const isStale = (el: Element | null) => stale !== null && staleId !== null && el !== null && (el as HTMLElement).id === staleId;
    const onHashChange = () => { stale = null; };
    // Kit's reset comes from a timer, never from a key or a press: a focus that lands on the fragment element in the same
    // task as the reader's way onto it (Tab, or a press on it) is theirs, and counts. Other keys and presses say nothing
    // about who moved focus, so a kit timer that fires after one is still kit's.
    let inGesture = false;
    const onGesture = (e: Event) => {
      // On the element, or on its label: a label hands focus over on the click, in the same task as it.
      const onIt = (n: EventTarget | null) => {
        if (staleId === null || !(n instanceof Element)) return false;
        return n.closest(`[id="${CSS.escape(staleId)}"]`) !== null || n.closest('label')?.control?.id === staleId;
      };
      const toward = e.type === 'keydown' ? (e as KeyboardEvent).key === 'Tab' : onIt(e.target);
      if (!toward) return;
      inGesture = true;
      setTimeout(() => { inGesture = false; }, 0);
    };
    // Bumped whenever the reader's position changes, so a handoff waiting on a lookup can tell it has been overtaken.
    let intent = 0;
    // portal#3191: where `hold` parked focus, while the reader has not moved since. `holding` marks our own focus call.
    let held: HTMLElement | null = null;
    let holding = false;
    const free = () => {
      const at = document.activeElement;
      return !at || at === document.body || at === held || isStale(at);
    };
    // Coming back to the control ends the departure: that focus is the control's again.
    const onFocusIn = (e: FocusEvent) => {
      const at = e.target as HTMLElement;
      // <body> taking focus is kit's reset after an action, never the reader's move; a read has no such reset, so there
      // an explicit move to <body> stays the reader's.
      if (at === document.body) {
        if (!restoreAfterFormSubmit) { movedAway = true; movedTo = null; intent++; }
        // portal#3191: kit's reset can come after the focus was parked. It goes straight back.
        else if (held?.isConnected && generation === this.generation) { const place = held; holding = true; place.focus({ preventScroll: true }); holding = false; }
        return;
      }
      if (holding) return;
      // The first focus change after the gesture is the reader's; a later one in the same window is kit's.
      const own = inGesture;
      inGesture = false;
      if (isStale(at) && !own) return;
      held = null;
      movedAway = at !== control;
      movedTo = movedAway ? at : null;
      intent++;
    };
    // portal#3134: only a COMPLETED press outside the control is the reader leaving. A touch scroll ends in
    // `pointercancel`, and a pointer that travelled past the slop was a drag, not a tap.
    let down: { id: number; x: number; y: number; dragged: boolean } | null = null;
    const onPointerDown = (e: PointerEvent) => { onGesture(e); down = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false }; };
    // A drag that went past the slop and came back is still a drag.
    const onPointerMove = (e: PointerEvent) => {
      if (down && down.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP) down.dragged = true;
    };
    const onPointerCancel = (e: PointerEvent) => { if (down?.id === e.pointerId) down = null; };
    const onPointerUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || start.id !== e.pointerId || start.dragged || Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP) return;
      intent++;
      if (control.contains(e.target as Node)) { movedAway = false; movedTo = null; return; }
      movedAway = true;
      if (document.activeElement !== movedTo) movedTo = null;
    };
    document.addEventListener('focusin', onFocusIn);
    if (restoreAfterFormSubmit) {
      window.addEventListener('hashchange', onHashChange);
      document.addEventListener('pointerdown', onPointerDown, true);
      document.addEventListener('keydown', onGesture, true);
      document.addEventListener('click', onGesture, true);
      document.addEventListener('pointermove', onPointerMove, true);
      document.addEventListener('pointercancel', onPointerCancel, true);
      document.addEventListener('pointerup', onPointerUp, true);
    }
    const park = (place: HTMLElement) => {
      if (movedAway || !free() || !isShown(place)) return;
      if (!place.hasAttribute('tabindex') && !isNativelyFocusable(place)) place.setAttribute('tabindex', '-1');
      holding = true;
      place.focus({ preventScroll: true });
      holding = false;
      if (document.activeElement === place) held = place;
    };
    this.holders.set(key, park);
    try {
      try {
        await read();
      } finally {
        if (generation === this.generation) this.active.delete(key);
      }
      await tick();
      // Kit's timer (0 ms) for the fragment was queued before this write settled: let it run, and decide after it.
      // Without a fragment nothing waits.
      if (stale) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (generation !== this.generation) return;
      // The reader moved on during a form write: kit's reset left <body> in their place, so put focus back on what they
      // chose; when that is gone or disabled, the heading below. A tap on plain text dismissed focus, and stays so.
      let candidates: Array<() => MaybePromise<HTMLElement | null | undefined>> = [() => (control.isConnected ? control : null), target, region];
      if (movedAway) {
        // `movedTo` is assigned by the listeners, which the compiler cannot see.
        const to = movedTo as HTMLElement | null;
        if (!restoreAfterFormSubmit || to === null || !free()) return;
        if (to.isConnected && isShown(to) && !to.matches(':disabled')) {
          to.focus({ preventScroll: true });
          if (document.activeElement === to) return;
        }
        candidates = [target, region];
      }
      // Still in the document: the read failed (or left the control), and it kept its own focus.
      if (control.isConnected && !restoreAfterFormSubmit) return;
      // Decide once, right before the handoff. Focus on <body> is eligible however Retry was activated: Safari does not
      // focus a button on a mouse click, and #3074 moves focus on success all the same. Focus anywhere else is the reader's.
      if (!free()) return;
      // A target that cannot take focus (a link in a collapsed pane) is no target: fall through to the region.
      // A target may need the surface to change first (a row scrolled into a virtual window), so it can wait; the reader's
      // focus is checked again after the wait, and nothing has moved on their behalf before then. The control itself is the
      // first candidate while it is still in the document (a form submit that kept it, portal#3111).
      const seen = intent;
      for (const find of candidates) {
        const to = await find();
        // The surface may have been replaced while the lookup waited: its target belongs to the old one. So may the
        // reader's decision (a tap elsewhere, a Tab) have been.
        if (generation !== this.generation || (movedAway && !restoreAfterFormSubmit) || intent !== seen) return;
        if (!free()) return;
        if (!to || !isShown(to)) continue;
        if (!to.hasAttribute('tabindex') && !isNativelyFocusable(to)) to.setAttribute('tabindex', '-1');
        to.focus();
        if (document.activeElement === to) return;
      }
    } finally {
      if (this.holders.get(key) === park) this.holders.delete(key);
      stale = null;
      window.removeEventListener('hashchange', onHashChange);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onGesture, true);
      document.removeEventListener('click', onGesture, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointercancel', onPointerCancel, true);
      document.removeEventListener('pointerup', onPointerUp, true);
    }
  }
}

/** Pointer travel, in CSS pixels, past which a press is a drag or a scroll and not a tap. */
const TAP_SLOP = 10;

/** The element the address's `#fragment` names, when there is one in the document. */
function fragmentTarget(): HTMLElement | null {
  const id = location.hash.slice(1);
  if (!id) return null;
  try { return document.getElementById(decodeURIComponent(id)); } catch { return document.getElementById(id); }
}

type MaybePromise<T> = T | Promise<T>;

/** Never hand focus to something the reader cannot see. jsdom has no layout, so it reports everything shown. */
export function isShown(el: HTMLElement): boolean {
  return typeof el.checkVisibility === 'function' ? el.checkVisibility() : true;
}

/** The first element matching `selector` under `root` that is shown: a collapsed pane's hidden twin is skipped. */
export function firstShown(root: ParentNode | null | undefined, selector: string): HTMLElement | null {
  return [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].find(isShown) ?? null;
}

/** The first shown match of the first selector that has one: earlier selectors take priority over document order. */
export function firstShownOf(root: ParentNode | null | undefined, selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const found = firstShown(root, selector);
    if (found) return found;
  }
  return null;
}

function isNativelyFocusable(el: HTMLElement): boolean {
  return el.matches('a[href], button, input, select, textarea, summary, [tabindex]');
}
