import type { CSSProperties } from 'react';

/**
 * Monochrome line icons. Stroke only, `currentColor`, transparent fill.
 * 24 × 24 grid, 2 px stroke, round caps. Use these instead of emoji in the UI chrome.
 */
const PATHS = {
  // actions
  send: 'M22 2 11 13 M22 2l-7 20-4-9-9-4z',
  pen: 'M4 20l4-1L19 8l-3-3L5 16z M14 7l3 3',
  search: 'M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12z M20 20l-4.5-4.5',
  siren: 'M4 18h16v3H4z M7 18v-5a5 5 0 0 1 10 0v5 M12 2v2 M4.2 5.2l1.4 1.4 M19.8 5.2l-1.4 1.4 M12 11v4',
  replay: 'M3 12a9 9 0 1 0 2.6-6.4 M3 3v5h5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
  plus: 'M12 5v14 M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7',
  checks: 'M1.5 12.5 6 17l9.5-10 M11 16.5l.5.5L21 7',
  close: 'M6 6l12 12 M18 6 6 18',
  // navigation
  envelope: 'M3 6h18v12H3z M3 7l9 6 9-6',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',
  home: 'M3 11l9-7 9 7 M5 9.5V20h14V9.5 M10 20v-5h4v5',
  palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z M7.5 11h.01 M10 7h.01 M15 7.5h.01',
  chat: 'M4 5h16v11H9l-5 4z',
  film: 'M4 4h16v16H4z M8 4v16 M16 4v16 M4 9h4 M4 15h4 M16 9h4 M16 15h4',
  // status
  bird: 'M14.5 8.5a2.6 2.6 0 1 1 4.9 1.2L22 10.5l-2.7.5C18.8 15 15.5 18 10.5 18H6l-4 2 1.6-3.6C3 13 6 10.5 10.5 10.5c1.8 0 3.2-.6 4-2z M8.5 13.5c2.2 0 4.2.6 5.7 2',
  hourglass: 'M7 3h10 M7 21h10 M8 3v3l4 6-4 6v3 M16 3v3l-4 6 4 6v3',
  hawk: 'M12 5.5c1 0 1.6.9 1.6 2L22 6l-4.5 4.5h2.3l-5 3.3-1 5.2-1.8-2-1.8 2-1-5.2-5-3.3h2.3L2 6l8.4 1.5c0-1.1.6-2 1.6-2z',
  target: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z M12 1v4 M12 19v4 M1 12h4 M19 12h4',
  swap: 'M4 8h14l-3-3 M20 16H6l3 3',
  window: 'M4 3h16v18H4z M12 3v18 M4 12h16',
  return: 'M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3',
  bread: 'M5 11a3.5 3.5 0 0 1 2-7h10a3.5 3.5 0 0 1 2 7v9H5z M9 10l2-2 M13 10l2-2',
  bandage: 'M3.5 14.5l11-11a3.5 3.5 0 0 1 5 5l-11 11a3.5 3.5 0 0 1-5-5z M10 12h.01 M12 10h.01 M12 14h.01 M14 12h.01',
  users: 'M9 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z M2 20c0-4 3-6 7-6s7 2 7 6 M17 6.5a2.5 2.5 0 1 1 0 5 M18 14c2.5.3 4 2.2 4 5',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  question: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 1-1 1.7 M12 17h.01',
  warning: 'M12 3l10 18H2z M12 10v5 M12 18h.01',
  // flight events
  wind: 'M3 8h11a3 3 0 1 0-3-3 M3 12h16a3 3 0 1 1-3 3 M3 16h7',
  drop: 'M12 3c3 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-6.5 6-11z',
  rain: 'M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.5 1 3.5 3.5 0 0 1 0 7z M9 18l-1 3 M13 18l-1 3 M17 18l-1 3',
  pastry: 'M3 14c2 4 16 4 18 0-2-6-16-6-18 0z M9 9.6v7.6 M15 9.6v7.6',
  turbine: 'M12 11v10 M9 21h6 M12 11V3 M12 11l7 4 M12 11l-7 4',
  building: 'M5 21V4h9v17 M14 9h5v12 M3 21h18 M8 8h3 M8 12h3 M8 16h3',
  mountain: 'M2 20l7-11 4 6 3-4 6 9z',
  anchor: 'M12 3a2 2 0 1 0 0 4a2 2 0 1 0 0-4z M12 7v14 M5 13a7 7 0 0 0 14 0 M8 11h8',
  zzz: 'M4 6h5l-5 6h5 M12 10h4l-4 5h4 M18 3h3l-3 4h3',
  wave: 'M2 10c2-2 4-2 6 0s4 2 6 0 4-2 6 0 M2 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  pin: 'M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z M12 6.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
  // payload
  feather: 'M20 4c-8 0-14 6-14 14l-2 2 M20 4c0 8-6 14-14 14 M8 16l7-7',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  weight: 'M8 8a4 4 0 0 1 8 0 M6 10h12l2 10H4z',
  // loft
  grain: 'M12 21V8 M12 8c-3 0-4-2-4-4 3 0 4 2 4 4z M12 8c3 0 4-2 4-4-3 0-4 2-4 4z M12 13c-3 0-4-2-4-4 3 0 4 2 4 4z M12 13c3 0 4-2 4-4-3 0-4 2-4 4z M12 18c-3 0-4-2-4-4 3 0 4 2 4 4z M12 18c3 0 4-2 4-4-3 0-4 2-4 4z',
  egg: 'M12 3c4 0 7 6 7 11a7 7 0 0 1-14 0c0-5 3-11 7-11z',
  gift: 'M3 9h18v4H3z M5 13v8h14v-8 M12 9v12 M12 9C10 9 7 8 7 6s3-2 5 3c2-5 5-5 5-3s-3 3-5 3',
  // upgrades
  battery: 'M3 7h15v10H3z M18 10h3v4h-3 M10 9l-2 3h4l-2 3',
  drone: 'M9 10h6v4H9z M5 7a2 2 0 1 0 0 .01 M19 7a2 2 0 1 0 0 .01 M2 7h6 M16 7h6 M5 7l4 3 M19 7l-4 3 M10 14l-2 4 M14 14l2 4 M12 12h.01',
  // personalities
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  sunglasses: 'M2 9h20 M4 9l1 5a3 3 0 0 0 6 0V9 M13 9v5a3 3 0 0 0 6 0l1-5',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  spiral: 'M12 12a1 1 0 0 1 2 0 3 3 0 0 1-5 1.5 4.5 4.5 0 0 1 3-6.5 6 6 0 0 1 6.5 6.5A8 8 0 0 1 9 20',
  // director
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  logout: 'M10 4H5v16h5 M15 8l4 4-4 4 M19 12H9',
  flask: 'M9 3h6 M10 3v6l-6 11h16l-6-11V3 M7 15h10',
  sparkle: 'M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5 18 18 M18 6l-2.5 2.5 M8.5 15.5 6 18',
} as const;

export type IconName = keyof typeof PATHS;

export interface IconProps {
  name: IconName;
  size?: number;
  stroke?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
  /** Position when nested inside another SVG. */
  x?: number;
  y?: number;
}

export default function Icon({ name, size = 18, stroke = 2, className, style, title, x, y }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      x={x}
      y={y}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `inline-block shrink-0 ${className}` : 'inline-block shrink-0'}
      style={style}
      role={title ? 'img' : undefined}
      aria-label={title}
      data-tip={title}
      aria-hidden={title ? undefined : true}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
