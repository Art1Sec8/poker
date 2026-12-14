'use client';

import { AVATARS } from '@/lib/avatars';

/** Line-drawn glyphs on a 24-unit grid. One per avatar, in AVATARS order. */
const GLYPHS: React.ReactNode[] = [
  // Crown
  <path key="g" d="M4.5 17.5h15l1.3-9-4.8 3.7L12 6l-4 6.200L3.200 8.500z" />,
  // Bolt
  <path key="g" d="M13.2 2.8 5.5 13.300h5.300l-1 7.900 7.700-10.500h-5.300z" />,
  // Moon
  <path key="g" d="M19.300 14.400A7.800 7.800 0 0 1 9.600 4.700a7.800 7.800 0 1 0 9.700 9.700z" />,
  // Star
  <path key="g" d="m12 3.500 2.600 5.300 5.900.8-4.300 4.100 1 5.800L12 16.800l-5.200 2.700 1-5.800L3.500 9.600l5.900-.8z" />,
  // Flame
  <path key="g" d="M12 2.800c.7 3.300 5.300 5.400 5.300 10.500a5.300 5.300 0 0 1-10.600 0c0-1.800.8-3.300 2.100-4.400.2 1.300.8 2.200 1.800 2.600-.3-3 .2-6.300 1.400-8.700z" />,
  // Gem
  <g key="g"><path d="M7.500 4.500h9l4 5L12 20.500 3.500 9.500z" /><path d="M3.500 9.500h17M9.800 4.500 8.500 9.500l3.500 11 3.500-11-1.300-5" /></g>,
  // Sun
  <g key="g"><circle cx="12" cy="12" r="3.800" /><path d="M12 2.800v2.400M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400M5.500 5.500l1.700 1.700M16.800 16.800l1.700 1.700M5.500 18.500l1.700-1.700M16.800 7.200l1.700-1.700" /></g>,
  // Wave
  <path key="g" d="M2.800 9.500c2.300-2.600 4.600-2.600 6.900 0s4.600 2.600 6.900 0 3.500-2.300 4.600-1.300M2.800 15.500c2.300-2.600 4.600-2.600 6.900 0s4.600 2.600 6.900 0 3.500-2.300 4.600-1.300" />,
  // Peak
  <path key="g" d="M2.800 18.500 9.200 7.200l3.600 6 2.400-3.400 6 8.700z" />,
  // Leaf
  <g key="g"><path d="M5 19c0-8.200 5.300-13.500 14-14 .2 8.500-5.200 14-14 14z" /><path d="M5 19 13.500 10.500" /></g>,
  // Eye
  <g key="g"><path d="M2.800 12s3.400-6.200 9.200-6.200S21.200 12 21.200 12s-3.400 6.200-9.200 6.200S2.800 12 2.800 12z" /><circle cx="12" cy="12" r="2.700" /></g>,
  // Orbit
  <g key="g"><circle cx="12" cy="12" r="4.200" /><ellipse cx="12" cy="12" rx="10" ry="3.600" transform="rotate(-24 12 12)" /></g>,
];

interface PlayerAvatarProps {
  /** Index into AVATARS. Without one, the player's initial is shown. */
  avatar?: number;
  name: string;
  size: number;
  /** Colour used when there is no avatar. */
  fallbackColor?: string;
  className?: string;
}

/** A player's face at the table: a glyph in their colour on a dark glass disc. */
export function PlayerAvatar({ avatar, name, size, fallbackColor = '#5fe9d0', className = '' }: PlayerAvatarProps) {
  const known = avatar !== undefined && AVATARS[avatar] !== undefined;
  const color = known ? AVATARS[avatar!].color : fallbackColor;
  return (
    <div
      className={`relative shrink-0 rounded-full flex items-center justify-center font-display font-semibold ${className}`}
      style={{
        width: size, height: size, fontSize: size * 0.4, color,
        background: `radial-gradient(circle at 32% 22%, color-mix(in srgb, ${color} 26%, #2c343e), #12161c 72%)`,
        boxShadow: `0 0 0 1.5px ${color}, 0 0 0 3.5px #0a0d11, 0 6px 14px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.14)`,
      }}
      role="img"
      aria-label={known ? `${name} (${AVATARS[avatar!].name})` : name}
    >
      {known ? (
        <svg
          width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24"
          fill={color} fillOpacity={0.16} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"
          aria-hidden
        >
          {GLYPHS[avatar!]}
        </svg>
      ) : (
        name.charAt(0).toUpperCase()
      )}
    </div>
  );
}

/** An on/off switch for table sounds, remembered on this device. */
export function SoundSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Table sounds"
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between"
    >
      <span className="text-left">
        <span className="block text-sm font-semibold text-white">Table sounds</span>
        <span className="block text-[11px] text-white/45">Cards, chips and a chime when it is your turn</span>
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-white/15'}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

/** A grid for choosing an avatar. */
export function AvatarPicker({ value, onChange }: { value: number; onChange: (avatar: number) => void }) {
  return (
    <div className="grid grid-cols-6 gap-2.5" role="radiogroup" aria-label="Avatar">
      {AVATARS.map((a, i) => (
        <button
          key={a.name}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={a.name}
          onClick={() => onChange(i)}
          className={`flex justify-center rounded-full transition-all ${value === i ? 'scale-110' : 'opacity-45 hover:opacity-80'}`}
        >
          <PlayerAvatar avatar={i} name={a.name} size={40} />
        </button>
      ))}
    </div>
  );
}
