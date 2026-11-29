import { useId } from 'react';
import type { Skin } from './meta';
import type { Personality } from '../engine';

const SKINS: Record<Skin, { body: string; belly: string; wing: string; head: string; neck: [string, string]; bar: string }> = {
  classic: { body: '#aab6cc', belly: '#c9d2e3', wing: '#8f9bb5', head: '#97a3bc', neck: ['#4fd1a5', '#a77bff'], bar: '#4b4f6b' },
  sunset: { body: '#ffb38f', belly: '#ffd9c2', wing: '#f58f6b', head: '#ff9f80', neck: ['#ff5fa2', '#ffd23f'], bar: '#a2463a' },
  mint: { body: '#9fe3c4', belly: '#d2f5e5', wing: '#6fcaa3', head: '#86d8b4', neck: ['#3a8be0', '#a98bff'], bar: '#2f6b55' },
  lavender: { body: '#c4b2ff', belly: '#e6deff', wing: '#a28cf0', head: '#b39ffa', neck: ['#ff92c2', '#5fd3a0'], bar: '#55408f' },
  golden: { body: '#ffd86b', belly: '#fff0b8', wing: '#f4b93a', head: '#ffcc4d', neck: ['#ff6b5e', '#a98bff'], bar: '#8a5a12' },
  night: { body: '#5d6688', belly: '#8790b3', wing: '#454d6e', head: '#525b7e', neck: ['#5fd3a0', '#8fd0fb'], bar: '#23263b' },
};

export interface PigeonProps {
  skin?: Skin;
  personality?: Personality;
  size?: number;
  flying?: boolean;
  /** Mirror so the pigeon faces left. */
  flip?: boolean;
  mood?: 'happy' | 'sleepy' | 'hurt' | 'dizzy';
  className?: string;
  title?: string;
  /** The flight has the government drone: draw the drone in place of the bird (skin, personality and mood do not apply). */
  drone?: boolean;
}

/** The government drone. Same 64 x 64 box as the pigeon, so it fits every place that shows a pigeon. */
export function Drone({ size = 64, flying, flip, className, title }: Pick<PigeonProps, 'size' | 'flying' | 'flip' | 'className' | 'title'>) {
  const rotor = flying ? 'animate-rotor' : undefined;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role={title ? 'img' : undefined} aria-label={title} data-tip={title} aria-hidden={title ? undefined : true} style={{ overflow: 'visible' }}>
      <g transform={flip ? 'translate(64 0) scale(-1 1)' : undefined} stroke="#2d2552" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        {/* arms */}
        <path d="M14 20 L26 28 M50 20 L38 28" fill="none" strokeWidth="3" />
        {/* rotors */}
        <g className={rotor} style={{ transformOrigin: '14px 18px', transformBox: 'view-box' }}>
          <ellipse cx="14" cy="18" rx="11" ry="3" fill="#c9d2e3" fillOpacity="0.85" />
        </g>
        <g className={rotor} style={{ transformOrigin: '50px 18px', transformBox: 'view-box' }}>
          <ellipse cx="50" cy="18" rx="11" ry="3" fill="#c9d2e3" fillOpacity="0.85" />
        </g>
        <path d="M14 18 v3 M50 18 v3" />
        {/* body */}
        <rect x="20" y="25" width="24" height="16" rx="5" fill="#3b3f57" />
        <path d="M24 30 h16" stroke="#5d6688" />
        {/* landing legs */}
        {!flying && <path d="M24 41 L21 49 M40 41 L43 49 M18 49 h6 M40 49 h6" fill="none" />}
        {/* camera */}
        <circle cx="32" cy="43" r="5" fill="#23263b" />
        <circle cx="33.5" cy="41.5" r="1.4" fill="#8fd0fb" stroke="none" />
        {/* the light that is definitely not recording */}
        <circle cx="39" cy="29" r="1.8" fill="#ff6b5e" stroke="none" className="animate-blink" />
      </g>
    </svg>
  );
}

/** The CrossedWings mascot. One SVG, many outfits. */
export default function Pigeon({ drone, ...props }: PigeonProps) {
  return drone ? <Drone {...props} /> : <Bird {...props} />;
}

function Bird({ skin = 'classic', personality, size = 64, flying, flip, mood = 'happy', className, title }: Omit<PigeonProps, 'drone'>) {
  const c = SKINS[skin];
  const gid = useId().replace(/:/g, '');
  const sleepy = mood === 'sleepy';
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      data-tip={title}
      aria-hidden={title ? undefined : true}
      style={{ overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={`neck-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c.neck[0]} />
          <stop offset="1" stopColor={c.neck[1]} />
        </linearGradient>
      </defs>
      <g transform={flip ? 'translate(64 0) scale(-1 1)' : undefined} stroke="#2d2552" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        {/* tail */}
        <path d="M13 37 L2 44 L6 47 L3 51 L17 45 Z" fill={c.wing} />
        {/* feet */}
        {!flying ? (
          <g stroke="#f08a4b" strokeWidth="2.4" fill="none">
            <path d="M25 49 L23 56 M23 56 L19 57 M23 56 L25 58" />
            <path d="M33 49 L34 56 M34 56 L30 57 M34 56 L37 58" />
          </g>
        ) : (
          <path d="M24 47 Q20 50 16 49" stroke="#f08a4b" strokeWidth="2.4" fill="none" />
        )}
        {/* body */}
        <ellipse cx="28" cy="38" rx="18" ry="12.5" fill={c.body} />
        <ellipse cx="32" cy="42" rx="11" ry="6.5" fill={c.belly} stroke="none" />
        {/* neck */}
        <path d="M33 27 Q40 22 46 27 L45 38 Q38 41 32 36 Z" fill={`url(#neck-${gid})`} />
        {/* head */}
        <circle cx="44" cy="21" r="9.5" fill={c.head} />
        {/* beak */}
        <path d="M52.5 20.5 L60 23.5 L52.5 26 Z" fill="#f4a35c" />
        <ellipse cx="52.6" cy="20.6" rx="2" ry="1.3" fill="#fff" strokeWidth="1.2" />
        {/* cheek */}
        <circle cx="46" cy="26" r="2.6" fill="#ff92c2" stroke="none" opacity="0.6" />
        {/* eye */}
        {sleepy ? (
          <path d="M44.5 19.5 Q47 22 49.5 19.5" fill="none" />
        ) : mood === 'hurt' ? (
          <path d="M45 17.5 L49.5 21.5 M49.5 17.5 L45 21.5" fill="none" />
        ) : mood === 'dizzy' || personality === 'chaotic' ? (
          <g>
            <circle cx="47" cy="19.5" r="3.6" fill="#fff" />
            <path d="M47 19.5 m-1.6 0 a1.6 1.6 0 1 1 1.6 1.6 a0.8 0.8 0 1 1 -0.4 -1.2" fill="none" strokeWidth="1.2" />
          </g>
        ) : (
          <g>
            <circle cx="47" cy="19.5" r="3.4" fill="#fff" stroke="#f08a4b" strokeWidth="1.4" />
            <circle cx="48" cy="19.5" r="1.7" fill="#2d2552" stroke="none" />
            <circle cx="48.6" cy="18.8" r="0.6" fill="#fff" stroke="none" />
          </g>
        )}
        {/* wing (flaps while flying) */}
        <g
          className={flying ? 'animate-rotor' : undefined}
          style={{ transformOrigin: '95% 92%', transformBox: 'fill-box' }}
        >
          <path d={flying ? 'M37 32 Q26 6 10 14 Q18 26 37 35 Z' : 'M14 34 Q27 23 40 33 Q31 45 15 41 Z'} fill={c.wing} />
          {flying ? (
            <path d="M18 17 L26 24 M14 21 L23 27" stroke={c.bar} strokeWidth="2" fill="none" />
          ) : (
            <path d="M22 33 L22 39 M27 32 L27 39" stroke={c.bar} strokeWidth="2" fill="none" />
          )}
        </g>
        {/* personality accessories */}
        {personality === 'lazy' && (
          <g>
            <path d="M36 15 Q41 2 55 9 L51 14 Q44 10 36 15 Z" fill="#a98bff" />
            <circle cx="56" cy="8" r="3" fill="#fff" />
          </g>
        )}
        {personality === 'showoff' && !sleepy && (
          <g>
            <rect x="42" y="16.5" width="11" height="6" rx="2.5" fill="#2d2552" />
            <path d="M42 18 L36 17" fill="none" />
            <path d="M44 18 L47 18" stroke="#fff" strokeWidth="1.2" />
          </g>
        )}
        {personality === 'loyal' && (
          <g>
            <path d="M33 28 Q40 33 47 28 L47 32 Q40 37 33 32 Z" fill="#ff6b5e" />
            <path d="M36 32 L33 41 L38 39 Z" fill="#ff6b5e" />
          </g>
        )}
        {personality === 'chaotic' && <path d="M40 12 L38 5 M44 11 L45 3 M48 12 L52 6" fill="none" />}
        {personality === 'fussy' && (
          <g>
            <path d="M34 9 Q44 -1 54 9 Z" fill="#7cc4ff" />
            <path d="M44 9 L44 13" fill="none" />
          </g>
        )}
        {personality === 'disorganised' && (
          <g>
            <path d="M40 6 Q40 1 44 1 Q48 1 48 4 Q48 6.5 44.5 7.5" fill="none" strokeWidth="1.6" />
            <circle cx="44.5" cy="10" r="0.9" fill="#2d2552" stroke="none" />
          </g>
        )}
        {mood === 'hurt' && <rect x="38" y="13" width="9" height="4" rx="1.5" fill="#fff2bd" transform="rotate(-25 42 15)" />}
      </g>
    </svg>
  );
}
