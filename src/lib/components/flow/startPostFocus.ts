/**
 * portal#3433, #3449, #3471: where focus belongs once the start-condition post is over.
 *
 * Kit's `applyAction` drops focus to <body> when a result is applied, and a confirmed Clear unmounts the button that
 * held it. So the panel notes, at submit, what the reader pressed and where focus sat, follows them while the post
 * is in flight, and hands focus back afterwards. All of that state lives here, behind one `end()`, so every way a post
 * can finish (a result, an error, a refused result of any kind) clears it the same way.
 */
export type StartPostIntent = 'save' | 'clear';

/** What `end()` hands back: the state of the post that just finished. */
export interface StartPostSnapshot {
  /** The element that held the reader's focus (null when none was known). */
  focus: HTMLElement | null;
  /** Whether that element sat inside the start form. */
  focusInForm: boolean;
  /** What was submitted, not which button holds focus now. */
  intent: StartPostIntent;
}

export interface StartPostFocus {
  readonly pending: boolean;
  begin(form: HTMLFormElement, submitter: unknown, active: Element | null): void;
  noteFocus(target: EventTarget | null): void;
  /** Clear the post's state and return it; null when no post was pending. Safe to call from any exit path. */
  end(): StartPostSnapshot | null;
}

export function createStartPostFocus(): StartPostFocus {
  let pending = false;
  let form: HTMLFormElement | null = null;
  let focus: HTMLElement | null = null;
  let focusInForm = false;
  let intent: StartPostIntent = 'save';
  return {
    get pending() { return pending; },
    begin(formElement, submitter, active) {
      pending = true;
      form = formElement;
      intent = submitter instanceof HTMLElement && submitter.dataset.startIntent === 'clear' ? 'clear' : 'save';
      focus = active instanceof HTMLElement && formElement.contains(active) ? active : null;
      focusInForm = focus !== null;
    },
    noteFocus(target) {
      if (!pending || !(target instanceof HTMLElement) || target === document.body) return;
      focus = target;
      focusInForm = form?.contains(target) ?? false;
    },
    end() {
      if (!pending) return null;
      const out = { focus, focusInForm, intent };
      pending = false;
      form = null;
      focus = null;
      focusInForm = false;
      intent = 'save';
      return out;
    },
  };
}
