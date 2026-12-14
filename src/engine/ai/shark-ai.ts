import { AIPlayer } from './ai-player';
import { ActionRecord, ActionType, GameState, ValidAction } from '../types';
import { getValidActions } from '../betting';
import { DecisionSpot, SpotRead, readSpot, spotFromState } from '../coach';
import { random } from '../rng';

/**
 * Shark AI: plays from real equity, not just the rank of its hand.
 *
 * It reads each spot the way the coach does: equity against the hands the
 * opponents are likely to hold, compared with the price. On top of that it
 * raises its strong starting hands, bets its draws, bluffs at a sensible rate,
 * and sometimes calls down light so that betting into it is never free.
 */
export class SharkAI implements AIPlayer {
  difficulty = 'shark' as const;

  decide(state: GameState, playerIndex: number): ActionRecord {
    const acting = { ...state, currentPlayerIndex: playerIndex };
    const actions = getValidActions(acting);
    const player = state.players[playerIndex];
    const act = (type: ActionType, amount = 0): ActionRecord =>
      ({ playerId: playerIndex, type, amount, street: state.street, timestamp: Date.now() });
    if (actions.length === 0) return act('check');

    const spot = spotFromState(acting);
    const read = readSpot(spot, SAMPLES, random);
    const late = LATE.has(player.position);
    const choice = state.street === 'preflop'
      ? preflop(spot, read, late)
      : postflop(spot, read, late, ledPreflop(state, player.id));

    return resolve(choice, actions, spot, act);
  }
}

/** Runouts dealt per decision. Kept low: every AI turn in a hand runs back to back. */
const SAMPLES = 100;

const LATE = new Set(['BTN', 'CO']);

/** What the shark wants to do, before it is fitted to the legal actions. */
interface Choice {
  move: 'fold' | 'passive' | 'aggressive';
  /** Bet or raise size as a fraction of the pot (after calling, for a raise). */
  size?: number;
}

function preflop(spot: DecisionSpot, read: SpotRead, late: boolean): Choice {
  const tier = read.tier ?? 'weak';
  const price = read.needed;

  if (spot.aggressors > 0) {
    if (tier === 'premium') return random() < 0.7 ? { move: 'aggressive', size: 1 } : { move: 'passive' };
    if (tier === 'strong') return { move: 'passive' };
    // Speculative hands only continue cheaply and in position.
    if (tier === 'playable' && late && price < 0.28) return { move: 'passive' };
    return { move: 'fold' };
  }

  if (tier === 'premium' || tier === 'strong') return { move: 'aggressive', size: 0.75 + random() * 0.25 };
  if (tier === 'playable') {
    if (late && random() < 0.45) return { move: 'aggressive', size: 0.75 };
    return { move: 'passive' };
  }
  // Weak: take a free flop, steal now and then from late position, otherwise fold.
  if (spot.toCall === 0) return { move: 'passive' };
  if (late && spot.opponents <= 2 && random() < 0.15) return { move: 'aggressive', size: 0.75 };
  return { move: 'fold' };
}

function postflop(spot: DecisionSpot, read: SpotRead, late: boolean, ledPreflop: boolean): Choice {
  const { equity, needed, fair } = read;
  const river = spot.street === 'river';
  const value = Math.min(0.72, fair + 0.2);
  const headsUp = spot.opponents === 1;

  if (spot.toCall > 0) {
    if (equity >= value) return random() < 0.8 ? { move: 'aggressive', size: 0.6 + random() * 0.4 } : { move: 'passive' };
    // Raise some draws and medium hands as semi-bluffs while cards are still to come.
    if (!river && headsUp && equity >= 0.33 && equity < 0.55 && random() < 0.12) return { move: 'aggressive', size: 0.7 };
    // Before the river a draw can count on winning a little more when it hits.
    const threshold = river ? needed : needed * 0.9;
    if (equity >= threshold) return { move: 'passive' };
    // Close spots: call down some of the time so bluffing into the shark is not free.
    if (equity >= threshold - 0.08 && random() < 0.35) return { move: 'passive' };
    return { move: 'fold' };
  }

  if (equity >= fair + 0.12) {
    const roll = random();
    return { move: 'aggressive', size: roll < 0.3 ? 0.5 : roll < 0.75 ? 0.66 : 1 };
  }
  // Bluffs: follow through after raising preflop, and stab when few players are left.
  if (equity < fair - 0.1 && spot.opponents <= 2) {
    let rate = late ? 0.24 : 0.14;
    if (ledPreflop && spot.street === 'flop') rate = 0.5;
    if (river) rate *= 0.6;
    if (random() < rate) return { move: 'aggressive', size: 0.5 + random() * 0.25 };
  }
  return { move: 'passive' };
}

/** Did this player make the last raise before the flop? */
function ledPreflop(state: GameState, playerId: number): boolean {
  const raises = state.actionHistory.filter(a => a.street === 'preflop' && (a.type === 'raise' || a.type === 'bet' || a.type === 'allin'));
  return raises.length > 0 && raises[raises.length - 1].playerId === playerId;
}

function resolve(
  choice: Choice,
  actions: ValidAction[],
  spot: DecisionSpot,
  act: (type: ActionType, amount?: number) => ActionRecord,
): ActionRecord {
  const find = (type: ActionType) => actions.find(a => a.type === type);
  const passive = () => {
    const check = find('check');
    if (check) return act('check');
    const call = find('call') ?? find('allin');
    return call ? act(call.type, call.minAmount) : act('fold');
  };

  if (choice.move === 'fold') return find('fold') ? act('fold') : passive();
  if (choice.move === 'passive') return passive();

  const sizing = find('bet') ?? find('raise');
  if (sizing) {
    const base = sizing.type === 'raise' ? spot.toCall : 0;
    const wanted = Math.floor(base + (spot.pot + base) * (choice.size ?? 0.66));
    return act(sizing.type, Math.max(sizing.minAmount, Math.min(sizing.maxAmount, wanted)));
  }
  // No room for a normal bet or raise: the only aggressive option is the rest of the stack.
  const allin = find('allin');
  return allin ? act('allin', allin.minAmount) : passive();
}
