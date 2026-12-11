'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { PlayingCard } from '@/components/ui/PlayingCard';
import { ChipStack } from '@/components/play/Chips';
import { Icon, IconName } from '@/components/ui/Icon';
import { parseCards } from '@/engine/card';

const tools: { href: string; title: string; description: string; icon: IconName; tint: string }[] = [
  { href: '/quiz', title: 'Hand Quiz', description: 'Decide under pressure', icon: 'quiz', tint: '#ff8fa8' },
  { href: '/ranges', title: 'Preflop Ranges', description: 'Opening ranges by seat', icon: 'ranges', tint: '#5fe3a4' },
  { href: '/equity', title: 'Equity Calc', description: 'Hand vs hand odds', icon: 'equity', tint: '#5ec8ff' },
  { href: '/history', title: 'Hand History', description: 'Replay past hands', icon: 'history', tint: '#c58bff' },
];

export default function Home() {
  const demoCards = parseCards('AsKsQhJh');

  return (
    <main className="min-h-screen pb-28">
      <div className="max-w-lg mx-auto px-4 pt-8">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold">Omaha &middot; Hold&apos;em</p>
          <h1 className="mt-1 text-4xl font-extrabold text-white">Poker Trainer</h1>
          <p className="mt-1.5 text-sm text-white/60">Train against the AI, then deal the family in.</p>
        </motion.div>

        {/* Felt hero with a double-suited Omaha hand */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.1 }}
          className="relative mt-5 h-44 rounded-[28px] table-rail p-2"
        >
          <div className="relative h-full rounded-[22px] table-felt overflow-hidden">
            <div className="absolute inset-3 rounded-[16px] table-line" />
            <div className="absolute left-5 top-5 flex items-end gap-1.5">
              <ChipStack amount={400} bigBlind={10} size={22} />
              <ChipStack amount={60} bigBlind={10} size={22} />
              <ChipStack amount={20} bigBlind={10} size={22} />
            </div>
            <div className="absolute inset-x-0 -bottom-7 flex justify-center">
              {demoCards.map((card, i) => (
                <div
                  key={card}
                  style={{
                    marginLeft: i === 0 ? 0 : -18,
                    transform: `rotate(${(i - 1.5) * 9}deg) translateY(${Math.abs(i - 1.5) * 7}px)`,
                  }}
                >
                  <PlayingCard card={card} size="lg" delay={0.25 + i * 0.08} />
                </div>
              ))}
            </div>
          </div>
        </motion.div>

        {/* Primary ways to play */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <PlayTile
            href="/play"
            title="Play vs AI"
            description="Practice table with a coach"
            icon="play"
            className="bg-[linear-gradient(150deg,#17a877,#0a5a44)]"
          />
          <PlayTile
            href="/multiplayer"
            title="Multiplayer"
            description="Family table, join by code"
            icon="multi"
            className="bg-[linear-gradient(150deg,#4f7dff,#2a3fd0)]"
          />
        </div>

        {/* Training tools */}
        <p className="mt-6 mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/50">Training</p>
        <div className="grid grid-cols-2 gap-3">
          {tools.map((tool, i) => (
            <motion.div
              key={tool.href}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.25 + i * 0.06 }}
            >
              <Link href={tool.href} className="glass block rounded-2xl p-4 h-full active:scale-[0.98] transition-transform">
                <span
                  className="flex w-10 h-10 items-center justify-center rounded-xl"
                  style={{ background: `${tool.tint}22`, color: tool.tint }}
                >
                  <Icon name={tool.icon} size={22} />
                </span>
                <h2 className="mt-3 text-[15px] font-bold text-white">{tool.title}</h2>
                <p className="mt-0.5 text-xs text-white/55">{tool.description}</p>
              </Link>
            </motion.div>
          ))}
        </div>
      </div>
    </main>
  );
}

function PlayTile({ href, title, description, icon, className }: { href: string; title: string; description: string; icon: IconName; className: string }) {
  return (
    <Link
      href={href}
      className={`relative block overflow-hidden rounded-2xl p-4 shadow-[0_1px_0_rgba(255,255,255,0.3)_inset,0_14px_28px_-16px_rgba(0,0,0,0.9)] active:scale-[0.98] transition-transform ${className}`}
    >
      <Icon name={icon} size={72} className="absolute -right-3 -bottom-3 text-white/15" />
      <span className="flex w-10 h-10 items-center justify-center rounded-xl bg-white/20 text-white">
        <Icon name={icon} size={22} />
      </span>
      <h2 className="mt-3 text-lg font-bold text-white">{title}</h2>
      <p className="mt-0.5 text-xs text-white/80">{description}</p>
    </Link>
  );
}
