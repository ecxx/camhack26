import { createRoot, type Root } from 'react-dom/client';
import type { ReactNode } from 'react';

/** A DOM node that holds a React root. MapLibre owns the node's `transform`: never style the node itself per frame. */
export interface PinHost {
  el: HTMLDivElement;
  /** Render again. Does nothing when `sig` is the same as the last call. */
  update: (sig: string, node: ReactNode) => void;
  destroy: () => void;
}

export function createPinHost(className = 'size-10 cursor-pointer'): PinHost {
  const el = document.createElement('div');
  el.className = className;
  const root: Root = createRoot(el);
  let last = '';
  return {
    el,
    update(sig, node) {
      if (sig === last) return;
      last = sig;
      root.render(node);
    },
    destroy() {
      // Unmount outside of the animation frame that may still be rendering.
      setTimeout(() => root.unmount(), 0);
    },
  };
}
