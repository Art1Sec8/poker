'use client';

import { motion } from 'framer-motion';
import { Card as CardType } from '@/engine/types';
import { cardRank, cardSuit } from '@/engine/card';

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

interface PlayingCardProps {
  card?: CardType;
  faceDown?: boolean;
  size?: CardSize;
  className?: string;
  delay?: number;
  onClick?: () => void;
  selected?: boolean;
  /** Gold ring: part of a winning / best five-card hand. */
  winner?: boolean;
  /** Greyed out: not part of the hand being highlighted. */
  dimmed?: boolean;
}

const SIZES: Record<CardSize, { w: number; h: number; rank: number; pip: number; big: number; radius: number }> = {
  xs: { w: 30, h: 42, rank: 17, pip: 11, big: 0, radius: 5 },
  sm: { w: 48, h: 68, rank: 24, pip: 14, big: 26, radius: 7 },
  md: { w: 64, h: 90, rank: 32, pip: 18, big: 36, radius: 9 },
  lg: { w: 80, h: 112, rank: 40, pip: 22, big: 46, radius: 11 },
};

const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUIT_VARS = ['var(--suit-club)', 'var(--suit-diamond)', 'var(--suit-heart)', 'var(--suit-spade)'];
const SUIT_NAMES = ['clubs', 'diamonds', 'hearts', 'spades'];

/** Suit pips drawn as vector shapes so phones never swap them for emoji. */
export function SuitIcon({ suit, size, className = '' }: { suit: number; size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      {suit === 2 && (
        <path d="M12 21.2S4.2 16 2.3 11.3C.9 7.9 2.9 4 6.5 4c2.2 0 4 1.3 5.5 3.4C13.5 5.3 15.3 4 17.5 4c3.6 0 5.6 3.9 4.2 7.3C19.8 16 12 21.2 12 21.2z" />
      )}
      {suit === 1 && <path d="M12 1.8c2 3.7 4.5 7 7.6 10.2-3.1 3.2-5.6 6.5-7.6 10.2C10 18.5 7.5 15.2 4.4 12 7.5 8.8 10 5.5 12 1.8z" />}
      {suit === 3 && (
        <path d="M12 1.8s7.9 5.4 9.7 10c1.3 3.3-.7 6.5-3.9 6.5-1.7 0-3.2-.8-4.3-2.2.3 2.2 1 3.9 2.3 5.7H8.2c1.3-1.8 2-3.5 2.3-5.7-1.1 1.4-2.6 2.2-4.3 2.2-3.2 0-5.2-3.2-3.9-6.5C4.1 7.2 12 1.8 12 1.8z" />
      )}
      {suit === 0 && (
        <>
          <circle cx="12" cy="6.6" r="4.6" />
          <circle cx="6.4" cy="13.4" r="4.6" />
          <circle cx="17.6" cy="13.4" r="4.6" />
          <circle cx="12" cy="11.8" r="2.8" />
          <path d="M12 12c.2 4.3.9 7 2.8 9.8H9.2C11.1 19 11.8 16.3 12 12z" />
        </>
      )}
    </svg>
  );
}

export function PlayingCard({
  card, faceDown = false, size = 'md', className = '', delay = 0, onClick, selected, winner = false, dimmed = false,
}: PlayingCardProps) {
  const d = SIZES[size];
  const showFace = card !== undefined && !faceDown;
  const box = { width: d.w, height: d.h, borderRadius: d.radius };

  if (!showFace) {
    return (
      <motion.div
        initial={{ opacity: 0, y: -14, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, delay }}
        className={`card-back relative shrink-0 select-none ${className}`}
        style={box}
      />
    );
  }

  const rank = cardRank(card!);
  const suit = cardSuit(card!);
  const label = RANK_LABELS[rank];

  return (
    <motion.div
      initial={{ opacity: 0, y: -14, rotateY: 90 }}
      animate={{ opacity: 1, y: selected || winner ? -6 : 0, rotateY: 0 }}
      transition={{ duration: 0.32, delay, ease: 'easeOut' }}
      onClick={onClick}
      role="img"
      aria-label={`${label} of ${SUIT_NAMES[suit]}`}
      className={`card-face relative shrink-0 select-none overflow-hidden ${onClick ? 'cursor-pointer' : ''} ${
        selected ? 'ring-2 ring-accent' : ''
      } ${winner ? 'card-win' : ''} ${className}`}
      style={{ ...box, color: SUIT_VARS[suit], filter: dimmed ? 'brightness(0.55) saturate(0.6)' : undefined }}
    >
      <div
        className="absolute left-0 top-0 flex flex-col items-center font-display font-semibold"
        style={{ fontSize: d.rank, lineHeight: 0.95, padding: `${d.h * 0.06}px ${d.w * 0.09}px`, letterSpacing: label === '10' ? '-0.09em' : '-0.02em' }}
      >
        <span>{label}</span>
        <SuitIcon suit={suit} size={d.pip} className="mt-[2px]" />
      </div>
      {d.big > 0 && (
        <span className="absolute" style={{ right: d.w * 0.09, bottom: d.h * 0.07, filter: 'drop-shadow(0 1px 0 rgba(255,255,255,0.9))' }}>
          <SuitIcon suit={suit} size={d.big} />
        </span>
      )}
    </motion.div>
  );
}

interface CardGroupProps {
  cards: CardType[];
  faceDown?: boolean;
  size?: CardSize;
  className?: string;
  overlap?: boolean;
  /** Cards in this list get the accent ring; when provided, the rest are dimmed. */
  highlight?: CardType[];
  /** Grey out the cards that are not highlighted (used at showdown). */
  dimOthers?: boolean;
}

export function CardGroup({ cards, faceDown = false, size = 'md', className = '', overlap = true, highlight, dimOthers = false }: CardGroupProps) {
  const overlapMargin = overlap ? -Math.round(SIZES[size].w * 0.36) : Math.max(3, Math.round(SIZES[size].w * 0.08));

  return (
    <div className={`flex items-center ${className}`}>
      {cards.map((card, i) => (
        <div key={i} style={{ marginLeft: i === 0 ? 0 : overlapMargin }}>
          <PlayingCard
            card={card}
            faceDown={faceDown}
            size={size}
            delay={i * 0.07}
            winner={!faceDown && !!highlight?.includes(card)}
            dimmed={dimOthers && !faceDown && !!highlight && highlight.length > 0 && !highlight.includes(card)}
          />
        </div>
      ))}
    </div>
  );
}
