'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useGame } from '@/context/GameContext';
import { useUI } from '@/context/UIContext';
import { useGameState } from '@/hooks/useGameState';
import { useCoach } from '@/hooks/useCoach';
import { useMathCoach } from '@/hooks/useMathCoach';
import { ReviewList, reviewSummary } from '@/components/play/HandReview';
import { seedRandom } from '@/engine/rng';
import { recordResult } from '@/lib/results';
import { stacksOf } from '@/lib/hand-history';
import { track } from '@/lib/usage';
import Link from 'next/link';
import { loadLeaks } from '@/lib/leaks';
import { loadMistakes } from '@/lib/mistakes';
import { loadAvatar, saveAvatar } from '@/lib/avatars';
import { AvatarPicker, SoundSwitch } from '@/components/ui/PlayerAvatar';
import { setSoundEnabled, soundEnabled } from '@/lib/sound';
import { useTableFeedback } from '@/hooks/useTableFeedback';
import { GameVariantToggle } from '@/components/shared/GameVariantToggle';
import { StakesSelector } from '@/components/shared/StakesSelector';
import { PokerTable } from '@/components/play/PokerTable';
import { BettingControls } from '@/components/play/BettingControls';
import { SessionStats } from '@/components/play/SessionStats';
import { CoachPanel, CoachHandReview } from '@/components/play/CoachPanel';
import { ActionType } from '@/engine/types';

type AIDifficulty = 'fish' | 'regular' | 'shark' | 'random';

export default function PlayPage() {
  const { variant } = useGame();
  const { setImmersive } = useUI();
  const game = useGameState();
  const coach = useCoach();
  const maths = useMathCoach();
  const [isSetup, setIsSetup] = useState(true);

  // Hide the bottom nav while seated at the table; restore it on the setup
  // screen and when leaving the page.
  useEffect(() => {
    setImmersive(!isSetup);
    return () => setImmersive(false);
  }, [isSetup, setImmersive]);
  const [numAI, setNumAI] = useState(2);
  const [aiDifficulty, setAIDifficulty] = useState<AIDifficulty>('shark');
  const [blinds, setBlinds] = useState({ small: 5, big: 10 });
  const [buyIn, setBuyIn] = useState(1000);
  const [showStats, setShowStats] = useState(false);
  const [avatar, setAvatar] = useState(1);
  const [sound, setSound] = useState(false);
  // Saved on this device, so only known after mount.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setAvatar(loadAvatar()); setSound(soundEnabled()); }, []);
  useTableFeedback(isSetup ? null : game.state, 0, game.isPlayerTurn);

  // What this sitting looked like, shown when the player gets up from the table.
  const session = useRef({ netBb: 0, hands: 0, decisions: 0, mistakes: 0 });
  const [summary, setSummary] = useState<{ hands: number; netBb: number; decisions: number; mistakes: number; toFix: number } | null>(null);

  function endSession() {
    const s = session.current;
    if (s.hands === 0) { setIsSetup(true); return; }
    const leaks = loadLeaks();
    setSummary({
      hands: s.hands,
      netBb: s.netBb,
      decisions: leaks.decisions - s.decisions,
      mistakes: leaks.mistakes - s.mistakes,
      toFix: loadMistakes().length,
    });
  }

  function handleStartGame() {
    const leaks = loadLeaks();
    session.current = { netBb: 0, hands: 0, decisions: leaks.decisions, mistakes: leaks.mistakes };
    // ?seed=<int> makes the deck and AI deterministic for this tab, so a game
    // replays identically. Used by the end-to-end tests. Solo play only: the
    // multiplayer server never seeds its RNG.
    const seedParam = new URLSearchParams(window.location.search).get('seed');
    const seed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) : null;
    seedRandom(seed);
    const aiSeats = Array.from({ length: numAI }, () => ({ difficulty: aiDifficulty }));
    game.startGame({
      variant,
      smallBlind: blinds.small,
      bigBlind: blinds.big,
      buyIn,
      aiSeats,
      // Seeded games are for tests: skip the pauses between AI actions.
      paced: seed === null,
      avatar,
    });
    setIsSetup(false);
  }

  // Start first hand after game setup
  useEffect(() => {
    if (!isSetup && !game.state) {
      game.startNewHand();
    }
  }, [isSetup, game.state]);

  // Clear coach review on new hand. This runs before the advice effect below so
  // the reset cannot discard the first live read of the new hand.
  useEffect(() => {
    if (game.state && !game.state.isHandComplete) {
      coach.clearReview();
      maths.startHand(game.state.handNumber);
    }
  }, [game.state?.handNumber]);

  // Get coach advice when it's player's turn
  useEffect(() => {
    if (game.isPlayerTurn && game.state && coach.coachEnabled) {
      maths.readLive(game.state);
      coach.getAdvice(game.state);
    }
  }, [game.isPlayerTurn, game.state?.street, game.state?.handNumber, coach.coachEnabled]);

  // Save hand history to localStorage
  useEffect(() => {
    if (game.state?.isHandComplete && game.handHistory.length > 0) {
      try {
        const existing = JSON.parse(localStorage.getItem('poker-hand-history') || '[]');
        const lastHand = game.handHistory[game.handHistory.length - 1];
        existing.push({
          timestamp: Date.now(),
          handNumber: lastHand.handNumber,
          variant: lastHand.variant,
          board: lastHand.board,
          players: lastHand.players.map(p => ({
            id: p.id, name: p.name, chips: p.chips,
            holeCards: p.holeCards, position: p.position, isActive: p.isActive,
            ...stacksOf(lastHand)[p.id],
          })),
          pot: lastHand.pot,
          actionHistory: lastHand.actionHistory,
          smallBlind: lastHand.smallBlind,
          bigBlind: lastHand.bigBlind,
          review: maths.review,
        });
        // Keep last 50 hands
        const trimmed = existing.slice(-50);
        localStorage.setItem('poker-hand-history', JSON.stringify(trimmed));
      } catch { /* ignore storage errors */ }
    }
  }, [game.state?.isHandComplete, game.handHistory.length]);

  // Keep a long-run record of results for the progress graph.
  const recordedHand = useRef<number | null>(null);
  useEffect(() => {
    if (!game.state?.isHandComplete) { recordedHand.current = null; return; }
    if (game.handResult === null || recordedHand.current === game.state.handNumber) return;
    recordedHand.current = game.state.handNumber;
    track('event', 'solo-hand');
    session.current.hands++;
    session.current.netBb += game.handResult / game.state.bigBlind;
    recordResult({ t: Date.now(), net: game.handResult, bb: game.state.bigBlind, variant: game.state.variant });
  }, [game.state?.isHandComplete, game.state?.handNumber, game.handResult]);

  // Verdicts can land just after the hand is saved; keep the saved copy current.
  useEffect(() => {
    if (!game.state?.isHandComplete || maths.review.length === 0) return;
    try {
      const saved = JSON.parse(localStorage.getItem('poker-hand-history') || '[]');
      const last = saved[saved.length - 1];
      if (last && last.handNumber === game.state.handNumber) {
        last.review = maths.review;
        localStorage.setItem('poker-hand-history', JSON.stringify(saved));
      }
    } catch { /* ignore storage errors */ }
  }, [maths.review, game.state?.isHandComplete, game.state?.handNumber]);

  const handleAction = useCallback((type: ActionType, amount?: number) => {
    // The maths coach grades every decision, whether or not live advice is on.
    if (game.state) maths.record(game.state, type, amount ?? 0);
    if (game.state && coach.coachEnabled) {
      coach.reviewAction(game.state, type, amount ?? 0);
    }
    game.performAction(type, amount);
  }, [game.state, game.performAction, coach, maths]);

  // Setup screen
  if (isSetup) {
    return (
      <main className="min-h-screen pb-24 pt-6">
        <div className="max-w-lg mx-auto px-4">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-3xl font-bold text-white">
              Play
            </h1>
            <GameVariantToggle />
          </div>

          <div className="space-y-4">
            {/* AI Opponents */}
            <div className="glass rounded-[14px] p-4">
              <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-3 block">
                AI Opponents
              </label>
              <div className="flex gap-2 mb-3">
                {[1, 2, 3, 4, 5].map(n => (
                  <button
                    key={n}
                    onClick={() => setNumAI(n)}
                    className={`flex-1 h-11 rounded-xl font-bold text-sm transition-all ${
                      numAI === n
                        ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                        : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-2 block">
                Difficulty
              </label>
              <div className="flex gap-2">
                {(['fish', 'regular', 'shark', 'random'] as AIDifficulty[]).map(d => (
                  <button
                    key={d}
                    onClick={() => setAIDifficulty(d)}
                    className={`flex-1 h-11 rounded-xl text-[13px] font-bold capitalize transition-all ${
                      aiDifficulty === d
                        ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                        : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            {/* Blinds & Buy-in */}
            <div className="glass rounded-[14px] p-4">
              <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-3 block">
                Blinds
              </label>
              <div className="flex gap-2 mb-3">
                {[{ s: 1, b: 2 }, { s: 5, b: 10 }, { s: 25, b: 50 }, { s: 50, b: 100 }].map(bl => (
                  <button
                    key={bl.s}
                    onClick={() => setBlinds({ small: bl.s, big: bl.b })}
                    className={`flex-1 h-11 rounded-xl text-[13px] font-bold transition-all ${
                      blinds.small === bl.s
                        ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                        : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {bl.s}/{bl.b}
                  </button>
                ))}
              </div>

              <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-2 block">
                Buy-in
              </label>
              <div className="flex gap-2">
                {[500, 1000, 2000, 5000].map(amt => (
                  <button
                    key={amt}
                    onClick={() => setBuyIn(amt)}
                    className={`flex-1 h-11 rounded-xl text-[13px] font-bold transition-all ${
                      buyIn === amt
                        ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                        : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    ${amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Avatar */}
            <div className="glass rounded-[14px] p-4">
              <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-3 block">
                Your avatar
              </label>
              <AvatarPicker value={avatar} onChange={a => { setAvatar(a); saveAvatar(a); }} />
              <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                <SoundSwitch on={sound} onChange={on => { setSound(on); setSoundEnabled(on); }} />
              </div>
            </div>

            <p className="text-center text-xs text-white/50">
              New to poker? <Link href="/help" className="font-semibold text-accent underline-offset-2 hover:underline">How to play</Link>
            </p>
          </div>

          {/* Start stays in reach above the tab bar, however far the settings scroll */}
          <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 bg-gradient-to-t from-[#06080b] via-[#06080b]/90 to-transparent px-4 pb-2 pt-6">
            <motion.button
              whileTap={{ scale: 0.98 }}
              onClick={handleStartGame}
              className="w-full h-14 rounded-[14px] font-display font-bold text-lg btn-primary"
            >
              Start Game
            </motion.button>
          </div>
        </div>
      </main>
    );
  }

  // Game screen
  if (!game.state) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-accent/50 animate-pulse">Loading...</div>
      </main>
    );
  }

  return (
    <main className="h-dvh overflow-hidden pt-2 flex flex-col pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {/* Stats overlay */}
      <SessionStats stats={game.sessionStats} isOpen={showStats} onToggle={() => setShowStats(!showStats)} />

      {/* Coach panel */}
      <CoachPanel
        enabled={coach.coachEnabled}
        onToggle={coach.toggleCoach}
        analysis={coach.analysis}
        isLoading={coach.isLoading}
        live={game.isPlayerTurn ? maths.live : null}
        showReview={game.state.isHandComplete}
      />

      {/* Hand number */}
      <div className="relative h-10 shrink-0 flex flex-col items-center justify-center">
        <div className="font-display text-sm font-bold text-white leading-tight">Hand #{game.state.handNumber}</div>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/45 leading-tight">
          {game.state.variant === 'plo' ? 'Pot-Limit Omaha' : 'No-Limit Hold’em'} &middot; {game.state.smallBlind}/{game.state.bigBlind}
        </div>
        <button
          onClick={endSession}
          className="absolute right-14 top-1/2 -translate-y-1/2 h-8 px-3 rounded-full bg-white/10 text-[11px] font-semibold text-white/70"
        >
          Exit
        </button>
      </div>

      {/* Poker table */}
      <div className="flex-1 min-h-0 px-2 pb-1 overflow-y-auto hide-scrollbar">
        <PokerTable
          state={game.state}
          timerSeconds={game.timerSeconds}
          isTimerRunning={game.isTimerRunning}
        />
      </div>

      {/* Coach hand review (shown between hand complete overlay and controls) */}
      <CoachHandReview
        enabled={coach.coachEnabled}
        handReview={coach.handReview}
        showReview={game.state.isHandComplete}
      />

      {/* Game over overlay */}
      <AnimatePresence>
        {game.isGameOver && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="px-4 mb-2"
          >
            <div className="glass rounded-[14px] p-4 text-center">
              <p className="text-accent font-bold text-lg mb-2">
                {(game.state!.players.find(p => p.isHuman)?.chips ?? 0) > 0 ? 'You Win!' : 'Game Over'}
              </p>
              <p className="text-sm text-mist/50 mb-3">
                {(game.state!.players.find(p => p.isHuman)?.chips ?? 0) > 0
                  ? 'You busted every opponent.'
                  : 'You are out of chips.'}
              </p>
              <button
                onClick={endSession}
                className="w-full py-3 rounded-xl font-bold text-sm btn-primary hover:shadow-lg hover:shadow-accent/20 transition-all"
              >
                See how it went
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hand complete overlay */}
      <AnimatePresence>
        {game.state.isHandComplete && !game.isGameOver && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="px-4 mb-2"
          >
            <div className="glass rounded-[14px] p-3.5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50 mb-1">
                Hand Complete
              </p>
              {game.state.showdownResult && (
                <p className="font-display text-[17px] font-bold text-white leading-snug mb-1">
                  {(() => {
                    const r = game.state!.showdownResult!;
                    const names = r.winners.map(w => (w.id === 0 ? 'You' : w.name));
                    const who = names.join(' & ');
                    const verb = names.length > 1 ? 'split' : names[0] === 'You' ? 'win' : 'wins';
                    if (r.wonByFold) return `${who} ${verb} — everyone else folded`;
                    // If winners hold different hands (main pot vs side pot), label
                    // each with their own hand instead of one shared description.
                    const distinct = new Set(r.winners.map(w => w.handDescription));
                    if (r.winners.length > 1 && distinct.size > 1) {
                      return r.winners
                        .map(w => `${w.id === 0 ? 'You' : w.name} ${w.id === 0 ? 'win' : 'wins'} with ${w.handDescription}`)
                        .join('; ');
                    }
                    return `${who} ${verb} with ${r.handDescription}`;
                  })()}
                </p>
              )}
              <p className={`font-display text-sm font-semibold mb-2.5 ${(game.handResult ?? 0) > 0 ? 'text-win' : (game.handResult ?? 0) < 0 ? 'text-[#ff9aab]' : 'text-white/60'}`}>
                {(() => {
                  const diff = game.handResult ?? 0;
                  if (diff > 0) return `You won $${diff}`;
                  if (diff < 0) return `You lost $${Math.abs(diff)}`;
                  return 'You broke even';
                })()}
              </p>
              {maths.review.length > 0 && (
                <div className="mb-2.5 rounded-[12px] border border-white/[0.07] bg-black/20 p-2 text-left">
                  <div className="flex items-baseline justify-between px-2 pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Coach review</span>
                    <span className="text-[10px] text-white/40">{reviewSummary(maths.review)}</span>
                  </div>
                  <div className="max-h-36 overflow-y-auto hide-scrollbar">
                    <ReviewList key={game.state.handNumber + '-' + maths.review.length} review={maths.review} />
                  </div>
                </div>
              )}
              <button
                onClick={() => game.startNewHand()}
                className="w-full h-12 rounded-[14px] font-display font-bold text-[17px] btn-primary active:translate-y-0.5 transition-all"
              >
                Deal Next Hand
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Session summary */}
      <AnimatePresence>
        {summary && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center"
          >
            <motion.div
              initial={{ y: 40 }}
              animate={{ y: 0 }}
              className="w-full max-w-md rounded-t-3xl border-t border-white/12 bg-[#0d1116] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:border"
              data-testid="session-summary"
            >
              <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-accent">Session</p>
              <p className={`mt-2 font-display text-[44px] font-semibold leading-none ${summary.netBb > 0 ? 'text-win' : summary.netBb < 0 ? 'text-[#ff9aab]' : 'text-white'}`}>
                {summary.netBb > 0 ? '+' : summary.netBb < 0 ? '\u2212' : ''}{Math.abs(summary.netBb).toFixed(1)}
                <span className="ml-2 text-base font-medium text-white/45">big blinds</span>
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <SummaryStat label="Hands" value={`${summary.hands}`} />
                <SummaryStat label="Decisions" value={`${summary.decisions}`} />
                <SummaryStat label="Mistakes" value={`${summary.mistakes}`} tone={summary.mistakes > 0 ? 'bad' : 'good'} />
              </div>
              <p className="mt-3 text-xs leading-relaxed text-white/50">
                {summary.mistakes === 0
                  ? 'The coach found no mistakes this session. Results swing with the cards; clean decisions are what lasts.'
                  : `The coach flagged ${summary.mistakes} decision${summary.mistakes === 1 ? '' : 's'}. Replaying them is the fastest way to stop repeating them.`}
              </p>
              {summary.toFix > 0 && (
                <Link href="/train?mode=review" className="mt-4 flex h-12 w-full items-center justify-center rounded-[14px] font-display text-base font-bold btn-primary">
                  Fix {summary.toFix} mistake{summary.toFix === 1 ? '' : 's'}
                </Link>
              )}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button onClick={() => setSummary(null)} className="h-11 rounded-[14px] text-sm font-semibold btn-glass">
                  {game.isGameOver ? 'Close' : 'Keep playing'}
                </button>
                <button onClick={() => { setSummary(null); setIsSetup(true); }} className="h-11 rounded-[14px] text-sm font-semibold btn-glass">
                  New game
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Betting controls */}
      {!game.state.isHandComplete && (
        <div className="px-4">
          <BettingControls
            validActions={game.validActions}
            pot={game.state.pot}
            committed={game.state.players[game.state.currentPlayerIndex]?.currentBet ?? 0}
            waitingFor={game.state.players[game.state.currentPlayerIndex]?.name}
            onAction={handleAction}
            disabled={!game.isPlayerTurn}
          />
        </div>
      )}
    </main>
  );
}

function SummaryStat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-xl bg-white/[0.04] py-2.5">
      <p className={`font-mono text-lg font-semibold leading-none ${tone === 'bad' ? 'text-[#ff9aab]' : tone === 'good' ? 'text-win' : 'text-white'}`}>{value}</p>
      <p className="mt-1.5 text-[8px] font-semibold uppercase tracking-widest text-white/40">{label}</p>
    </div>
  );
}
