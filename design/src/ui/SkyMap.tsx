import type { KeyboardEvent } from 'react';
import { minsOf, useNow } from '../mock/clock';
import { positionAt, type FlightKind, type MockFlight } from '../mock/data';
import { GB_PATH, IOM, IRELAND_PATH, MAP_H, MAP_W, PLACES, project, routeOf, type LngLat, type Place } from '../mock/geo';
import Icon from './Icon';
import Pigeon from './Pigeon';
import { Cloud, cx } from './kit';

export const KIND_COLOR: Record<FlightKind | 'incoming', string> = {
  delivery: '#3a8be0',
  return: '#2fb67c',
  intercept: '#ff4f40',
  wild: '#8b6cff',
  incoming: '#ff5fa2',
};

export const KIND_LABEL: Record<FlightKind | 'incoming', string> = {
  delivery: 'Your delivery',
  return: 'Flying home',
  intercept: 'Interceptor',
  wild: 'Wild pigeon',
  incoming: 'Coming to you',
};

export const colorKey = (f: MockFlight): FlightKind | 'incoming' => (!f.mine && f.kind === 'delivery' ? 'incoming' : f.kind);

const MOUNTAINS: LngLat[] = [[-4.9, 57.4], [-4.2, 57.0], [-3.6, 56.8], [-5.0, 56.6], [-3.1, 54.5], [-2.2, 54.3], [-3.8, 52.9], [-3.6, 52.3]];

export interface SkyMapProps {
  flights?: MockFlight[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Hide the decorations and minor towns. */
  compact?: boolean;
  pin?: LngLat;
  className?: string;
  /** Fixed time in minutes since T0. Without it, the map animates on its own. */
  nowMin?: number;
  clouds?: boolean;
  /** Zoom to Great Britain (for narrow screens). */
  crop?: boolean;
}

const CROP = (() => {
  const [x0, y0] = project([-6.6, 59.0]);
  const [x1, y1] = project([2.3, 49.8]);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
})();

function TownLabel({ p, compact }: { p: Place; compact?: boolean }) {
  if (p.hidden || (compact && p.minor)) return null;
  const [x, y] = project(p.at);
  const side = p.label ?? 'right';
  const dx = side === 'left' ? -7 : side === 'right' ? 7 : 0;
  const dy = side === 'above' ? -8 : side === 'below' ? 14 : 4;
  const anchor = side === 'left' ? 'end' : side === 'right' ? 'start' : 'middle';
  return (
    <g>
      <circle cx={x} cy={y} r={p.minor ? 2.5 : 4} fill="#fff" stroke="#2d2552" strokeWidth={p.minor ? 1.5 : 2} />
      <text
        x={x + dx}
        y={y + dy}
        textAnchor={anchor}
        fontFamily="Fredoka, sans-serif"
        fontSize={p.minor ? 9 : 12}
        fontWeight={p.minor ? 500 : 600}
        fill="#2d2552"
        stroke="#fff8ec"
        strokeWidth={3}
        paintOrder="stroke"
      >
        {p.name}
      </text>
    </g>
  );
}

export default function SkyMap({ flights = [], selectedId, onSelect, compact, pin, className, nowMin, clouds = true, crop }: SkyMapProps) {
  const live = useNow(nowMin == null ? 0 : 60_000);
  const t = nowMin ?? minsOf(live);
  const home = project(PLACES.cambridge.at);
  const select = (id: string) => onSelect?.(id);
  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(id);
    }
  };

  return (
    <div className={cx('relative overflow-hidden bg-sea', className)}>
      <svg viewBox={crop ? `${CROP.x} ${CROP.y} ${CROP.w} ${CROP.h}` : `0 0 ${MAP_W} ${MAP_H}`} className="block h-full w-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Map of pigeons in the air">
        <defs>
          <pattern id="waves" width="34" height="22" patternUnits="userSpaceOnUse">
            <path d="M3 12 q5 -5 10 0 t10 0" fill="none" stroke="#8fd0fb" strokeWidth="1.6" strokeLinecap="round" />
          </pattern>
          <pattern id="fields" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
            <path d="M0 7 h14" stroke="#a6dc7e" strokeWidth="1.2" />
          </pattern>
        </defs>
        <rect x={-3000} y={-3000} width={MAP_W + 6000} height={MAP_H + 6000} fill="#cdeeff" />
        <rect x={-3000} y={-3000} width={MAP_W + 6000} height={MAP_H + 6000} fill="url(#waves)" opacity="0.8" />

        {/* land */}
        <g strokeLinejoin="round">
          <path d={IRELAND_PATH} transform="translate(5 6)" fill="#2d2552" opacity="0.14" />
          <path d={IRELAND_PATH} fill="#e3f5cf" stroke="#2d2552" strokeWidth="2" />
          <path d={GB_PATH} transform="translate(5 6)" fill="#2d2552" opacity="0.18" />
          <path d={GB_PATH} fill="#c3eb9c" stroke="#2d2552" strokeWidth="2.5" />
          <path d={GB_PATH} fill="url(#fields)" opacity="0.6" />
          <ellipse cx={IOM[0]} cy={IOM[1]} rx="5" ry="8" fill="#c3eb9c" stroke="#2d2552" strokeWidth="2" />
        </g>

        {!compact && (
          <g fontFamily="Fredoka, sans-serif" fill="#3a8be0" opacity="0.75">
            {MOUNTAINS.map((m, i) => {
              const [x, y] = project(m);
              return <path key={i} d={`M${x - 8} ${y + 4} l5 -9 l3 4 l3 -6 l5 11`} fill="#e9f7d9" stroke="#2d2552" strokeWidth="1.5" strokeLinejoin="round" />;
            })}
            <text x={project([1.2, 56.2])[0]} y={project([1.2, 56.2])[1]} fontSize="15" fontStyle="italic" textAnchor="middle">North Sea</text>
            <text x={project([-9.2, 57.6])[0]} y={project([-9.2, 57.6])[1]} fontSize="13" fontStyle="italic" textAnchor="middle">Atlantic</text>
            <text x={project([-2.6, 50.0])[0]} y={project([-2.6, 50.0])[1]} fontSize="11" fontStyle="italic" textAnchor="middle" fill="#ff4f40">here be hawks (and gulls)</text>
            {/* offshore wind farm */}
            {[[1.6, 53.9], [1.85, 53.75], [1.7, 53.55]].map(([lo, la], i) => {
              const [x, y] = project([lo, la]);
              return (
                <g key={i} transform={`translate(${x} ${y})`} stroke="#2d2552" strokeWidth="1.4" strokeLinecap="round">
                  <path d="M0 0 V12" />
                  <g className="animate-spin" style={{ animationDuration: `${2.5 + i}s`, transformOrigin: '0px 0px', transformBox: 'view-box' }}>
                    <path d="M0 0 L0 -7 M0 0 L6 4 M0 0 L-6 4" />
                  </g>
                </g>
              );
            })}
            {/* compass */}
            <g transform={`translate(${MAP_W - 34} ${MAP_H - 40})`} stroke="#2d2552" strokeWidth="1.6">
              <circle r="18" fill="#fff8ec" />
              <path d="M0 -14 L4 0 L0 14 L-4 0 Z" fill="#ff6b5e" />
              <text y="-21" fontSize="10" textAnchor="middle" fill="#2d2552" stroke="none" fontWeight="600">N</text>
            </g>
          </g>
        )}

        {/* towns */}
        {Object.values(PLACES).map((p: Place) => (p.id === 'cambridge' ? null : <TownLabel key={p.id} p={p} compact={compact} />))}

        {/* home loft */}
        <g transform={`translate(${home[0]} ${home[1]})`}>
          <circle r="11" fill="#ffd23f" stroke="#2d2552" strokeWidth="2" />
          <g style={{ color: '#2d2552' }}>
            <Icon name="home" size={13} stroke={2.4} x={-6.5} y={-7} />
          </g>
          {!compact && (
            <text x="15" y="4" fontFamily="Fredoka, sans-serif" fontSize="12" fontWeight="600" fill="#2d2552" stroke="#fff8ec" strokeWidth="3" paintOrder="stroke">
              Your loft
            </text>
          )}
        </g>

        {/* routes */}
        {flights.map((f) => {
          if (f.offMap) return null;
          const p = positionAt(f, t);
          if (p.state === 'waiting' || p.state === 'arrived') return null;
          const r = routeOf(f.from, f.to, f.bend);
          const col = KIND_COLOR[colorKey(f)];
          const dim = selectedId && selectedId !== f.id;
          const sel = selectedId === f.id;
          return (
            <g key={`r-${f.id}`} opacity={dim ? 0.35 : 1}>
              <path d={r.d} fill="none" stroke={col} strokeWidth={sel ? 3 : 2.2} strokeDasharray="1 7" strokeLinecap="round" opacity="0.8" />
              <path d={r.d} pathLength={1} fill="none" stroke={col} strokeWidth={sel ? 5 : 3.5} strokeLinecap="round" strokeDasharray={`${p.frac} 2`} />
            </g>
          );
        })}

        {/* pigeons */}
        {flights.map((f) => {
          if (f.offMap) return null;
          const p = positionAt(f, t);
          if (p.state === 'waiting' || p.state === 'arrived') return null;
          const r = routeOf(f.from, f.to, f.bend);
          const [x, y] = r.at(p.frac);
          const col = KIND_COLOR[colorKey(f)];
          const sel = selectedId === f.id;
          const dim = selectedId && !sel;

          if (p.state === 'lost') {
            return (
              <g key={f.id} transform={`translate(${x} ${y})`} opacity={dim ? 0.4 : 1} className="cursor-pointer" onClick={() => select(f.id)} onKeyDown={onKey(f.id)} tabIndex={0} role="button" aria-label={`${f.pigeonName}: ${p.seg?.label}`}>
                <circle r="13" fill="#fff" stroke="#ff4f40" strokeWidth="2.5" strokeDasharray="4 3" />
                <g style={{ color: '#ff4f40' }}>
                  <Icon name="question" size={16} stroke={2.4} x={-8} y={-8} />
                </g>
                {!compact && (
                  <text y="27" fontSize="9.5" fontFamily="Fredoka, sans-serif" textAnchor="middle" fill="#ff4f40" fontWeight="600" stroke="#fff8ec" strokeWidth="3" paintOrder="stroke">
                    last seen around here
                  </text>
                )}
              </g>
            );
          }

          const ahead = r.at(Math.min(1, p.frac + 0.02));
          const flip = ahead[0] < x;
          const flying = p.state === 'flying';
          const bubble = p.state === 'intercepted' ? 'Caught!' : p.state === 'caught' ? 'Gotcha' : p.state === 'stalled' ? p.seg?.bubble : undefined;
          const icon = p.state === 'intercepted' ? 'target' : p.state === 'caught' ? 'siren' : p.seg?.icon;
          const bw = bubble ? Math.round(bubble.length * 6.4 + (icon ? 30 : 18)) : 0;
          return (
            <g
              key={f.id}
              transform={`translate(${x} ${y})`}
              opacity={dim ? 0.55 : 1}
              className="cursor-pointer outline-none"
              onClick={() => select(f.id)}
              onKeyDown={onKey(f.id)}
              tabIndex={0}
              role="button"
              aria-label={`${f.pigeonName}, ${KIND_LABEL[colorKey(f)]}, ${p.seg?.label ?? ''}`}
            >
              {sel && <circle r="24" fill={col} opacity="0.18" className="animate-pulse" />}
              <ellipse cx="0" cy="16" rx="11" ry="3" fill="#2d2552" opacity="0.18" />
              <circle r="15" fill="#fff" stroke={col} strokeWidth="3" />
              <g className={flying ? 'animate-bob' : undefined}>
                <svg x={-16} y={-18} width={32} height={32} viewBox="0 0 64 64" overflow="visible">
                  <Pigeon skin={f.skin} personality={f.personality} size={64} flying={flying} flip={flip} mood={f.hurt ? 'hurt' : p.state === 'intercepted' ? 'dizzy' : 'happy'} />
                </svg>
              </g>
              {bubble && (
                <g transform="translate(0 -31)">
                  <g className="animate-pop" style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}>
                    <rect x={-bw / 2} y={-12} width={bw} height={22} rx={11} fill="#fff" stroke="#2d2552" strokeWidth="2" />
                    <path d="M-4 9.5 L0 15 L4 9.5" fill="#fff" stroke="#2d2552" strokeWidth="2" strokeLinejoin="round" />
                    <path d="M-4.5 8.5 H4.5" stroke="#fff" strokeWidth="3" />
                    {icon && (
                      <g style={{ color: p.state === 'caught' || p.state === 'intercepted' ? '#ff4f40' : '#2d2552' }}>
                        <Icon name={icon} size={13} stroke={2.4} x={-bw / 2 + 8} y={-7.5} />
                      </g>
                    )}
                    <text x={icon ? -bw / 2 + 24 : 0} y={3} fontSize="11" textAnchor={icon ? 'start' : 'middle'} fontFamily="Fredoka, sans-serif" fontWeight="600" fill="#2d2552">
                      {bubble}
                    </text>
                  </g>
                </g>
              )}
              {!compact && (sel || !selectedId) && (
                <text y="30" fontSize="10" textAnchor="middle" fontFamily="Fredoka, sans-serif" fontWeight="600" fill={col} stroke="#fff8ec" strokeWidth="3" paintOrder="stroke">
                  {f.pigeonName}
                </text>
              )}
            </g>
          );
        })}

        {/* flights that start off the map edge */}
        {flights
          .filter((f) => f.offMap)
          .map((f) => {
            const p = positionAt(f, t);
            if (p.state !== 'flying' && p.state !== 'stalled') return null;
            const kmLeft = Math.round((1 - p.frac) * f.distanceKm);
            const sel = selectedId === f.id;
            const label = `${f.pigeonName} from ${f.fromLabel}, ${kmLeft} km to go`;
            if (crop) {
              // Compact badge in the Celtic Sea (open water in the cropped view).
              const [x, y] = project([-5.75, 51.15]);
              return (
                <g key={f.id} transform={`translate(${x} ${y})`} className="cursor-pointer" onClick={() => select(f.id)} onKeyDown={onKey(f.id)} tabIndex={0} role="button" aria-label={label}>
                  <path d="M-17 0 l-9 -7 v14 z" fill="#ff5fa2" stroke="#2d2552" strokeWidth="2" strokeLinejoin="round" />
                  <circle r="16" fill={sel ? '#ffe2ef' : '#fff'} stroke="#2d2552" strokeWidth="2" />
                  <svg x={-13} y={-15} width={26} height={26} viewBox="0 0 64 64" overflow="visible">
                    <Pigeon skin={f.skin} personality={f.personality} size={64} flying flip />
                  </svg>
                  <text y={28} fontSize="9.5" textAnchor="middle" fontFamily="Fredoka, sans-serif" fontWeight="600" fill="#2d2552" stroke="#fff8ec" strokeWidth="3" paintOrder="stroke">
                    {f.pigeonName} · {f.fromLabel}
                  </text>
                  <text y={39} fontSize="8.5" textAnchor="middle" fontFamily="Nunito, sans-serif" fill="#625b88" stroke="#fff8ec" strokeWidth="3" paintOrder="stroke">
                    {kmLeft.toLocaleString('en-GB')} km to go
                  </text>
                </g>
              );
            }
            const [x, y] = project([-10.1, 51.3]);
            return (
              <g key={f.id} transform={`translate(${x} ${y})`} className="cursor-pointer" onClick={() => select(f.id)} onKeyDown={onKey(f.id)} tabIndex={0} role="button" aria-label={label}>
                <rect x={-4} y={-20} width={128} height={40} rx={20} fill={sel ? '#ffe2ef' : '#fff'} stroke="#2d2552" strokeWidth="2" />
                <path d="M-4 0 l-10 -8 v16 z" fill="#ff5fa2" stroke="#2d2552" strokeWidth="2" strokeLinejoin="round" />
                <svg x={0} y={-16} width={30} height={30} viewBox="0 0 64 64" overflow="visible">
                  <Pigeon skin={f.skin} personality={f.personality} size={64} flying flip />
                </svg>
                <text x={34} y={-3} fontSize="10" fontFamily="Fredoka, sans-serif" fontWeight="600" fill="#2d2552">
                  {f.pigeonName} from {f.fromLabel}
                </text>
                <text x={34} y={10} fontSize="9" fontFamily="Nunito, sans-serif" fill="#625b88">
                  {kmLeft.toLocaleString('en-GB')} km to go
                </text>
              </g>
            );
          })}

        {pin && (
          <g transform={`translate(${project(pin)[0]} ${project(pin)[1]})`}>
            <ellipse cy="2" rx="8" ry="3" fill="#2d2552" opacity="0.25" />
            <g className="animate-bob">
              <path d="M0 0 C-14 -18 -12 -34 0 -34 C12 -34 14 -18 0 0 Z" fill="#ff6b5e" stroke="#2d2552" strokeWidth="2.5" />
              <circle cy="-23" r="5" fill="#fff" stroke="#2d2552" strokeWidth="2" />
            </g>
          </g>
        )}
      </svg>

      {clouds && !compact && (
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <Cloud className="animate-drift absolute top-[8%] w-24 opacity-90" style={{ animationDuration: '70s' }} />
          <Cloud className="animate-drift absolute top-[38%] w-16 opacity-80" style={{ animationDuration: '95s', animationDelay: '-40s' }} />
          <Cloud className="animate-drift absolute top-[70%] w-20 opacity-85" style={{ animationDuration: '80s', animationDelay: '-20s' }} />
        </div>
      )}
    </div>
  );
}
