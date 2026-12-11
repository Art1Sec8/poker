'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ActionRecord, Card, GameState, PlayerState } from '@/engine/types';
import { cardRank, cardSuit } from '@/engine/card';
import { findBestHand } from '@/engine/best-hand';
import { handCategoryName } from '@/engine/hand-evaluator';
import { CardGroup, PlayingCard } from '@/components/ui/PlayingCard';
import { ChipStack } from '@/components/play/Chips';

interface PokerTableProps {
  state: GameState;
  timerSeconds: number;
  isTimerRunning: boolean;
  /**
   * The local player's seat id. The player with this id is drawn at the bottom
   * ("hero"); everyone else is seated clockwise around the table. Omit for
   * single player, where the (only) human is the hero.
   */
  heroId?: number;
}

type Point = [number, number];

/** Opponent seat positions (% of the table box), clockwise from the hero's left. */
const SEAT_LAYOUTS: Record<number, Point[]> = {
  1: [[50, 9]],
  2: [[18, 20], [82, 20]],
  3: [[13, 27], [50, 9], [87, 27]],
  4: [[13, 61], [27, 10], [73, 10], [87, 61]],
  5: [[13, 61], [13, 27], [50, 9], [87, 27], [87, 61]],
};
const CENTER: Point = [50, 46];

function seatLayout(n: number): Point[] {
  if (SEAT_LAYOUTS[n]) return SEAT_LAYOUTS[n];
  // More opponents than a 6-max table: spread evenly around the rim.
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI / 2 + (2 * Math.PI * (i + 1)) / (n + 1);
    return [50 + 40 * Math.cos(a), 46 + 40 * Math.sin(a)] as Point;
  });
}

function toward(from: Point, to: Point, t: number): Point {
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
}

function getLastAction(state: GameState, playerId: number): ActionRecord | undefined {
  for (let i = state.actionHistory.length - 1; i >= 0; i--) {
    if (state.actionHistory[i].playerId === playerId && state.actionHistory[i].street === state.street) {
      return state.actionHistory[i];
    }
  }
  return undefined;
}

const ACTION_STYLES: Record<string, string> = {
  fold: 'bg-[#0a0d11]/90 text-white/45 ring-1 ring-white/10',
  check: 'bg-[#0a0d11]/90 text-white/85 ring-1 ring-white/20',
  call: 'bg-[#0a0d11]/90 text-white/85 ring-1 ring-white/20',
  bet: 'bg-[#0a0d11]/90 text-accent ring-1 ring-accent/50',
  raise: 'bg-[#0a0d11]/90 text-accent ring-1 ring-accent/50',
  allin: 'bg-accent text-[#02130f]',
};
const ACTION_NAMES: Record<string, string> = { allin: 'All-in' };

/** Each seat gets its own ring colour on an otherwise graphite avatar. */
const AVATAR_RINGS = ['#5fe9d0', '#8fb4ff', '#c7a6ff', '#e9c98a', '#ff9db0', '#9fe870'];

/** One-line read on an Omaha starting hand: suitedness, pairs, connectedness. */
function describePloStart(cards: Card[]): string {
  const suits = [0, 0, 0, 0];
  const ranks = new Map<number, number>();
  for (const c of cards) {
    suits[cardSuit(c)]++;
    ranks.set(cardRank(c), (ranks.get(cardRank(c)) ?? 0) + 1);
  }
  const suited = suits.filter(n => n >= 2).length;
  const parts = [suited === 2 ? 'Double-suited' : suited === 1 ? 'Single-suited' : 'Rainbow'];
  const pairs = [...ranks.values()].filter(n => n === 2).length;
  if ([...ranks.values()].some(n => n >= 3)) parts.push('Trips in hand');
  else if (pairs === 2) parts.push('Double-paired');
  else if (pairs === 1) parts.push('Paired');
  const unique = [...ranks.keys()].sort((a, b) => a - b);
  if (unique.length === 4) {
    const span = unique[3] - unique[0];
    if (span === 3) parts.push('Rundown');
    else if (span === 4) parts.push('Gapped rundown');
  }
  return parts.join(' · ');
}

export function PokerTable({ state, timerSeconds, isTimerRunning, heroId }: PokerTableProps) {
  // The hero is the local player. In multiplayer every player is human, so we
  // must pick the hero by seat id; single player falls back to the lone human.
  const hero = heroId !== undefined
    ? state.players.find(p => p.id === heroId)
    : state.players.find(p => p.isHuman);
  // A hero who busted out (chips === 0) is filtered from gameState.players on
  // subsequent hands. They're still seated in the room, so show a spectating
  // indicator rather than silently dropping their seat.
  const heroBustedSpectating = heroId !== undefined && !hero;
  const heroIdx = hero ? state.players.indexOf(hero) : -1;
  // Seat opponents in table order starting from the hero's left.
  const opponents = hero
    ? [...state.players.slice(heroIdx + 1), ...state.players.slice(0, heroIdx)]
    : state.players;
  const cardCount = state.variant === 'plo' ? 4 : 2;
  const seats = seatLayout(opponents.length);

  // Shrink the hero's cards on short screens so seats don't collide.
  const boxRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setCompact(entry.contentRect.height < 500 || entry.contentRect.width < 330));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const winners = useMemo(() => {
    const m = new Map<number, number>();
    if (state.isHandComplete) for (const w of state.showdownResult?.winners ?? []) m.set(w.id, w.amount);
    return m;
  }, [state.isHandComplete, state.showdownResult]);
  const wentToShowdown = state.isHandComplete && !!state.showdownResult && !state.showdownResult.wonByFold;

  // Which cards make each visible hand. During play only the hero's is known.
  const bestByPlayer = new Map<number, ReturnType<typeof findBestHand>>();
  for (const p of state.players) {
    if (!p.isActive || p.holeCards.length === 0) continue;
    if (p === hero || wentToShowdown) bestByPlayer.set(p.id, findBestHand(state.variant, p.holeCards, state.board));
  }

  const heroBest = hero ? bestByPlayer.get(hero.id) ?? null : null;
  // Board highlight: the winning five at showdown, otherwise the hero's current hand.
  const boardHighlight: Card[] = wentToShowdown
    ? [...winners.keys()].flatMap(id => bestByPlayer.get(id)?.cards ?? [])
    : heroBest?.cards ?? [];

  const heroHint = hero && hero.isActive && hero.holeCards.length > 0
    ? heroBest?.result.description ?? (state.variant === 'plo' && hero.holeCards.length === 4 ? describePloStart(hero.holeCards) : null)
    : null;

  return (
    <div ref={boxRef} className="relative w-full h-full max-w-[460px] mx-auto" style={{ minHeight: 400, maxHeight: 760 }}>
      {/* Rail, felt and printed betting line */}
      <div className="absolute inset-x-0 top-[3%] bottom-[5%] table-rail rounded-[9999px]" />
      <div className="absolute inset-x-[11px] top-[calc(3%+11px)] bottom-[calc(5%+11px)] table-felt rounded-[9999px]" />
      <div className="absolute inset-x-[13%] top-[14%] bottom-[17%] table-line rounded-[9999px]" />
      <div className="absolute left-1/2 top-[62%] -translate-x-1/2 font-display font-light tracking-[0.6em] pl-[0.6em] text-accent/[0.14] text-lg pointer-events-none select-none" aria-hidden>
        {state.variant === 'plo' ? 'OMAHA' : 'HOLD’EM'}
      </div>

      {/* Pot */}
      <div className="absolute top-[31%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-1">
        <div className="text-[9px] font-medium uppercase tracking-[0.32em] pl-[0.32em] text-accent/90" data-testid="street">{state.street}</div>
        <div className="flex items-end gap-2 rounded-full bg-[#0a0d11]/70 backdrop-blur ring-1 ring-white/10 pl-2.5 pr-4 py-1.5">
          {state.pot > 0 && <ChipStack amount={state.pot} bigBlind={state.bigBlind} size={16} />}
          <motion.span
            key={state.pot}
            initial={{ scale: 1.25 }}
            animate={{ scale: 1 }}
            className="font-display font-semibold text-xl text-white leading-none pb-0.5"
          >
            <span className="font-sans text-[9px] font-medium text-white/45 mr-2 tracking-[0.25em]">POT</span>
            <span data-testid="pot">${state.pot}</span>
          </motion.span>
        </div>
      </div>

      {/* Board: five slots, cards land in them */}
      <div className="absolute top-[46.5%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex gap-1">
        {[0, 1, 2, 3, 4].map(i => {
          const card = state.board[i];
          const used = card !== undefined && boardHighlight.includes(card);
          return (
            <div key={i} className="relative rounded-[7px] border border-white/[0.07] bg-black/20" style={{ width: compact ? 44 : 48, height: compact ? 62 : 68 }}>
              {card !== undefined && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <PlayingCard
                    key={card}
                    card={card}
                    size="sm"
                    delay={i < 3 ? i * 0.09 : 0}
                    winner={used}
                    dimmed={wentToShowdown && boardHighlight.length > 0 && !used}
                    className={compact ? 'scale-[0.92]' : ''}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Opponents */}
      {opponents.map((opp, i) => {
        const idx = state.players.indexOf(opp);
        const pos = seats[i];
        // Side seats push their chips inward, clear of the board; top seats toward the pot.
        const side = pos[0] < 30 || pos[0] > 70;
        const bet: Point = side
          ? [pos[0] < 50 ? 27 : 73, pos[1] < 50 ? pos[1] + 9 : pos[1] - 3]
          : toward(pos, CENTER, 0.3);
        return (
          <div key={opp.id}>
            <div className="absolute z-20 -translate-x-1/2 -translate-y-1/2" style={{ left: `${pos[0]}%`, top: `${pos[1]}%` }}>
              <OpponentSeat
                player={opp}
                isActive={!state.isHandComplete && state.currentPlayerIndex === idx}
                reveal={wentToShowdown}
                isDealer={state.dealerIndex === idx}
                cardCount={cardCount}
                timerSeconds={timerSeconds}
                isTimerRunning={isTimerRunning && state.currentPlayerIndex === idx}
                lastAction={getLastAction(state, opp.id)}
                wonAmount={winners.get(opp.id)}
                best={bestByPlayer.get(opp.id) ?? null}
              />
            </div>
            <BetChips amount={state.isHandComplete ? 0 : opp.currentBet} bigBlind={state.bigBlind} pos={bet} />
          </div>
        );
      })}

      {/* Hero (local player, bottom centre) */}
      {hero && (
        <>
          <BetChips amount={state.isHandComplete ? 0 : hero.currentBet} bigBlind={state.bigBlind} pos={[50, compact ? 64 : 67]} />
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center">
            <AnimatePresence mode="wait">
              {winners.has(hero.id) ? (
                <WinBadge key="win" amount={winners.get(hero.id)!} />
              ) : heroHint ? (
                <motion.div
                  key={heroHint}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  data-testid="hero-hand"
                  className="mb-2 max-w-[300px] truncate rounded-full bg-[#0a0d11]/85 backdrop-blur border border-accent/35 px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-accent"
                >
                  {heroHint}
                </motion.div>
              ) : null}
            </AnimatePresence>

            {hero.isActive && hero.holeCards.length > 0 ? (
              <CardGroup
                cards={hero.holeCards}
                size={compact ? 'sm' : 'md'}
                overlap={false}
                // At showdown the ring means "winning hand", so a losing hero gets none.
                highlight={wentToShowdown && !winners.has(hero.id) ? undefined : heroBest?.cards.filter(c => hero.holeCards.includes(c))}
                dimOthers={wentToShowdown}
              />
            ) : (
              <div className="h-[68px] flex items-center text-xs font-semibold uppercase tracking-widest text-white/50">
                {hero.holeCards.length > 0 || state.actionHistory.some(a => a.playerId === hero.id && a.type === 'fold') ? 'Folded' : ''}
              </div>
            )}

            <div
              className={`-mt-2 relative z-10 flex items-center gap-2 rounded-full pl-1 pr-4 py-1 border transition-colors ${
                !state.isHandComplete && state.currentPlayerIndex === heroIdx
                  ? 'bg-[#0a0d11] border-accent to-act'
                  : 'bg-[#0a0d11]/85 border-white/12 backdrop-blur'
              }`}
            >
              <Avatar
                player={hero}
                size={34}
                isDealer={state.dealerIndex === heroIdx}
                timer={isTimerRunning && state.currentPlayerIndex === heroIdx ? timerSeconds : null}
              />
              <div className="leading-tight">
                <div className="text-[10px] font-medium uppercase tracking-wider text-white/55 truncate max-w-[110px]">{hero.name}</div>
                <div className="font-display text-[15px] font-semibold text-white">${hero.chips}</div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Busted hero: no active seat this hand, show spectating state */}
      {heroBustedSpectating && (
        <div className="absolute bottom-[2%] left-1/2 -translate-x-1/2 z-20">
          <div className="glass rounded-[14px] px-5 py-2.5 text-center">
            <p className="text-sm font-bold text-white">Busted</p>
            <p className="text-[10px] text-white/50 uppercase tracking-widest">Spectating</p>
          </div>
        </div>
      )}
    </div>
  );
}

function BetChips({ amount, bigBlind, pos }: { amount: number; bigBlind: number; pos: Point }) {
  return (
    <AnimatePresence>
      {amount > 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.4 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.4, left: '50%', top: '33%' }}
          transition={{ duration: 0.25 }}
          className="absolute z-10 -translate-x-1/2 -translate-y-1/2 flex items-end gap-1.5 rounded-full bg-[#0a0d11]/70 ring-1 ring-white/10 pl-1.5 pr-2.5 py-0.5"
          style={{ left: `${pos[0]}%`, top: `${pos[1]}%` }}
        >
          <ChipStack amount={amount} bigBlind={bigBlind} size={14} />
          <span className="font-display text-[12px] font-semibold text-white pb-px">${amount}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function WinBadge({ amount }: { amount: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.7 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 16 }}
      className="mb-1.5 rounded-full bg-win px-3 py-0.5 font-display text-[13px] font-semibold text-[#02130f] shadow-[0_0_22px_rgba(111,242,180,0.75)] whitespace-nowrap"
    >
      +${amount}
    </motion.div>
  );
}

function Avatar({ player, size, isDealer, timer }: { player: PlayerState; size: number; isDealer: boolean; timer: number | null }) {
  const ring = AVATAR_RINGS[player.id % AVATAR_RINGS.length];
  const r = size / 2 - 2;
  const circ = 2 * Math.PI * r;
  return (
    <div
      className="relative shrink-0 rounded-full flex items-center justify-center font-display font-semibold"
      style={{
        width: size, height: size, fontSize: size * 0.4,
        background: 'radial-gradient(circle at 30% 25%, #3a444f, #151a20 70%)',
        boxShadow: `0 0 0 1.5px ${ring}, 0 0 0 3.5px #0a0d11, 0 6px 14px rgba(0,0,0,0.7)`,
        color: ring,
      }}
    >
      {player.name.charAt(0).toUpperCase()}
      {isDealer && (
        <div className="absolute -left-2 -top-1 z-20 w-[18px] h-[18px] rounded-full bg-white text-[#0a0d11] text-[9px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(255,255,255,0.5)]" title="Dealer">
          D
        </div>
      )}
      {timer !== null && (
        <svg className="absolute inset-0 -rotate-90" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="3.5" />
          <circle
            cx={size / 2} cy={size / 2} r={r} fill="none"
            stroke={timer <= 8 ? 'var(--crimson)' : 'var(--accent)'}
            strokeWidth="3.5" strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - Math.max(0, Math.min(1, timer / 30)))}
            style={{ transition: 'stroke-dashoffset 1s linear' }}
          />
        </svg>
      )}
    </div>
  );
}

function OpponentSeat({
  player, isActive, reveal, isDealer, cardCount, timerSeconds, isTimerRunning, lastAction, wonAmount, best,
}: {
  player: PlayerState;
  isActive: boolean;
  reveal: boolean;
  isDealer: boolean;
  cardCount: number;
  timerSeconds: number;
  isTimerRunning: boolean;
  lastAction?: ActionRecord;
  wonAmount?: number;
  best: ReturnType<typeof findBestHand>;
}) {
  const folded = !player.isActive;
  const showFaces = reveal && player.isActive && player.holeCards.length > 0;
  const won = wonAmount !== undefined;

  return (
    <div className={`relative flex flex-col items-center w-[88px] ${folded ? 'opacity-45 saturate-50' : ''}`}>
      <div className="relative h-[44px] flex items-end justify-center">
        {showFaces ? (
          <CardGroup
            cards={player.holeCards}
            size="xs"
            overlap
            highlight={won ? best?.cards.filter(c => player.holeCards.includes(c)) : undefined}
            dimOthers
          />
        ) : (
          <Avatar player={player} size={44} isDealer={isDealer} timer={isActive && isTimerRunning ? timerSeconds : null} />
        )}
        {/* Face-down hand fanned beside the avatar. The server never sends
            opponents' real cards during a hand, so these are just backs. */}
        {!folded && !showFaces && (
          <div className="absolute left-[78%] top-[14%] flex" aria-label={`${cardCount} hidden cards`}>
            {Array.from({ length: cardCount }, (_, i) => (
              <div
                key={i}
                className="card-back rounded-[3px]"
                style={{
                  width: 17, height: 24, marginLeft: i === 0 ? 0 : -10,
                  transform: `rotate(${(i - (cardCount - 1) / 2) * 9}deg) translateY(${Math.abs(i - (cardCount - 1) / 2) * 1.5}px)`,
                }}
              />
            ))}
          </div>
        )}
        <AnimatePresence>
          {won && (
            <div className="absolute left-1/2 -top-7 -translate-x-1/2 z-30">
              <WinBadge amount={wonAmount!} />
            </div>
          )}
        </AnimatePresence>
      </div>

      <div
        className={`-mt-2 relative z-10 w-full rounded-[10px] px-1.5 py-1 text-center border transition-colors ${
          won
            ? 'bg-[#0a0d11] border-win shadow-[0_0_20px_rgba(111,242,180,0.55)]'
            : isActive
              ? 'bg-[#0a0d11] border-accent to-act'
              : 'bg-[#0a0d11]/85 border-white/12 backdrop-blur'
        }`}
      >
        <div className="text-[10px] font-medium uppercase tracking-wider text-white/55 truncate leading-tight">{player.name}</div>
        <div className="font-display text-[13px] font-semibold text-white leading-tight">${player.chips}</div>
        {showFaces && best && (
          <div className={`text-[10px] font-bold leading-tight truncate ${won ? 'text-win' : 'text-white/50'}`} title={best.result.description}>
            {handCategoryName(best.result.category)}
          </div>
        )}
      </div>

      {/* Hangs below the seat so the pod itself never changes size */}
      <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1.5 z-20 flex flex-col items-center gap-1">
        {lastAction && !showFaces && (
          <motion.div
            key={`${lastAction.type}-${lastAction.timestamp}`}
            initial={{ opacity: 0, y: -4, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full whitespace-nowrap ${ACTION_STYLES[lastAction.type] ?? 'bg-black/40 text-white/70'}`}
          >
            {ACTION_NAMES[lastAction.type] ?? lastAction.type}
          </motion.div>
        )}
      </div>
    </div>
  );
}
