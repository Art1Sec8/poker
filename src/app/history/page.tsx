'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HandReplay, type SavedHand as ReplayHand } from '@/components/play/HandReplay';
import { CardGroup } from '@/components/ui/PlayingCard';
import { LeakReport, ReviewList, reviewSummary } from '@/components/play/HandReview';
import { LeakTotals, Verdict, emptyLeakTotals } from '@/engine/coach';
import { clearLeaks, loadLeaks } from '@/lib/leaks';
import { clearMistakes, loadMistakes } from '@/lib/mistakes';
import { HandResult, clearResults, loadResults } from '@/lib/results';
import { StreetSolve } from '@/components/play/StreetSolve';
import { ResultsCard } from '@/components/play/ResultsCard';

interface SavedHand extends ReplayHand {
  /** The coach's verdict on each of the player's decisions. Absent on older hands. */
  review?: Verdict[];
  /** Family-table hands: the seat that was this player, and the room code. */
  heroId?: number;
  table?: string;
}

export default function HistoryPage() {
  const [hands, setHands] = useState<SavedHand[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [leaks, setLeaks] = useState<LeakTotals>(emptyLeakTotals);
  const [mistakeCount, setMistakeCount] = useState(0);
  const [results, setResults] = useState<HandResult[]>([]);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('poker-hand-history') || '[]');
      setHands(stored.reverse()); // newest first
      setLeaks(loadLeaks());
      setMistakeCount(loadMistakes().length);
      setResults(loadResults());
    } catch {
      setHands([]);
    }
  }, []);

  function handleClear() {
    localStorage.removeItem('poker-hand-history');
    clearLeaks();
    clearMistakes();
    clearResults();
    setMistakeCount(0);
    setResults([]);
    setLeaks(emptyLeakTotals());
    setHands([]);
    setSelectedIndex(null);
  }

  return (
    <main className="min-h-screen pb-24 pt-6">
      <div className="max-w-lg mx-auto px-4">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-mist">
            Hand History
          </h1>
          {hands.length > 0 && (
            <button
              onClick={handleClear}
              className="text-[10px] text-red-400/60 hover:text-red-400 uppercase tracking-widest font-semibold"
            >
              Clear All
            </button>
          )}
        </div>

        {/* Replay view */}
        <AnimatePresence mode="wait">
          {selectedIndex !== null && hands[selectedIndex] && (
            <motion.div
              key="replay"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <HandReplay
                hand={hands[selectedIndex]}
                onClose={() => setSelectedIndex(null)}
              />
              {(['turn', 'river'] as const).map(street => (
                <StreetSolve
                  key={`${hands[selectedIndex].timestamp}-${street}`}
                  street={street}
                  hand={hands[selectedIndex]}
                  heroId={hands[selectedIndex].heroId ?? hands[selectedIndex].players.find(p => p.name === 'You')?.id ?? -1}
                />
              ))}
              {(hands[selectedIndex].review?.length ?? 0) > 0 && (
                <div className="glass mt-3 rounded-[14px] p-3">
                  <div className="flex items-baseline justify-between px-2 pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-accent/70">Coach review</span>
                    <span className="text-[10px] text-white/40">{reviewSummary(hands[selectedIndex].review!)}</span>
                  </div>
                  <ReviewList review={hands[selectedIndex].review!} startOpen />
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Hand list */}
        {selectedIndex === null && (
          <div className="space-y-2">
            <ResultsCard results={results} />
            {hands.length > 0 && <LeakReport totals={leaks} mistakes={mistakeCount} />}
            {hands.length === 0 ? (
              <div className="glass rounded-[14px] p-8 text-center">
                <svg viewBox="0 0 24 24" className="mx-auto mb-3 h-7 w-7 text-accent/70" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v4h4" /><path d="M12 7.5V12l3 2" />
                </svg>
                <p className="text-sm text-mist/40">No hands played yet.</p>
                <p className="text-[10px] text-mist/25 mt-1">
                  Play some hands in the Play tab and they&apos;ll appear here.
                </p>
              </div>
            ) : (
              hands.map((hand, i) => {
                const humanPlayer = hand.players.find(p => (hand.heroId !== undefined ? p.id === hand.heroId : p.name === 'You'));
                const actionCount = hand.actionHistory.length;
                const mistakes = (hand.review ?? []).filter(v => v.grade === 'mistake').length;

                return (
                  <motion.div
                    key={hand.timestamp}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.03 }}
                  >
                    <button
                      onClick={() => setSelectedIndex(i)}
                      className="w-full glass rounded-[14px] p-3 text-left hover:border-accent/30 transition-all group"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-accent">#{hand.handNumber}</span>
                          <span className="text-[9px] text-accent/40 uppercase tracking-wider">{hand.variant}</span>
                          {hand.table && <span className="text-[9px] text-white/40 uppercase tracking-wider">Family</span>}
                          {mistakes > 0 && (
                            <span className="rounded-full bg-crimson/15 px-1.5 py-px text-[9px] font-semibold text-crimson">
                              {mistakes} mistake{mistakes === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                        <span className="text-[9px] text-mist/40">
                          Pot ${hand.pot} · {actionCount} actions · {new Date(hand.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Hero cards */}
                        {humanPlayer && humanPlayer.holeCards.length > 0 && (
                          <CardGroup cards={humanPlayer.holeCards} size="xs" overlap={false} />
                        )}
                        {/* Board */}
                        {hand.board.length > 0 && (
                          <>
                            <span className="h-6 w-px bg-white/10" />
                            <CardGroup cards={hand.board} size="xs" overlap={false} />
                          </>
                        )}
                      </div>
                    </button>
                  </motion.div>
                );
              })
            )}
          </div>
        )}
      </div>
    </main>
  );
}
