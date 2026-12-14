'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CardGroup } from '@/components/ui/PlayingCard';
import { ChipStack } from '@/components/play/Chips';
import { LeakReport } from '@/components/play/HandReview';
import { LeakTotals } from '@/engine/coach';
import { loadLeaks } from '@/lib/leaks';
import { track } from '@/lib/usage';
import { SavedMistake, loadMistakes, mistakeDrill, requeueMistake, resolveMistake } from '@/lib/mistakes';
import {
  DRILL_KINDS, Drill, DrillKind, DrillStats, emptyDrillStats, generateDrill, pickDrillKind, weakestDrill,
} from '@/engine/drills';

type Mode = DrillKind | 'mixed' | 'review';

const DRILL_INFO: Record<DrillKind, { name: string; teaches: string }> = {
  nuts: { name: 'Nuts', teaches: 'Know when your hand can still be beaten' },
  outs: { name: 'Outs', teaches: 'Count only the cards that give you the nuts' },
  equity: { name: 'Equity', teaches: 'Judge who is really ahead on the flop' },
  price: { name: 'Price', teaches: 'Count outs and compare them to the bet' },
  preflop: { name: 'Preflop', teaches: 'Tell good starting hands from pretty ones' },
};

const STORAGE_KEY = 'plo-drill-progress';

interface Progress { stats: DrillStats; streak: number; best: number }

function loadProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.stats) return { stats: { ...emptyDrillStats(), ...saved.stats }, streak: saved.streak ?? 0, best: saved.best ?? 0 };
  } catch { /* fall through to a fresh start */ }
  return { stats: emptyDrillStats(), streak: 0, best: 0 };
}

/** Deals drills in a Web Worker, falling back to the main thread if workers are unavailable. */
function useDrillDealer() {
  const workerRef = useRef<Worker | null>(null);
  const requestRef = useRef(0);
  const [drill, setDrill] = useState<Drill | null>(null);

  useEffect(() => () => {
    // Drop the reference too, so a remount (React Strict Mode in dev) starts a live worker.
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const deal = useCallback((kind: DrillKind) => {
    const id = ++requestRef.current;
    setDrill(null);
    const fallback = () => setTimeout(() => {
      if (requestRef.current === id) setDrill(generateDrill(kind));
    }, 0);
    try {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL('../../engine/drills.worker.ts', import.meta.url), { type: 'module' });
      }
      const worker = workerRef.current;
      worker.onmessage = (e: MessageEvent<{ id: number; drill: Drill }>) => {
        if (e.data.id === requestRef.current) setDrill(e.data.drill);
      };
      worker.onerror = () => { workerRef.current = null; fallback(); };
      worker.postMessage({ id, kind });
    } catch {
      fallback();
    }
  }, []);

  return { drill, deal };
}

export default function TrainPage() {
  const [mode, setMode] = useState<Mode>('mixed');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [leaks, setLeaks] = useState<LeakTotals | null>(null);
  const { drill: dealt, deal } = useDrillDealer();
  const [mistakes, setMistakes] = useState<SavedMistake[]>([]);
  // In review mode the "drill" is the oldest unfixed mistake from real hands.
  const current = mode === 'review' ? mistakes[0] ?? null : null;
  const drill = mode === 'review' ? (current ? mistakeDrill(current) : null) : dealt;
  const progressRef = useRef<Progress | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const pendingRef = useRef<{ id: string; right: boolean } | null>(null);

  // The explanation opens below the answers; bring it into view on small screens.
  useEffect(() => {
    if (choice !== null) feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [choice]);

  const next = useCallback((m: Mode) => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) (pending.right ? resolveMistake : requeueMistake)(pending.id);
    setChoice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setMistakes(loadMistakes());
    if (m === 'review') return;
    deal(m === 'mixed' ? pickDrillKind(progressRef.current?.stats ?? emptyDrillStats()) : m);
  }, [deal]);

  // Saved progress lives in localStorage, so it can only be read after mount.
  useEffect(() => {
    const loaded = loadProgress();
    progressRef.current = loaded;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProgress(loaded);
    setLeaks(loadLeaks());
    const saved = loadMistakes();
    setMistakes(saved);
    // /train?mode=review opens straight on the player's own mistakes.
    const wantsReview = new URLSearchParams(window.location.search).get('mode') === 'review' && saved.length > 0;
    if (wantsReview) setMode('review');
    next(wantsReview ? 'review' : 'mixed');
  }, [next]);

  function changeMode(m: Mode) {
    setMode(m);
    next(m);
  }

  function answer(index: number) {
    if (!drill || choice !== null || !progress) return;
    setChoice(index);
    const right = index === drill.answer;
    track('event', `drill:${drill.kind}:${right ? 'right' : 'wrong'}`);
    if (drill.kind === 'review') {
      // Fixed spots leave the queue when the player moves on; missed ones come round again.
      pendingRef.current = current ? { id: current.id, right } : null;
      return;
    }
    const prev = progress.stats[drill.kind];
    const streak = right ? progress.streak + 1 : 0;
    const updated: Progress = {
      stats: { ...progress.stats, [drill.kind]: { correct: prev.correct + (right ? 1 : 0), total: prev.total + 1 } },
      streak,
      best: Math.max(progress.best, streak),
    };
    progressRef.current = updated;
    setProgress(updated);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); } catch { /* ignore */ }
  }

  const stats = progress?.stats ?? emptyDrillStats();
  const weakest = weakestDrill(stats);
  const answered = DRILL_KINDS.reduce((n, k) => n + stats[k].total, 0);
  const correct = DRILL_KINDS.reduce((n, k) => n + stats[k].correct, 0);
  const right = drill !== null && choice === drill.answer;
  const twoHands = drill?.kind === 'preflop';
  const drillName = drill ? (drill.kind === 'review' ? 'Your hand history' : DRILL_INFO[drill.kind].name) : '';

  return (
    <main className="min-h-screen pb-28 pt-6">
      <div className="max-w-lg mx-auto px-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-accent">Pot-limit Omaha</p>
            <h1 className="mt-1 text-2xl font-semibold text-white">Omaha Drills</h1>
          </div>
          {/* Overall progress */}
          <div className="flex gap-4 pb-0.5 text-right">
            <Stat label="Answered" value={`${answered}`} />
            <Stat label="Correct" value={answered ? `${Math.round((correct / answered) * 100)}%` : '–'} />
            <Stat label={`Streak · best ${progress?.best ?? 0}`} value={`${progress?.streak ?? 0}`} />
          </div>
        </div>

        {/* Drill picker with per-skill accuracy */}
        <div className="mt-3 grid grid-cols-6 gap-1">
          {(['mixed', ...DRILL_KINDS] as (DrillKind | 'mixed')[]).map(m => {
            const s = m === 'mixed' ? null : stats[m];
            const active = mode === m;
            return (
              <button
                key={m}
                onClick={() => changeMode(m)}
                aria-pressed={active}
                className={`relative rounded-[10px] px-1 py-2 text-center transition-all border ${
                  active
                    ? 'bg-accent/12 border-accent/60 text-accent shadow-[0_0_16px_-6px_var(--accent)]'
                    : 'border-white/[0.07] bg-white/[0.03] text-white/55'
                }`}
              >
                <span className="block text-[11px] font-semibold">{m === 'mixed' ? 'Mixed' : DRILL_INFO[m].name}</span>
                <span className="block mt-0.5 text-[10px] font-mono text-white/40">
                  {s === null ? 'adaptive' : s.total ? `${Math.round((s.correct / s.total) * 100)}%` : '–'}
                </span>
                {m !== 'mixed' && weakest === m && (
                  <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 rounded-full bg-crimson px-1.5 text-[8px] font-bold uppercase tracking-wide text-white">
                    Weakest
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-white/40">
          {mode === 'mixed'
            ? 'Mixed practice deals more of whatever you miss most.'
            : mode === 'review'
              ? 'Spots you got wrong at the table. Get one right and it leaves the list.'
              : DRILL_INFO[mode].teaches + '.'}
        </p>

        {/* Replay the player's own mistakes */}
        {(mistakes.length > 0 || mode === 'review') && (
          <button
            onClick={() => changeMode(mode === 'review' ? 'mixed' : 'review')}
            aria-pressed={mode === 'review'}
            data-testid="review-mode"
            className={`mt-2 flex w-full items-center justify-between rounded-[10px] border px-3 py-2 text-left transition-all ${
              mode === 'review'
                ? 'bg-accent/12 border-accent/60 text-accent shadow-[0_0_16px_-6px_var(--accent)]'
                : 'border-crimson/40 bg-crimson/[0.07] text-white/80'
            }`}
          >
            <span className="text-xs font-semibold">Fix my mistakes</span>
            <span className="text-[11px] font-mono text-white/50">
              {mistakes.length} spot{mistakes.length === 1 ? '' : 's'} from your hands {mode === 'review' ? '· back to drills' : '→'}
            </span>
          </button>
        )}

        {/* The spot */}
        <div className="mt-3 glass rounded-[14px] p-3.5 min-h-[300px]" data-testid="drill-card">
          {!drill ? (
            <div className="flex h-[268px] items-center justify-center px-6 text-center text-sm text-white/40">
              {mode === 'review' ? 'All fixed. Play more hands against the AI and new spots will show up here.' : 'Dealing…'}
            </div>
          ) : (
            <motion.div key={drill.hero.join('-') + drill.board.join('-')} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">{drillName}</span>
                {drill.pot !== undefined && (
                  <span className="flex items-center gap-2 text-xs text-white/60">
                    <ChipStack amount={drill.pot} bigBlind={2} size={16} />
                    Pot <span className="font-mono font-semibold text-white">${drill.pot}</span>
                    {drill.bet !== undefined && (
                      <>
                        <span className="text-white/25">·</span>
                        {drill.kind === 'review' ? 'To call' : 'Bet'} <span className="font-mono font-semibold text-accent">${drill.bet}</span>
                      </>
                    )}
                  </span>
                )}
              </div>
              <p className="mt-2 text-[15px] leading-snug text-white" data-testid="drill-prompt">{drill.prompt}</p>

              {/* Laid out like a table: them across from you, the board between. */}
              {drill.villain && (
                <div className="mt-3">
                  <Label>{twoHands ? 'Hand B' : 'Their hand'}</Label>
                  <div className="flex justify-center"><CardGroup cards={drill.villain} size={twoHands ? 'md' : 'sm'} overlap={false} /></div>
                </div>
              )}

              {drill.board.length > 0 && (
                <div className="mt-3 rounded-[12px] table-felt py-2.5">
                  <Label>Board</Label>
                  <div className="flex justify-center"><CardGroup cards={drill.board} size={drill.villain ? 'sm' : 'md'} overlap={false} /></div>
                </div>
              )}

              <div className="mt-3">
                <Label>{twoHands ? 'Hand A' : 'Your hand'}</Label>
                <div className="flex justify-center"><CardGroup cards={drill.hero} size={drill.villain ? 'md' : 'lg'} overlap={false} /></div>
              </div>
            </motion.div>
          )}
        </div>

        {/* Answers */}
        {drill && (
          <div className={`mt-3 grid gap-2 ${drill.options.length === 3 ? 'grid-cols-3' : drill.options.length === 4 ? 'grid-cols-4' : 'grid-cols-2'}`}>
            {drill.options.map((label, i) => {
              const picked = choice === i;
              const isAnswer = choice !== null && i === drill.answer;
              return (
                <button
                  key={label}
                  data-testid="drill-option"
                  onClick={() => answer(i)}
                  disabled={choice !== null}
                  className={`rounded-xl px-1 py-3 ${drill.options.length > 2 ? 'text-xs' : 'text-sm'} font-semibold leading-tight transition-all btn-glass disabled:cursor-default ${
                    isAnswer ? 'outline outline-2 outline-win !text-win' : picked ? 'outline outline-2 outline-crimson !text-crimson' : choice !== null ? 'opacity-40' : ''
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {/* Feedback */}
        <AnimatePresence>
          {drill && choice !== null && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              ref={feedbackRef}
              data-testid="drill-feedback"
              className={`mt-3 scroll-mb-24 glass rounded-[14px] p-4 border ${right ? 'border-win/30' : 'border-crimson/40'}`}
            >
              <p className={`text-[11px] font-semibold uppercase tracking-widest ${right ? 'text-win' : 'text-crimson'}`}>
                {right ? 'Correct' : 'Not quite'}
              </p>
              <p className="mt-1 text-xl font-semibold text-white">{drill.headline}</p>
              <p className="mt-2 text-sm leading-relaxed text-white/60">{drill.explanation}</p>
              {drill.reveal && (
                <div className="mt-3">
                  <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-widest text-white/40">{drill.reveal.label}</p>
                  <div className="flex flex-wrap gap-1">
                    <CardGroup cards={drill.reveal.cards} size="xs" overlap={false} className="flex-wrap gap-y-1" />
                  </div>
                </div>
              )}
              <button
                data-testid="drill-next"
                onClick={() => next(mode)}
                className="mt-4 w-full rounded-xl btn-primary py-3 text-sm font-semibold"
              >
                Next spot
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* What the coach has seen in real hands against the AI */}
        {leaks && <div className="mt-5"><LeakReport totals={leaks} /></div>}
      </div>
    </main>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-1.5 text-center text-[9px] font-semibold uppercase tracking-widest text-white/40">{children}</p>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-base font-semibold leading-none text-white">{value}</p>
      <p className="mt-1 text-[8px] font-semibold uppercase tracking-widest text-white/40">{label}</p>
    </div>
  );
}
