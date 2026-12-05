import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMenuCloseNavigation } from "./useMenuCloseNavigation";

let frames: Map<number, FrameRequestCallback>;
beforeEach(() => {
  frames = new Map();
  let nextId = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.set(++nextId, callback);
    return nextId;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function paint() {
  const callbacks = [...frames.values()];
  frames.clear();
  act(() => { callbacks.forEach((callback) => callback(0)); });
}

it("waits for menu teardown and its next frame without taking focus itself", () => {
  const navigate = vi.fn();
  const { result } = renderHook(() => useMenuCloseNavigation(navigate));
  expect(result.current.navigateAfterMenuClose()).toBe(false);
  act(() => result.current.queueNavigation("summary"));
  expect(navigate).not.toHaveBeenCalled();
  expect(frames.size).toBe(0);
  act(() => { expect(result.current.navigateAfterMenuClose()).toBe(true); });
  expect(navigate).not.toHaveBeenCalled();
  expect(result.current.navigateAfterMenuClose()).toBe(false);
  paint();
  expect(navigate).toHaveBeenCalledExactlyOnceWith("summary");
});

it("keeps only the latest selection and cancels a superseded frame", () => {
  const navigate = vi.fn();
  const { result } = renderHook(() => useMenuCloseNavigation(navigate));
  act(() => {
    result.current.queueNavigation("summary");
    result.current.navigateAfterMenuClose();
    result.current.queueNavigation("quality");
  });
  paint();
  expect(navigate).not.toHaveBeenCalled();
  act(() => { result.current.navigateAfterMenuClose(); });
  paint();
  expect(navigate).toHaveBeenCalledExactlyOnceWith("quality");
});

it("does not navigate after unmount", () => {
  const navigate = vi.fn();
  const { result, unmount } = renderHook(() => useMenuCloseNavigation(navigate));
  act(() => {
    result.current.queueNavigation("summary");
    result.current.navigateAfterMenuClose();
  });
  unmount();
  paint();
  expect(navigate).not.toHaveBeenCalled();
  expect(frames.size).toBe(0);
});

it("uses the current navigation callback when the frame executes", () => {
  const first = vi.fn(), latest = vi.fn();
  const { result, rerender } = renderHook(
    ({ navigate }) => useMenuCloseNavigation(navigate),
    { initialProps: { navigate: first } },
  );
  act(() => {
    result.current.queueNavigation("summary");
    result.current.navigateAfterMenuClose();
  });
  rerender({ navigate: latest });
  paint();
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledExactlyOnceWith("summary");
});
