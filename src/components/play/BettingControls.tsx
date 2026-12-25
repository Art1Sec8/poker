'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ActionType, ValidAction } from '@/engine/types';

interface BettingControlsProps {
  validActions: ValidAction[];
  pot: number;
  /** Chips the player already has in front of them this street, so a raise can be shown as a total. */
  committed?: number;
  /** Whose turn it is when it is not the player's, shown in place of the buttons' hint. */
  waitingFor?: string;
  onAction: (type: ActionType, amount?: number) => void;
  disabled: boolean;
}

export function BettingControls({ validActions, pot, committed = 0, waitingFor, onAction, disabled }: BettingControlsProps) {
  const canFold = validActions.some(a => a.type === 'fold');
  const canCheck = validActions.some(a => a.type === 'check');
  const canCall = validActions.find(a => a.type === 'call');
  const canBet = validActions.find(a => a.type === 'bet');
  const canRaise = validActions.find(a => a.type === 'raise');
  const canAllin = validActions.find(a => a.type === 'allin');
  const raiseOrBet = canRaise || canBet;

  const [raiseAmount, setRaiseAmount] = useState(raiseOrBet?.minAmount ?? 0);
  const [showSlider, setShowSlider] = useState(false);

  useEffect(() => {
    if (raiseOrBet) setRaiseAmount(raiseOrBet.minAmount);
  }, [raiseOrBet?.minAmount]);

  // Keyboard shortcuts
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (disabled) return;
    const owed = canCall?.minAmount ?? 0;
    const shortcut = (fraction: number) => raiseOrBet
      ? Math.min(raiseOrBet.maxAmount, Math.max(raiseOrBet.minAmount, owed + Math.floor((pot + owed) * fraction)))
      : 0;
    switch (e.key.toLowerCase()) {
      case 'f': if (canFold) onAction('fold'); break;
      case 'c': canCheck ? onAction('check') : canCall && onAction('call', canCall.minAmount); break;
      case 'r':
        if (raiseOrBet) {
          setShowSlider(true);
        }
        break;
      case '1': if (raiseOrBet) onAction(raiseOrBet.type, raiseOrBet.minAmount); break;
      case '2': if (raiseOrBet) onAction(raiseOrBet.type, shortcut(0.5)); break;
      case '3': if (raiseOrBet) onAction(raiseOrBet.type, shortcut(0.67)); break;
      case '4': if (raiseOrBet) onAction(raiseOrBet.type, shortcut(1)); break;
      case '5': if (canAllin) onAction('allin', canAllin.minAmount); break;
    }
  }, [disabled, canFold, canCheck, canCall, raiseOrBet, canAllin, pot, onAction]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const waiting = disabled && waitingFor ? (
    <p className="mb-1.5 flex items-center justify-center gap-2 text-center text-[12px] text-white/55" data-testid="waiting-for" aria-live="polite">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
      Waiting for <span className="font-semibold text-white/85">{waitingFor}</span>
    </p>
  ) : null;

  if (validActions.length === 0) return waiting;

  // Amounts are the chips the player adds. A raise of "half pot" is a call plus
  // half of what the pot would then be.
  const toCall = canCall?.minAmount ?? 0;
  const sized = (fraction: number) => raiseOrBet
    ? Math.min(raiseOrBet.maxAmount, Math.max(raiseOrBet.minAmount, toCall + Math.floor((pot + toCall) * fraction)))
    : 0;
  const presets = (raiseOrBet ? [
    { label: 'Min', amount: raiseOrBet.minAmount },
    { label: '1/2', amount: sized(0.5) },
    { label: '2/3', amount: sized(0.67) },
    { label: 'Pot', amount: sized(1) },
  ] : []).filter((p, i, all) => all.findIndex(o => o.amount === p.amount) === i);
  /** What the player's bet will stand at on this street. */
  const total = (amount: number) => committed + amount;

  // Fine steps for thumbs: about a twentieth of the pot, rounded to a chip size.
  const step = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000].find(v => v >= pot / 20) ?? 1000;
  const nudge = (by: number) => {
    if (!raiseOrBet) return;
    setRaiseAmount(a => Math.min(raiseOrBet.maxAmount, Math.max(raiseOrBet.minAmount, a + by)));
  };
  const stepBtn = 'h-10 w-12 shrink-0 rounded-xl bg-white/[0.06] text-xl font-semibold leading-none text-white ring-1 ring-white/10 active:scale-95 disabled:opacity-30';

  const fill = raiseOrBet && raiseOrBet.maxAmount > raiseOrBet.minAmount
    ? ((raiseAmount - raiseOrBet.minAmount) / (raiseOrBet.maxAmount - raiseOrBet.minAmount)) * 100
    : 100;
  const btn = 'flex-1 min-w-0 h-14 rounded-[14px] font-display font-semibold text-[16px] leading-none transition-all active:scale-[0.97] disabled:opacity-30 disabled:saturate-0';
  const hint = 'hidden md:block text-[9px] font-sans font-semibold opacity-60 mt-1';

  return (
    <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="pt-1">
      {/* Bet sizing: presets + slider */}
      {raiseOrBet && showSlider && (
        <div className="glass rounded-[14px] p-3 mb-2">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
              {canRaise ? 'Raise to' : 'Bet'}
            </span>
            <span className="font-display text-2xl font-semibold text-white leading-none" data-testid="bet-amount">${total(raiseAmount)}</span>
            <button
              onClick={() => setShowSlider(false)}
              aria-label="Cancel bet sizing"
              className="w-7 h-7 rounded-full bg-white/10 text-white/70 text-base leading-none"
            >
              &times;
            </button>
          </div>
          <div className="flex gap-1.5 mb-3">
            {presets.map(p => {
              const amt = p.amount;
              return (
                <button
                  key={p.label}
                  onClick={() => setRaiseAmount(amt)}
                  className={`flex-1 h-9 rounded-xl text-xs font-bold transition-colors ${
                    raiseAmount === amt ? 'bg-accent/15 text-accent ring-1 ring-accent/60' : 'bg-white/[0.06] text-white/75 ring-1 ring-white/10'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
            {canAllin && (
              <button
                onClick={() => onAction('allin', canAllin.minAmount)}
                className="flex-1 h-9 rounded-xl text-xs font-semibold bg-white text-black"
              >
                All-in
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button onClick={() => nudge(-step)} disabled={raiseAmount <= raiseOrBet.minAmount} aria-label={`Less, by $${step}`} className={stepBtn}>&minus;</button>
            <input
              type="range"
              min={raiseOrBet.minAmount}
              max={raiseOrBet.maxAmount}
              value={raiseAmount}
              onChange={e => setRaiseAmount(Number(e.target.value))}
              aria-label="Bet amount"
              className="bet-slider min-w-0 flex-1 block my-2"
              style={{ ['--fill' as string]: `${fill}%` }}
            />
            <button onClick={() => nudge(step)} disabled={raiseAmount >= raiseOrBet.maxAmount} aria-label={`More, by $${step}`} className={stepBtn}>+</button>
          </div>
          <p className="mt-1 text-center text-[10px] text-white/40">
            ${total(raiseOrBet.minAmount)} to ${total(raiseOrBet.maxAmount)}
            {canRaise && committed + raiseAmount > raiseAmount ? ` · $${raiseAmount} more from your stack` : ''}
          </p>
        </div>
      )}

      {waiting}

      {/* The price of a call, so pot odds become a habit */}
      {canCall && !disabled && !showSlider && (
        <p className="mb-1.5 text-center text-[11px] text-white/50" data-testid="pot-odds">
          ${canCall.minAmount} to win ${pot}
          <span className="mx-1.5 text-white/25">&middot;</span>
          you need <span className="font-semibold text-accent">{Math.round((canCall.minAmount / (pot + canCall.minAmount)) * 100)}%</span> to break even
        </p>
      )}

      {/* Action buttons */}
      <div className="flex gap-2">
        {canFold && (
          <button
            onClick={() => onAction('fold')}
            disabled={disabled}
            className={`${btn} btn-ghost`}
          >
            Fold
            <span className={hint}>F</span>
          </button>
        )}

        {canCheck && (
          <button
            onClick={() => onAction('check')}
            disabled={disabled}
            className={`${btn} btn-glass`}
          >
            Check
            <span className={hint}>C</span>
          </button>
        )}
        {canCall && (
          <button
            onClick={() => onAction('call', canCall.minAmount)}
            disabled={disabled}
            className={`${btn} btn-glass`}
          >
            Call ${canCall.minAmount}
            <span className={hint}>C</span>
          </button>
        )}

        {raiseOrBet && (
          <button
            onClick={() => {
              if (showSlider) {
                onAction(raiseOrBet.type, raiseAmount);
                setShowSlider(false);
              } else {
                setShowSlider(true);
              }
            }}
            disabled={disabled}
            className={`${btn} btn-primary`}
          >
            {showSlider ? `${canRaise ? 'Raise to' : 'Bet'} $${total(raiseAmount)}` : (canRaise ? 'Raise' : 'Bet')}
            <span className={hint}>R</span>
          </button>
        )}

        {/* All-in (if only option) */}
        {canAllin && !canCall && !canRaise && !canBet && (
          <button
            onClick={() => onAction('allin', canAllin.minAmount)}
            disabled={disabled}
            className={`${btn} btn-primary`}
          >
            All-in ${canAllin.minAmount}
          </button>
        )}
      </div>
    </motion.div>
  );
}
