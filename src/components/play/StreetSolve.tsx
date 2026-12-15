'use client';

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { streetSetup, type PlayedHand, type RiverReview } from '@/engine/solver-review';
import { gradeChoice, type SolverStreet } from '@/engine/solver-trainer';
import { useSolverWorker } from '@/hooks/useSolverWorker';

/**
 * For a saved hand with a heads-up turn or river decision: solve that street
 * and show what a perfect strategy does with the hand the player held.
 */
export function StreetSolve({ hand, heroId, street }: { hand: PlayedHand; heroId: number; street: SolverStreet }) {
  const eligible = useMemo(() => streetSetup(hand, heroId, street) !== null, [hand, heroId, street]);
  const [state, setState] = useState<'idle' | 'solving' | 'failed'>('idle');
  const [review, setReview] = useState<RiverReview | null>(null);
  const run = useSolverWorker();

  if (!eligible) return null;

  function solve() {
    setState('solving');
    run({ review: { hand, heroId, street } }, answer => {
      setReview(answer.review ?? null);
      setState(answer.review ? 'idle' : 'failed');
    });
  }

  if (!review) {
    return (
      <div className="glass mt-3 rounded-[14px] p-4" data-testid={`${street}-solve`}>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Solver</p>
        <p className="mt-1.5 text-sm leading-relaxed text-white/65">
          {state === 'failed'
            ? `This ${street} could not be solved.`
            : street === 'turn'
              ? 'This hand reached the turn heads-up. See what a perfect strategy does with your hand, with every river still to come.'
              : 'This hand reached the river heads-up. See what a perfect strategy does with your hand.'}
        </p>
        <button
          onClick={solve}
          disabled={state === 'solving'}
          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-[14px] text-sm font-semibold btn-glass disabled:opacity-60"
        >
          {state === 'solving' && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-accent" aria-hidden />}
          {state === 'solving' ? 'Solving…' : `Solve the ${street}`}
        </button>
      </div>
    );
  }

  const { question, played } = review;
  const result = gradeChoice(question, played);
  const verdict = {
    best: { title: 'Solver play', tone: 'text-win' },
    good: { title: 'Fine', tone: 'text-win' },
    inaccuracy: { title: 'Inaccuracy', tone: 'text-[#ffd166]' },
    mistake: { title: 'Mistake', tone: 'text-[#ff9aab]' },
  }[result.grade];

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass mt-3 rounded-[14px] p-4" data-testid={`${street}-solve`}>
      <div className="flex items-baseline justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Solver · {street === 'turn' ? 'Turn' : 'River'}</p>
        <p className={`text-[11px] font-semibold uppercase tracking-widest ${verdict.tone}`}>{verdict.title}</p>
      </div>
      <p className="mt-1.5 text-sm text-white/75">
        {question.story} Pot ${question.pot}{question.toCall > 0 ? `, $${question.toCall} to call` : ''}.
      </p>

      <div className="mt-3 space-y-1.5">
        {question.options.map((option, i) => (
          <div key={option.label} className={`relative overflow-hidden rounded-xl border px-3 py-2.5 ${i === played ? 'border-accent/70' : 'border-white/10'}`}>
            <span className="absolute inset-y-0 left-0 bg-accent/15" style={{ width: `${Math.round(option.frequency * 100)}%` }} aria-hidden />
            <span className="relative flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-white">
                {option.label}
                {i === played && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-accent">You</span>}
                {i === result.best && i !== played && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-white/50">Best</span>}
              </span>
              <span className="font-mono text-xs text-white/70">
                <span className="text-sm font-semibold text-white">{Math.round(option.frequency * 100)}%</span>
                <span className="ml-2 text-white/45">EV {option.value >= 0 ? '+' : '−'}{Math.abs(option.value).toFixed(1)}</span>
              </span>
            </span>
          </div>
        ))}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-white/70">
        {result.loss < 0.05
          ? 'Your play gives up nothing against a perfect opponent.'
          : `Your play gave up $${result.loss.toFixed(1)} on average, ${(result.lossPct * 100).toFixed(1)}% of the pot, compared with ${question.options[result.best].label.toLowerCase()}.`}
      </p>
      <p className="mt-2 text-[11px] leading-relaxed text-white/35">
        Both ranges are sampled from hands likely to reach this {street}{review.exactStacks ? '' : ', and stacks are assumed to be two pots deep'},
        so read this as a strong guide, not an exact answer for {review.villainName}.
      </p>
    </motion.div>
  );
}
