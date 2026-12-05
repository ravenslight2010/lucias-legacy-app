import { useEffect, type RefObject } from "react";

/** Mount with the dialog, not its parent: a deferred dialog can commit later. */
export function useContainedDialogFocus(dialogRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusables = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [tabindex]',
    )).filter((element) =>
      element.tabIndex >= 0
      && !element.matches(":disabled")
      && !element.closest('[aria-hidden="true"], [inert], [hidden]')
      && element.getClientRects().length > 0
      && window.getComputedStyle(element).visibility !== "hidden",
    );
    (focusables()[0] ?? dialog).focus();
    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const active = document.activeElement;
      const activeDialog = active instanceof Element
        ? active.closest<HTMLElement>('[role="dialog"][aria-modal="true"]')
        : null;
      if (activeDialog && activeDialog !== dialog) return;
      const controls = focusables();
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (!dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const keepFocusInside = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || dialog.contains(target)) return;
      const targetDialog = target.closest<HTMLElement>('[role="dialog"][aria-modal="true"]');
      const targetPopup = target.closest(
        '[role="menu"], [role="listbox"], [role="tree"], [role="grid"], [data-radix-popper-content-wrapper]',
      );
      if ((targetDialog && targetDialog !== dialog) || targetPopup) return;
      (focusables()[0] ?? dialog).focus();
    };
    document.addEventListener("keydown", trapTab, true);
    document.addEventListener("focusin", keepFocusInside, true);
    return () => {
      document.removeEventListener("keydown", trapTab, true);
      document.removeEventListener("focusin", keepFocusInside, true);
    };
  }, [dialogRef]);
}
