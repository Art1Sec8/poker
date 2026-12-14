'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionRecord, ActionType, GameState, GameVariant, PlayerState,
} from '@/engine/types';
import { createNewHand, getNextPlayerIndex } from '@/engine/game-state';
import { applyAction, getValidActions } from '@/engine/betting';
import { createAIPlayer, AIPlayer } from '@/engine/ai/ai-player';
import { AI_NAMES, freeAvatars } from '@/lib/avatars';
import { AI_ACTION_DELAY, STREET_DELAY, applyStep, nextStep, runAITurns } from '@/engine/ai/step';

interface GameConfig {
  variant: GameVariant;
  smallBlind: number;
  bigBlind: number;
  buyIn: number;
  aiSeats: { difficulty: 'fish' | 'regular' | 'shark' | 'random' }[];
  /** Show AI actions one at a time with a short pause. On unless set to false. */
  paced?: boolean;
  /** The human player's avatar. */
  avatar?: number;
}

interface SessionStats {
  handsPlayed: number;
  handsWon: number;
  vpip: number; // voluntarily put $ in pot
  pfr: number;  // preflop raise
  aggressionFactor: number;
  consecutiveMistakes: number;
  totalBets: number;
  totalRaises: number;
  totalCalls: number;
  totalFolds: number;
}

export interface UseGameStateReturn {
  state: GameState | null;
  isPlayerTurn: boolean;
  validActions: ReturnType<typeof getValidActions>;
  performAction: (type: ActionType, amount?: number) => void;
  startNewHand: () => void;
  startGame: (config: GameConfig) => void;
  handHistory: GameState[];
  sessionStats: SessionStats;
  timerSeconds: number;
  isTimerRunning: boolean;
  /** Net chip change for the human in the most recently completed hand. */
  handResult: number | null;
  /** True when the game is over (human busted or only one player has chips). */
  isGameOver: boolean;
}

const TIMER_SECONDS = 30;

export function useGameState(): UseGameStateReturn {
  const [state, setState] = useState<GameState | null>(null);
  const [handHistory, setHandHistory] = useState<GameState[]>([]);
  const [timerSeconds, setTimerSeconds] = useState(TIMER_SECONDS);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [handResult, setHandResult] = useState<number | null>(null);
  const [isGameOver, setIsGameOver] = useState(false);
  const [sessionStats, setSessionStats] = useState<SessionStats>({
    handsPlayed: 0, handsWon: 0, vpip: 0, pfr: 0,
    aggressionFactor: 0, consecutiveMistakes: 0,
    totalBets: 0, totalRaises: 0, totalCalls: 0, totalFolds: 0,
  });

  const configRef = useRef<GameConfig | null>(null);
  const aiPlayersRef = useRef<Map<number, AIPlayer>>(new Map());
  const dealerIndexRef = useRef(0);
  const handNumberRef = useRef(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // Mirror of the countdown so the interval can decide when to auto-act without
  // running logic inside a setState updater (which would nest state updates).
  const secondsRef = useRef(TIMER_SECONDS);
  // Mirror of the latest state for use inside async callbacks (timer) and
  // stable callbacks, avoiding stale closures.
  const stateRef = useRef<GameState | null>(null);
  // Human chip count snapshot taken at the start of the current hand. Used to
  // compute the per-hand result regardless of where the hand completes.
  const handStartChipsRef = useRef(0);
  // Per-hand flags so VPIP/PFR are counted at most once per hand.
  const vpipThisHandRef = useRef(false);
  const pfrThisHandRef = useRef(false);
  // Always points at the latest performAction so the timer can route an
  // auto-action through the exact same pipeline as a manual one.
  const performActionRef = useRef<(type: ActionType, amount?: number) => void>(() => {});
  // AI pacing: whether it is on, which run is current, and the pending pause.
  const pacedRef = useRef(true);
  const runRef = useRef(0);
  const pauseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => () => {
    runRef.current++;
    if (pauseRef.current) clearTimeout(pauseRef.current);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    secondsRef.current = TIMER_SECONDS;
    setIsTimerRunning(false);
    setTimerSeconds(TIMER_SECONDS);
  }, []);

  const startTimer = useCallback(() => {
    clearTimer();
    secondsRef.current = TIMER_SECONDS;
    setTimerSeconds(TIMER_SECONDS);
    setIsTimerRunning(true);
    timerRef.current = setInterval(() => {
      const next = secondsRef.current - 1;
      secondsRef.current = next > 0 ? next : 0;
      setTimerSeconds(secondsRef.current);
      if (next > 0) return;

      // Countdown reached zero. Stop the timer, then auto-act OUTSIDE of any
      // setState updater so the action's own state updates (advance turn, run
      // AI, finish/record the hand, restart timer) don't nest. Fold if facing a
      // bet, otherwise check.
      clearTimer();
      const current = stateRef.current;
      if (current && !current.isHandComplete) {
        const player = current.players[current.currentPlayerIndex];
        if (player?.isHuman) {
          const acts = getValidActions(current);
          if (acts.some(a => a.type === 'fold')) {
            performActionRef.current('fold');
          } else if (acts.some(a => a.type === 'check')) {
            performActionRef.current('check');
          }
        }
      }
    }, 1000);
  }, [clearTimer]);

  const processAITurns = useCallback(
    (gameState: GameState): GameState => runAITurns(gameState, aiPlayersRef.current),
    [],
  );

  // Record a completed hand exactly once: push to history and compute the
  // human's net result from the chip snapshot taken at the start of the hand.
  const finishHand = useCallback((completed: GameState) => {
    setHandHistory(prev => [...prev, completed]);
    const human = completed.players.find(p => p.isHuman);
    const delta = (human?.chips ?? 0) - handStartChipsRef.current;
    setHandResult(delta);
    if (delta > 0) {
      setSessionStats(prev => ({ ...prev, handsWon: prev.handsWon + 1, consecutiveMistakes: 0 }));
    }
  }, []);

  // Hand over to the human, or record the finished hand.
  const settle = useCallback((settled: GameState) => {
    stateRef.current = settled;
    setState(settled);
    setAiBusy(false);
    if (settled.isHandComplete) {
      finishHand(settled);
    } else if (settled.players[settled.currentPlayerIndex]?.isHuman) {
      startTimer();
    }
  }, [startTimer, finishHand]);

  // Play the AI turns that follow. Normally one at a time with a pause, so the
  // table shows who did what; instantly when pacing is off (seeded test games).
  const runTable = useCallback((from: GameState) => {
    const run = ++runRef.current;
    if (!pacedRef.current) {
      settle(processAITurns(from));
      return;
    }
    const ais = aiPlayersRef.current;
    const advance = (current: GameState, afterAction: boolean) => {
      // Cards that follow a human action are dealt at once; only AI moves are paced.
      let now = current;
      let kind = nextStep(now, ais);
      while (!afterAction && (kind === 'street' || kind === 'showdown')) {
        now = applyStep(now, kind, ais);
        kind = nextStep(now, ais);
      }
      if (kind === 'wait') { settle(now); return; }
      stateRef.current = now;
      // While the table pauses before the next card nobody is "to act".
      setState(kind === 'action' ? now : { ...now, currentPlayerIndex: -1 });
      setAiBusy(true);
      pauseRef.current = setTimeout(() => {
        if (runRef.current !== run) return;
        let next: GameState;
        try { next = applyStep(now, kind, ais); } catch { settle(now); return; }
        advance(next, kind === 'action');
      }, kind === 'action' ? AI_ACTION_DELAY : STREET_DELAY);
    };
    advance(from, false);
  }, [processAITurns, settle]);

  // Shared post-action pipeline: advance the turn, then let the table play on.
  // Used by both performAction and the timeout auto-action.
  const commitState = useCallback((applied: GameState) => {
    runTable({ ...applied, currentPlayerIndex: getNextPlayerIndex(applied) });
  }, [runTable]);

  const startGame = useCallback((config: GameConfig) => {
    configRef.current = config;
    pacedRef.current = config.paced !== false;
    runRef.current++;
    setAiBusy(false);
    aiPlayersRef.current.clear();
    dealerIndexRef.current = 0;
    handNumberRef.current = 0;
    stateRef.current = null;
    setState(null);
    setHandResult(null);
    setIsGameOver(false);

    // Create AI players
    config.aiSeats.forEach((seat, i) => {
      const aiId = i + 1;
      aiPlayersRef.current.set(aiId, createAIPlayer(seat.difficulty));
    });

    setSessionStats({
      handsPlayed: 0, handsWon: 0, vpip: 0, pfr: 0,
      aggressionFactor: 0, consecutiveMistakes: 0,
      totalBets: 0, totalRaises: 0, totalCalls: 0, totalFolds: 0,
    });
    setHandHistory([]);
  }, []);

  const startNewHand = useCallback(() => {
    const config = configRef.current;
    if (!config) return;

    clearTimer();
    setHandResult(null);

    const aiAvatars = freeAvatars([config.avatar], config.aiSeats.length);
    const players: Omit<PlayerState, 'holeCards' | 'currentBet' | 'totalBetThisHand' | 'isActive' | 'position'>[] = [
      { id: 0, name: 'You', chips: config.buyIn, isHuman: true, isSittingOut: false, avatar: config.avatar },
      ...config.aiSeats.map((seat, i) => ({
        id: i + 1,
        name: AI_NAMES[i % AI_NAMES.length],
        chips: config.buyIn,
        isHuman: false,
        isSittingOut: false,
        avatar: aiAvatars[i],
        aiDifficulty: seat.difficulty === 'random' ? undefined : seat.difficulty as 'fish' | 'regular' | 'shark',
      })),
    ];

    // Preserve chip counts from previous hand
    if (stateRef.current) {
      const prevState = stateRef.current;
      players.forEach(p => {
        const prev = prevState.players.find(sp => sp.id === p.id);
        if (prev) p.chips = prev.chips;
      });
    }

    // Eliminate busted players (0 chips) — they are not dealt in, do not post
    // blinds, and do not occupy a seat for position/blind math.
    const survivors = players.filter(p => p.chips > 0);
    const humanChips = players.find(p => p.isHuman)?.chips ?? 0;

    // Game over: the human busted, or only one player still has chips.
    if (humanChips === 0 || survivors.length <= 1) {
      clearTimer();
      setIsGameOver(true);
      return;
    }

    handNumberRef.current++;
    // Rotate the dealer button among the remaining (re-indexed) seats.
    dealerIndexRef.current = (dealerIndexRef.current + 1) % survivors.length;

    // Snapshot human chips before blinds so the per-hand result is accurate
    // wherever the hand completes.
    handStartChipsRef.current = humanChips;
    vpipThisHandRef.current = false;
    pfrThisHandRef.current = false;

    const newState = createNewHand(
      survivors, config.variant, config.smallBlind, config.bigBlind,
      dealerIndexRef.current, handNumberRef.current,
    );

    setSessionStats(prev => ({ ...prev, handsPlayed: prev.handsPlayed + 1 }));

    // Play AI turns until it's the human's turn. A hand can complete before the
    // human ever acts (e.g. opponent folds preflop); settle() records it.
    runTable(newState);
  }, [runTable, clearTimer]);

  const performAction = useCallback((type: ActionType, amount: number = 0) => {
    const current = stateRef.current;
    if (!current || current.isHandComplete) return;
    const player = current.players[current.currentPlayerIndex];
    if (!player?.isHuman || nextStep(current, aiPlayersRef.current) !== 'wait') return;

    clearTimer();

    const action: ActionRecord = {
      playerId: player.id, type, amount, street: current.street, timestamp: Date.now(),
    };

    try {
      const applied = applyAction(current, action);

      // Update stats. VPIP/PFR are counted at most once per hand.
      setSessionStats(prev => {
        const updated = { ...prev };
        if (type === 'bet' || type === 'raise') { updated.totalBets++; updated.totalRaises++; }
        if (type === 'call') updated.totalCalls++;
        if (type === 'fold') updated.totalFolds++;
        if (current.street === 'preflop'
          && !vpipThisHandRef.current
          && (type === 'call' || type === 'bet' || type === 'raise' || type === 'allin')) {
          updated.vpip++;
          vpipThisHandRef.current = true;
        }
        if (current.street === 'preflop'
          && !pfrThisHandRef.current
          && (type === 'raise' || type === 'bet')) {
          updated.pfr++;
          pfrThisHandRef.current = true;
        }
        updated.aggressionFactor = updated.totalCalls > 0
          ? (updated.totalBets + updated.totalRaises) / updated.totalCalls
          : updated.totalBets + updated.totalRaises;
        return updated;
      });

      // Advance the turn, run AI, and complete/record the hand via the shared
      // pipeline (also used by the timeout auto-action).
      commitState(applied);
    } catch (e) {
      console.error('Action failed:', e);
    }
  }, [clearTimer, commitState]);

  // Keep the ref pointing at the latest performAction for the timer to use.
  useEffect(() => {
    performActionRef.current = performAction;
  }, [performAction]);

  const isPlayerTurn = state !== null && !aiBusy && !state.isHandComplete &&
    state.players[state.currentPlayerIndex]?.isHuman === true;

  const validActions = state && isPlayerTurn ? getValidActions(state) : [];

  return {
    state, isPlayerTurn, validActions, performAction,
    startNewHand, startGame, handHistory, sessionStats,
    timerSeconds, isTimerRunning, handResult, isGameOver,
  };
}
