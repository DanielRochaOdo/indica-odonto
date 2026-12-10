import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAutoHideToolbar } from "@/hooks/use-auto-hide-toolbar";

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
});

function setup() {
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const hook = renderHook(() => useAutoHideToolbar());
  const toolbar = document.createElement("header");
  const table = document.createElement("section");
  hook.result.current.toolbarRef.current = toolbar;
  hook.result.current.scrollRef.current = table;
  document.body.append(toolbar, table);
  return {
    ...hook,
    toolbar,
    table,
    advance: () => {
      now += 300;
    },
  };
}

describe("Auto-hiding the dashboard toolbar", () => {
  it("hides on downward table scrolling and returns on upward scrolling", () => {
    const { result, table, advance } = setup();
    fireEvent.scroll(table, { target: { scrollTop: 120 } });
    expect(result.current.hidden).toBe(true);
    advance();
    fireEvent.scroll(table, { target: { scrollTop: 60 } });
    expect(result.current.hidden).toBe(false);
  });

  it("responds to page scrolling as well as the table", () => {
    const { result, advance } = setup();
    Object.defineProperty(window, "scrollY", { configurable: true, value: 120 });
    fireEvent.scroll(document);
    expect(result.current.hidden).toBe(true);
    advance();
    Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
    fireEvent.scroll(document);
    expect(result.current.hidden).toBe(false);
  });

  it("ignores horizontal gestures and unrelated scroll containers", () => {
    const { result, table } = setup();
    fireEvent.wheel(table, { deltaX: 100, deltaY: 1 });
    fireEvent.scroll(table, { target: { scrollLeft: 100 } });
    const popover = document.createElement("div");
    document.body.append(popover);
    fireEvent.scroll(popover, { target: { scrollTop: 100 } });
    expect(result.current.hidden).toBe(false);
  });

  it("does not reopen when growing the table clamps its scroll position", () => {
    const { result, table } = setup();
    fireEvent.scroll(table, { target: { scrollTop: 1000 } });
    fireEvent.scroll(table, { target: { scrollTop: 950 } });
    expect(result.current.hidden).toBe(true);
    // An explicit upward gesture must work immediately, including at the table edge.
    fireEvent.wheel(table, { deltaY: -50 });
    expect(result.current.hidden).toBe(false);
  });

  it("supports keyboard scrolling without hiding while editing a value", () => {
    const { result, table } = setup();
    fireEvent.keyDown(table, { key: "PageDown" });
    expect(result.current.hidden).toBe(true);
    fireEvent.keyDown(table, { key: "Home" });
    expect(result.current.hidden).toBe(false);
    const input = document.createElement("input");
    table.append(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(result.current.hidden).toBe(false);
  });

  it("keeps focused toolbar controls accessible and allows manual recovery", () => {
    const { result, table, toolbar } = setup();
    const filter = document.createElement("button");
    toolbar.append(filter);
    filter.focus();
    fireEvent.scroll(table, { target: { scrollTop: 120 } });
    expect(result.current.hidden).toBe(false);
    fireEvent.wheel(table, { deltaY: 100 });
    expect(result.current.hidden).toBe(true);
    act(() => result.current.show());
    expect(result.current.hidden).toBe(false);
    expect(document.activeElement).toBe(filter);
  });
});
