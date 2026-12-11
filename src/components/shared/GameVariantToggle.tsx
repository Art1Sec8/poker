'use client';

import { useGame } from '@/context/GameContext';
import { GameVariant } from '@/engine/types';

export function GameVariantToggle() {
  const { variant, setVariant } = useGame();

  return (
    <div className="flex rounded-full p-1 bg-white/[0.07] border border-white/10">
      <ToggleButton active={variant === 'plo'} onClick={() => setVariant('plo')} label="PLO" />
      <ToggleButton active={variant === 'holdem'} onClick={() => setVariant('holdem')} label="Hold'em" />
    </div>
  );
}

function ToggleButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`px-4 h-8 rounded-full text-xs font-bold transition-all ${
        active ? 'bg-gold text-[#2a1700] shadow' : 'text-white/60'
      }`}
    >
      {label}
    </button>
  );
}
