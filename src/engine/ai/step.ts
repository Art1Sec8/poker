import { ActionRecord, GameState } from '../types';
import { advanceStreet, getNextPlayerIndex, isHandOver, isStreetComplete, resolveShowdown } from '../game-state';
import { applyAction } from '../betting';
import { AIPlayer } from './ai-player';

/**
 * What happens next at the table without any human input:
 * an AI acts, the next street is dealt, the hand is settled, or nothing
 * ('wait': a human is to act, or the hand is already over).
 */
export type StepKind = 'action' | 'street' | 'showdown' | 'wait';

export function nextStep(state: GameState, ais: Map<number, AIPlayer>): StepKind {
  if (state.isHandComplete) return 'wait';
  if (isHandOver(state)) return 'showdown';
  if (isStreetComplete(state)) return 'street';
  const player = state.players[state.currentPlayerIndex];
  return !player || player.isHuman || !ais.has(player.id) ? 'wait' : 'action';
}

/** Apply one step. Splitting play into steps lets the table show AI actions one at a time. */
export function applyStep(state: GameState, kind: StepKind, ais: Map<number, AIPlayer>): GameState {
  if (kind === 'showdown') return resolveShowdown(state);
  if (kind === 'street') return advanceStreet(state);
  if (kind === 'wait') return state;

  const player = state.players[state.currentPlayerIndex];
  const action = ais.get(player.id)!.decide(state, state.currentPlayerIndex);
  let applied: GameState;
  try {
    applied = applyAction(state, action);
  } catch {
    // An AI produced an illegal action: give up the hand, or check if that is free.
    const fallback: ActionRecord = {
      playerId: player.id,
      type: state.players.some(p => p.currentBet > player.currentBet) ? 'fold' : 'check',
      amount: 0, street: state.street, timestamp: Date.now(),
    };
    applied = applyAction(state, fallback);
  }
  return { ...applied, currentPlayerIndex: getNextPlayerIndex(applied) };
}

/** Play every AI turn at once, stopping when a human must act or the hand ends. */
export function runAITurns(state: GameState, ais: Map<number, AIPlayer>): GameState {
  let current = state;
  for (let safety = 0; safety < 200; safety++) {
    const kind = nextStep(current, ais);
    if (kind === 'wait') break;
    try {
      current = applyStep(current, kind, ais);
    } catch {
      break;
    }
  }
  return current;
}

/** Pause before an AI acts, and before the next card when an AI acted last, in milliseconds. */
export const AI_ACTION_DELAY = 550;
export const STREET_DELAY = 450;
