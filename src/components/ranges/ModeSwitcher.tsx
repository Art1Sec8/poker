'use client';

export type RangeMode = 'explore' | 'learn' | 'drill';

const MODES: { id: RangeMode; label: string }[] = [
  { id: 'explore', label: 'Explore' },
  { id: 'learn', label: 'Learn' },
  { id: 'drill', label: 'Drill' },
];

export function ModeSwitcher({
  mode,
  onChange,
}: {
  mode: RangeMode;
  onChange: (m: RangeMode) => void;
}) {
  return (
    <div className="flex gap-1.5">
      {MODES.map((m) => (
        <button
          key={m.id}
          onClick={() => onChange(m.id)}
          className={`flex-1 px-3 py-1.5 rounded-md text-xs font-bold tracking-wide uppercase transition-all ${
            mode === m.id
              ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
              : 'text-mist/40 hover:text-mist/60 border border-transparent'
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
