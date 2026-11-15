/** Options for {@link closeOnBackdrop}. */
export interface CloseOnBackdropOptions {
  /** When false, backdrop clicks do not close the element (e.g. while an operation is busy). Defaults to true. */
  enabled?: boolean;
  /** Custom close callback; defaults to calling `close()` on an `HTMLDialogElement`. */
  onClose?: () => void;
}

/**
 * Svelte action that closes a modal `<dialog>` (or backdrop wrapper) only when
 * both the press start (`pointerdown` / `mousedown`) and the `click` target
 * are the element itself. This prevents dragging a text selection out onto the
 * backdrop from closing the dialog on mouseup.
 */
export function closeOnBackdrop(node: HTMLElement, options?: CloseOnBackdropOptions) {
  let currentOptions = options;
  let pressedOnBackdrop = false;

  function isEnabled(): boolean {
    return currentOptions?.enabled ?? true;
  }

  function closeElement(): void {
    if (currentOptions?.onClose) {
      currentOptions.onClose();
      return;
    }
    if (node instanceof HTMLDialogElement) {
      node.close();
    }
  }

  function handlePressStart(event: Event): void {
    pressedOnBackdrop = isEnabled() && event.target === node;
  }

  function resetPress(): void {
    pressedOnBackdrop = false;
  }

  function handleClick(event: MouseEvent): void {
    const shouldClose = pressedOnBackdrop && isEnabled() && event.target === node;
    pressedOnBackdrop = false;
    if (shouldClose) {
      closeElement();
    }
  }

  node.addEventListener("pointerdown", handlePressStart);
  node.addEventListener("mousedown", handlePressStart);
  node.addEventListener("pointercancel", resetPress);
  node.addEventListener("click", handleClick);

  return {
    update(nextOptions?: CloseOnBackdropOptions) {
      currentOptions = nextOptions;
      if (!isEnabled()) {
        pressedOnBackdrop = false;
      }
    },
    destroy() {
      node.removeEventListener("pointerdown", handlePressStart);
      node.removeEventListener("mousedown", handlePressStart);
      node.removeEventListener("pointercancel", resetPress);
      node.removeEventListener("click", handleClick);
    }
  };
}
