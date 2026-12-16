'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CardGroup } from '@/components/ui/PlayingCard';
import { ChipStack } from '@/components/play/Chips';
import { track } from '@/lib/usage';
import { gradeChoice, type SolverStreet, type TrainerGrade, type TrainerResult, type TrainerSpot } from '@/engine/solver-trainer';
import { useSolverWorker } from '@/hooks/useSolverWorker';
import type { GameVariant } from '@/engine/types';

const STORAGE_KEY = 'gto-trainer-progress';

interface Progress { answered: number; correct: number; loss: number }

function loadProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved.answered === 'number') return { answered: saved.answered, correct: saved.correct ?? 0, loss: saved.loss ?? 0 };
  } catch { /* fall through to a fresh start */ }
  return { answered: 0, correct: 0, loss: 0 };
}

const GRADE: Record<TrainerGrade, { title: string; tone: string }> = {
  best: { title: 'Solver play', tone: 'text-win' },
  good: { title: 'Fine', tone: 'text-win' },
  inaccuracy: { title: 'Inaccuracy', tone: 'text-[#ffd166]' },
  mistake: { title: 'Mistake', tone: 'text-[#ff9aab]' },
};

export default function SolverPage() {
  const [variant, setVariant] = useState<GameVariant>('plo');
  const [spot, setSpot] = useState<TrainerSpot | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [result, setResult] = useState<TrainerResult | null>(null);
  const [progress, setProgress] = useState<Progress>({ answered: 0, correct: 0, loss: 0 });
  const [street, setStreet] = useState<SolverStreet>('river');
  const solve = useSolverWorker();

  const deal = useCallback((v: GameVariant, s: SolverStreet) => {
    setSpot(null);
    setChoice(null);
    setResult(null);
    solve({ variant: v, street: s }, answer => { if (answer.spot) setSpot(answer.spot); });
  }, [solve]);

  useEffect(() => {
    // Read after mount so the server-rendered markup still matches.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProgress(loadProgress());
    deal('plo', 'river');
  }, [deal]);

  function answer(index: number) {
    if (!spot || result) return;
    const graded = gradeChoice(spot, index);
    setChoice(index);
    setResult(graded);
    const next = {
      answered: progress.answered + 1,
      correct: progress.correct + (graded.grade === 'best' || graded.grade === 'good' ? 1 : 0),
      loss: progress.loss + graded.lossPct,
    };
    setProgress(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    track('event', `solver-${graded.grade}`);
  }

  function switchVariant(v: GameVariant) {
    if (v === variant) return;
    setVariant(v);
    deal(v, street);
  }

  function switchStreet(s: SolverStreet) {
    if (s === street) return;
    setStreet(s);
    deal(variant, s);
  }

  const accuracy = progress.answered > 0 ? Math.round((progress.correct / progress.answered) * 100) : null;
  const avgLoss = progress.answered > 0 ? (progress.loss / progress.answered) * 100 : null;

  return (
    <main className="flex-1 overflow-y-auto pb-28">
      <div className="mx-auto w-full max-w-md px-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-accent">Game theory</p>
            <h1 className="mt-1 font-display text-[26px] font-bold leading-none text-white">Solver Trainer</h1>
          </div>
          <div className="flex rounded-full border border-white/12 bg-white/[0.04] p-1" role="tablist" aria-label="Game">
            {(['plo', 'holdem'] as const).map(v => (
              <button
                key={v}
                role="tab"
                aria-selected={variant === v}
                onClick={() => switchVariant(v)}
                className={`h-8 rounded-full px-3.5 text-xs font-semibold transition-colors ${variant === v ? 'bg-white text-black' : 'text-white/55'}`}
              >
                {v === 'plo' ? 'PLO' : "Hold'em"}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-white/50">
          {street === 'turn' ? 'Turn spots solved on your phone, with every river card played out.' : 'River spots solved on your phone.'}
          {' '}Pick your play and see what a perfect strategy does with the same hand.
        </p>

        <div className="mt-3 flex rounded-full border border-white/12 bg-white/[0.04] p-1" role="tablist" aria-label="Street">
          {(['river', 'turn'] as const).map(s => (
            <button
              key={s}
              role="tab"
              aria-selected={street === s}
              onClick={() => switchStreet(s)}
              className={`h-8 flex-1 rounded-full text-xs font-semibold capitalize transition-colors ${street === s ? 'bg-white text-black' : 'text-white/55'}`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center" data-testid="solver-progress">
          <Stat label="Answered" value={`${progress.answered}`} />
          <Stat label="Accuracy" value={accuracy === null ? '-' : `${accuracy}%`} />
          <Stat label="Avg loss" value={avgLoss === null ? '-' : `${avgLoss.toFixed(1)}%`} hint="of pot" />
        </div>

        <div className="mt-3 glass rounded-[14px] p-3.5 min-h-[300px]" data-testid="solver-card">
          {!spot ? (
            <div className="flex h-[268px] flex-col items-center justify-center gap-3 text-sm text-white/45">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/15 border-t-accent" aria-hidden />
              {street === 'turn' ? 'Solving the turn and every river…' : 'Solving…'}
            </div>
          ) : (
            <motion.div key={spot.hero.join('-') + spot.board.join('-')} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">
                  {spot.street === 'turn' ? 'Turn' : 'River'} · {spot.seat === 0 ? 'Out of position' : 'In position'}
                </span>
                <span className="flex items-center gap-2 text-xs text-white/60">
                  <ChipStack amount={spot.pot} bigBlind={2} size={16} />
                  Pot <span className="font-mono font-semibold text-white">${spot.pot}</span>
                  <span className="text-white/25">·</span>
                  Stack <span className="font-mono font-semibold text-white">${spot.stack}</span>
                </span>
              </div>
              <p className="mt-2 text-[15px] leading-snug text-white" data-testid="solver-prompt">
                {spot.story} {spot.toCall > 0 ? `It is $${spot.toCall} to call.` : 'What do you do?'}
              </p>

              <div className="mt-3 rounded-[12px] table-felt py-2.5">
                <Label>Board</Label>
                <div className="flex justify-center"><CardGroup cards={spot.board} size="sm" overlap={false} /></div>
              </div>
              <div className="mt-3">
                <Label>Your hand</Label>
                <div className="flex justify-center"><CardGroup cards={spot.hero} size="lg" overlap={false} /></div>
              </div>
            </motion.div>
          )}
        </div>

        {spot && (
          <div className="mt-3 space-y-2">
            {spot.options.map((option, i) => {
              const picked = choice === i;
              const isBest = result?.best === i;
              return (
                <button
                  key={option.label}
                  onClick={() => answer(i)}
                  disabled={!!result}
                  data-testid="solver-option"
                  className={`relative w-full overflow-hidden rounded-[14px] border px-4 py-3 text-left transition-colors ${
                    result
                      ? picked ? 'border-accent/70 bg-accent/[0.08]' : 'border-white/10 bg-white/[0.03]'
                      : 'border-white/12 bg-white/[0.05] active:scale-[0.99]'
                  }`}
                >
                  {result && (
                    <motion.span
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.round(option.frequency * 100)}%` }}
                      className="absolute inset-y-0 left-0 bg-accent/15"
                      aria-hidden
                    />
                  )}
                  <span className="relative flex items-center justify-between gap-3">
                    <span className="text-[15px] font-semibold text-white">
                      {option.label}
                      {result && isBest && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-accent">Best</span>}
                    </span>
                    {result && (
                      <span className="text-right font-mono text-xs text-white/70">
                        <span className="text-sm font-semibold text-white">{Math.round(option.frequency * 100)}%</span>
                        <span className="ml-2 text-white/45">EV {option.value >= 0 ? '+' : '−'}{Math.abs(option.value).toFixed(1)}</span>
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {spot && result && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-3 glass rounded-[14px] p-4" data-testid="solver-feedback">
            <p className={`text-[11px] font-semibold uppercase tracking-widest ${GRADE[result.grade].tone}`}>{GRADE[result.grade].title}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-white/75">
              {result.loss < 0.05
                ? 'This gives up nothing against a perfect opponent.'
                : `This gives up $${result.loss.toFixed(1)} on average, ${(result.lossPct * 100).toFixed(1)}% of the pot, compared with ${spot.options[result.best].label.toLowerCase()}.`}
              {' '}The bars show how often the solver takes each action with this exact hand.
            </p>
            <div className="mt-3">
              <Label>Your whole range here</Label>
              <div className="mt-1 flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                {spot.options.map((o, i) => (
                  <span key={o.label} style={{ width: `${o.rangeFrequency * 100}%`, opacity: 1 - i * 0.28 }} className="h-full bg-accent" />
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-white/50">
                {spot.options.map(o => `${o.label.split(' (')[0]} ${Math.round(o.rangeFrequency * 100)}%`).join(' · ')}
              </p>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-white/35">
              Solved for {spot.rangeSizes[0]} against {spot.rangeSizes[1]} sampled hands, bets of half pot and pot, one raise
              {spot.street === 'turn' ? ', then every river card with a three-quarter-pot bet and one raise' : ''}.
              Within {(spot.exploitability * 100).toFixed(2)}% of the pot of a perfect solution.
            </p>
            <button onClick={() => deal(variant, street)} className="mt-3 h-12 w-full rounded-[14px] font-display text-base font-bold btn-primary">
              Next spot
            </button>
          </motion.div>
        )}
      </div>
    </main>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-1.5 text-center text-[10px] font-semibold uppercase tracking-widest text-white/40">{children}</p>;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-[12px] border border-white/10 bg-white/[0.03] py-2">
      <p className="font-mono text-lg font-semibold leading-none text-white">{value}</p>
      <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/45">{label}{hint ? ` · ${hint}` : ''}</p>
    </div>
  );
}
