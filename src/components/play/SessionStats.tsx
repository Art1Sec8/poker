'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Icon } from '@/components/ui/Icon';

interface SessionStatsProps {
  stats: {
    handsPlayed: number;
    handsWon: number;
    vpip: number;
    pfr: number;
    aggressionFactor: number;
    consecutiveMistakes: number;
  };
  isOpen: boolean;
  onToggle: () => void;
}

export function SessionStats({ stats, isOpen, onToggle }: SessionStatsProps) {
  const winRate = stats.handsPlayed > 0 ? (stats.handsWon / stats.handsPlayed * 100).toFixed(0) : '0';
  const vpipPct = stats.handsPlayed > 0 ? (stats.vpip / stats.handsPlayed * 100).toFixed(0) : '0';
  const pfrPct = stats.handsPlayed > 0 ? (stats.pfr / stats.handsPlayed * 100).toFixed(0) : '0';
  const af = stats.aggressionFactor.toFixed(1);

  // Tilt detection
  const tiltLevel = stats.consecutiveMistakes >= 5 ? 'high' : stats.consecutiveMistakes >= 3 ? 'medium' : 'low';

  return (
    <>
      {/* Toggle button */}
      <button
        onClick={onToggle}
        aria-label="Session stats"
        className="fixed top-2.5 right-3 z-40 w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white/70"
      >
        <Icon name="stats" size={18} />
      </button>

      {/* Stats strip: sits in the header so it never covers the table */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            data-testid="session-stats"
            className={`fixed top-1.5 left-[92px] right-[108px] z-40 h-11 rounded-[12px] bg-[#0a0d11] border flex items-center justify-around px-1 ${
              tiltLevel === 'high' ? 'border-crimson/70' : tiltLevel === 'medium' ? 'border-[#e9c98a]/60' : 'border-white/12'
            }`}
            title={tiltLevel === 'low' ? undefined : 'Mistakes are stacking up. Consider a short break.'}
          >
            <StatCell label="Hands" value={`${stats.handsPlayed}`} />
            <StatCell label="Won" value={`${winRate}%`} />
            <StatCell label="VPIP" value={`${vpipPct}%`} hint="How often you put chips in before the flop" />
            <StatCell label="PFR" value={`${pfrPct}%`} hint="How often you raise before the flop" />
            <StatCell label="AF" value={af} hint="Bets and raises per call" />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function StatCell({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="text-center leading-none" title={hint}>
      <div className="font-mono text-[12px] font-semibold text-accent">{value}</div>
      <div className="mt-1 text-[7px] font-semibold uppercase tracking-wider text-white/45">{label}</div>
    </div>
  );
}
