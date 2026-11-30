'use client';

import { useEffect } from 'react';

/** Moves focus to the element with this id and scrolls it into view once, when this component mounts. Renders nothing. */
export function FocusOnMount({ targetId }: { readonly targetId: string }) {
  useEffect(() => {
    const element = document.getElementById(targetId);
    if (element === null) {
      return;
    }
    // behavior 'auto' leaves the motion to the browser, so a reduced-motion preference is respected.
    // jsdom and older engines may lack scrollIntoView; focus still moves.
    if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
    element.focus({ preventScroll: true });
  }, [targetId]);
  return null;
}
