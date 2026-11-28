import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

const LATEST_THRESHOLD = 24;

function isNearLatest(viewport: HTMLDivElement): boolean {
  return viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= LATEST_THRESHOLD;
}

// Follows Prompt Kit's ChatContainer and ScrollButton interaction. The dock's own scroll area
// moves, and new replies only follow the reader when they are already near the latest message.
export function useRaptorTranscript(
  open: boolean,
  viewportRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
) {
  const following = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const readPosition = useCallback((viewport: HTMLDivElement) => {
    if (viewport.clientHeight === 0) return;
    following.current = isNearLatest(viewport);
    setShowJump(!following.current);
  }, []);

  function followLatest(moveFocus = false) {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    following.current = true;
    viewport.scrollTop = viewport.scrollHeight;
    setShowJump(false);
    if (moveFocus) viewport.focus({ preventScroll: true });
  }

  function followNextMessage() {
    following.current = true;
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!open || viewport === null || content === null || typeof ResizeObserver !== "function")
      return;

    const observer = new ResizeObserver(() => {
      if (viewport.clientHeight === 0) return;
      if (following.current) viewport.scrollTop = viewport.scrollHeight;
      readPosition(viewport);
    });
    observer.observe(viewport);
    observer.observe(content);
    return () => observer.disconnect();
  }, [open, readPosition, viewportRef, contentRef]);

  return { showJump, readPosition, followLatest, followNextMessage };
}
