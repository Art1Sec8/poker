'use client';

import { useEffect, useRef } from 'react';
import { GameState } from '@/engine/types';
import { buzz, playSound } from '@/lib/sound';

/**
 * Sound and touch feedback for a table: cards landing, chips going in, your
 * turn, and winning a pot. Works from state changes alone, so the solo table
 * and the family table share it.
 */
export function useTableFeedback(state: GameState | null, heroId: number | undefined, isMyTurn: boolean): void {
  const seen = useRef({ hand: -1, actions: 0, board: 0, done: false });

  useEffect(() => {
    if (!state) return;
    const prev = seen.current;
    const fresh = prev.hand !== state.handNumber;
    if (fresh) playSound('card');

    const from = fresh ? state.actionHistory.length : prev.actions;
    const latest = state.actionHistory[state.actionHistory.length - 1];
    if (state.actionHistory.length > from && latest) {
      playSound(latest.type === 'fold' ? 'fold' : latest.type === 'check' ? 'check' : 'chips');
    }
    if (!fresh && state.board.length > prev.board) playSound('card');

    if (state.isHandComplete && (fresh || !prev.done)) {
      const won = state.showdownResult?.winners.some(w => w.id === heroId);
      if (won) { playSound('win'); buzz([18, 60, 18]); }
    }
    seen.current = { hand: state.handNumber, actions: state.actionHistory.length, board: state.board.length, done: state.isHandComplete };
  }, [state, heroId]);

  // A nudge when the action reaches you.
  useEffect(() => {
    if (isMyTurn) { playSound('turn'); buzz(22); }
  }, [isMyTurn]);
}
