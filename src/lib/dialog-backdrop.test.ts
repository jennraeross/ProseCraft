import { afterEach, describe, expect, it, vi } from "vitest";
import { closeOnBackdrop } from "./dialog-backdrop";

function createDialogFixture() {
  const dialog = document.createElement("dialog");
  const inner = document.createElement("div");
  const input = document.createElement("input");
  inner.appendChild(input);
  dialog.appendChild(inner);
  document.body.appendChild(dialog);

  const closeSpy = vi.fn();
  dialog.close = closeSpy;

  return { dialog, inner, input, closeSpy };
}

function dispatchMouse(target: EventTarget, type: "mousedown" | "click") {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
}

function dispatchPointerDown(target: EventTarget) {
  const EventCtor = typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
  target.dispatchEvent(new EventCtor("pointerdown", { bubbles: true, cancelable: true }));
}

describe("closeOnBackdrop", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("does not close when mousedown starts inside and click lands on the dialog backdrop", () => {
    const { dialog, input, closeSpy } = createDialogFixture();
    const action = closeOnBackdrop(dialog);

    dispatchMouse(input, "mousedown");
    dispatchMouse(dialog, "click");

    expect(closeSpy).not.toHaveBeenCalled();
    action.destroy();
  });

  it("does not close when pointerdown starts inside and click lands on the dialog backdrop", () => {
    const { dialog, input, closeSpy } = createDialogFixture();
    const action = closeOnBackdrop(dialog);

    dispatchPointerDown(input);
    dispatchMouse(dialog, "click");

    expect(closeSpy).not.toHaveBeenCalled();
    action.destroy();
  });

  it("closes when both mousedown and click target the dialog itself", () => {
    const { dialog, closeSpy } = createDialogFixture();
    const action = closeOnBackdrop(dialog);

    dispatchMouse(dialog, "mousedown");
    dispatchMouse(dialog, "click");

    expect(closeSpy).toHaveBeenCalledTimes(1);
    action.destroy();
  });

  it("closes when both pointerdown and click target the dialog itself", () => {
    const { dialog, closeSpy } = createDialogFixture();
    const action = closeOnBackdrop(dialog);

    dispatchPointerDown(dialog);
    dispatchMouse(dialog, "click");

    expect(closeSpy).toHaveBeenCalledTimes(1);
    action.destroy();
  });

  it("does not close on a click without a preceding backdrop press", () => {
    const { dialog, closeSpy } = createDialogFixture();
    const action = closeOnBackdrop(dialog);

    dispatchMouse(dialog, "click");

    expect(closeSpy).not.toHaveBeenCalled();
    action.destroy();
  });

  it("respects enabled option updates and custom onClose callbacks", () => {
    const { dialog, closeSpy } = createDialogFixture();
    const onClose = vi.fn();
    const action = closeOnBackdrop(dialog, { enabled: false, onClose });

    dispatchMouse(dialog, "mousedown");
    dispatchMouse(dialog, "click");
    expect(onClose).not.toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();

    action.update({ enabled: true, onClose });
    dispatchMouse(dialog, "mousedown");
    dispatchMouse(dialog, "click");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(closeSpy).not.toHaveBeenCalled();

    action.destroy();
  });

  it("works on non-dialog backdrop wrappers when onClose is provided", () => {
    const layer = document.createElement("div");
    const panel = document.createElement("div");
    layer.appendChild(panel);
    document.body.appendChild(layer);

    const onClose = vi.fn();
    const action = closeOnBackdrop(layer, { onClose });

    dispatchMouse(panel, "mousedown");
    dispatchMouse(layer, "click");
    expect(onClose).not.toHaveBeenCalled();

    dispatchMouse(layer, "mousedown");
    dispatchMouse(layer, "click");
    expect(onClose).toHaveBeenCalledTimes(1);

    action.destroy();
  });
});
