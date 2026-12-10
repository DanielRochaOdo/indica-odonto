import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export function useAutoHideToolbar() {
  const toolbarRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLElement>(null);
  const hiddenRef = useRef(false);
  const ignoreScrollUntil = useRef(0);
  const restoreFocus = useRef(false);
  const [hidden, setHidden] = useState(false);

  const updateHidden = useCallback((next: boolean) => {
    if (hiddenRef.current === next) return;
    if (next && toolbarRef.current?.contains(document.activeElement)) return;
    hiddenRef.current = next;
    // Resizing the table can clamp scrollTop near its end. That is not an upward gesture.
    ignoreScrollUntil.current = performance.now() + 250;
    setHidden(next);
  }, []);

  const show = useCallback(() => {
    restoreFocus.current = true;
    updateHidden(false);
  }, [updateHidden]);

  useLayoutEffect(() => {
    if (hidden || !restoreFocus.current) return;
    restoreFocus.current = false;
    toolbarRef.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [hidden]);

  useEffect(() => {
    let pageTop = window.scrollY;
    let tableTop = scrollRef.current?.scrollTop ?? 0;

    const onScroll = (event: Event) => {
      let delta: number;
      let top: number;
      if (event.target === document) {
        top = window.scrollY;
        delta = top - pageTop;
        pageTop = top;
      } else if (scrollRef.current && event.target === scrollRef.current) {
        top = scrollRef.current.scrollTop;
        delta = top - tableTop;
        tableTop = top;
      } else {
        return;
      }
      if (performance.now() < ignoreScrollUntil.current) return;
      if (Math.abs(delta) >= 4) updateHidden(delta > 0 && top > 8);
    };

    const onWheel = (event: WheelEvent) => {
      if (!(event.target instanceof Node) || !scrollRef.current?.contains(event.target)) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || Math.abs(event.deltaY) < 4) return;
      if (
        document.activeElement instanceof HTMLElement &&
        toolbarRef.current?.contains(document.activeElement)
      ) {
        document.activeElement.blur();
      }
      updateHidden(event.deltaY > 0);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.target instanceof HTMLElement) || !scrollRef.current?.contains(event.target))
        return;
      if (event.target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (["ArrowDown", "PageDown", "End"].includes(event.key)) updateHidden(true);
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) updateHidden(false);
    };

    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [updateHidden]);

  return { toolbarRef, scrollRef, hidden, show };
}
