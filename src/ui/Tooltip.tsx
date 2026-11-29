import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * One styled tooltip for the whole app. Mount <TooltipLayer /> once, then give an element `data-tip="text"`.
 * Do not use `title`: it shows the plain browser tooltip. As a fallback, the layer also takes over `title`
 * attributes of DOM that React does not own (for example the MapLibre zoom buttons): it moves them to data-tip.
 * Add `data-tip-side="right"` for an element at the left edge (the side rail). The default is above, or below
 * when there is no room above. It shows on mouse hover and on keyboard focus. A touch screen has no hover, so a tap does not open it.
 */

const SHOW_DELAY_MS = 350;
const GAP = 10;
const EDGE = 8;
const TIP_ID = 'cw-tooltip';

type Tip = { el: Element; text: string };
type Side = 'top' | 'bottom' | 'right';
type Place = { left: number; top: number; side: Side; arrow: number };

const ARROW: Record<Side, string> = {
  top: '-bottom-[7px] -translate-x-1/2 border-r-2 border-b-2',
  bottom: '-top-[7px] -translate-x-1/2 border-t-2 border-l-2',
  right: '-left-[7px] -translate-y-1/2 border-b-2 border-l-2',
};

function tipTarget(node: EventTarget | null): Tip | null {
  if (!(node instanceof Element)) return null;
  const el = node.closest('[data-tip], [title]');
  if (!el) return null;
  const native = el.getAttribute('title');
  if (native !== null) {
    // Only for DOM outside React (see above). Source code uses data-tip, so React never sets this title again.
    el.removeAttribute('title');
    if (native) el.setAttribute('data-tip', native);
  }
  // An open popover already says what the element does.
  if (el.getAttribute('aria-expanded') === 'true') return null;
  const text = el.getAttribute('data-tip')?.trim();
  return text ? { el, text } : null;
}

export default function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const showSoon = (next: Tip, delay: number) => {
      if (next.el === current) return;
      clearTimeout(timer);
      current = next.el;
      setTip(null);
      timer = setTimeout(() => setTip(next), delay);
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const next = tipTarget(e.target);
      if (next) showSoon(next, SHOW_DELAY_MS);
      else if (current) hide();
    };
    const onOut = (e: PointerEvent) => {
      if (!current) return;
      const to = e.relatedTarget;
      if (to instanceof Node && current.contains(to)) return;
      hide();
    };
    const onFocus = (e: FocusEvent) => {
      const el = e.target;
      if (!(el instanceof Element) || !el.matches(':focus-visible')) return;
      const next = tipTarget(el);
      if (next) showSoon(next, 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // A screen reader reads the tooltip as the description of the element while it shows.
  useEffect(() => {
    if (!tip) return;
    const { el, text } = tip;
    if (el.getAttribute('aria-label') === text || el.hasAttribute('aria-describedby')) return;
    el.setAttribute('aria-describedby', TIP_ID);
    return () => el.removeAttribute('aria-describedby');
  }, [tip]);

  // Hide the tooltip when its element leaves the page (for example a route change under the pointer).
  useEffect(() => {
    if (!tip) return;
    const id = setInterval(() => {
      if (!tip.el.isConnected) setTip(null);
    }, 250);
    return () => clearInterval(id);
  }, [tip]);

  useLayoutEffect(() => {
    if (!tip || !bubble.current) {
      setPlace(null);
      return;
    }
    const r = tip.el.getBoundingClientRect();
    const b = bubble.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    if (tip.el.getAttribute('data-tip-side') === 'right' && r.right + GAP + b.width <= vw - EDGE) {
      const middle = r.top + r.height / 2;
      const top = Math.max(EDGE, Math.min(vh - EDGE - b.height, middle - b.height / 2));
      setPlace({ left: r.right + GAP, top, side: 'right', arrow: Math.max(12, Math.min(b.height - 12, middle - top)) });
      return;
    }
    const side: Side = r.top - GAP - b.height < EDGE ? 'bottom' : 'top';
    const centre = r.left + r.width / 2;
    const left = Math.max(EDGE, Math.min(vw - EDGE - b.width, centre - b.width / 2));
    const top = side === 'bottom' ? r.bottom + GAP : r.top - GAP - b.height;
    setPlace({ left, top, side, arrow: Math.max(12, Math.min(b.width - 12, centre - left)) });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={bubble}
      id={TIP_ID}
      role="tooltip"
      className={`pointer-events-none fixed z-[1000] max-w-[16rem] rounded-2xl border-2 border-ink bg-white px-3 py-1.5 text-center text-sm font-bold text-ink shadow-sticker-sm ${place ? 'animate-pop' : ''}`}
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      <span
        aria-hidden
        className={`absolute h-3 w-3 rotate-45 border-ink bg-white ${ARROW[place?.side ?? 'top']}`}
        style={place?.side === 'right' ? { top: place.arrow } : { left: place?.arrow ?? '50%' }}
      />
      <span className="relative block">{tip.text}</span>
    </div>,
    document.body,
  );
}
