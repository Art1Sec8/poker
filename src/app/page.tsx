'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { PlayingCard } from '@/components/ui/PlayingCard';
import { ChipStack } from '@/components/play/Chips';
import { Icon, IconName } from '@/components/ui/Icon';
import { parseCards } from '@/engine/card';
import { loadMistakes } from '@/lib/mistakes';
import { loadResults, summarize } from '@/lib/results';

const tools: { href: string; title: string; description: string; icon: IconName; tint: string }[] = [
  { href: '/quiz', title: 'Hand Quiz', description: 'Decide under pressure', icon: 'quiz', tint: '#5fe9d0' },
  { href: '/ranges', title: 'Preflop Ranges', description: 'Opening ranges by seat', icon: 'ranges', tint: '#5fe9d0' },
  { href: '/equity', title: 'Equity Calc', description: 'Hand vs hand odds', icon: 'equity', tint: '#5fe9d0' },
  { href: '/history', title: 'Hand History', description: 'Results and replays', icon: 'history', tint: '#5fe9d0' },
];

export default function Home() {
  const demoCards = parseCards('AsKsQhJh');
  // Saved on this device, so only known after mount.
  const [progress, setProgress] = useState<{ mistakes: number; hands: number; bbPer100: number } | null>(null);
  useEffect(() => {
    const results = summarize(loadResults());
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProgress({ mistakes: loadMistakes().length, hands: results.hands, bbPer100: results.bbPer100 });
  }, []);

  return (
    <main className="min-h-screen pb-28">
      <div className="max-w-lg mx-auto px-4 pt-8">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-accent">Omaha &middot; Hold&apos;em</p>
          <h1 className="mt-2 text-[40px] leading-none font-semibold text-white">Poker Trainer</h1>
          <p className="mt-2.5 text-sm text-white/50">Train against the AI, then deal the family in.</p>
        </motion.div>

        {/* Felt hero with a double-suited Omaha hand */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.1 }}
          className="relative mt-6 h-44 rounded-[26px] table-rail p-[7px]"
        >
          <div className="relative h-full rounded-[20px] table-felt overflow-hidden">
            <div className="absolute inset-3 rounded-[12px] table-line" />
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
            className="btn-primary"
          />
          <PlayTile
            href="/multiplayer"
            title="Multiplayer"
            description="Family table, join by code"
            icon="multi"
            className="glass"
          />
        </div>

        {/* The fastest way to improve: generated Omaha drills */}
        <Link
          href="/train"
          className="glass ring-1 ring-accent/30 mt-3 flex items-center gap-3 rounded-[14px] p-4 active:scale-[0.99] transition-transform"
        >
          <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent ring-1 ring-accent/30">
            <Icon name="drill" size={22} />
          </span>
          <span className="min-w-0">
            <h2 className="text-[15px] font-semibold text-white">Omaha Drills</h2>
            <p className="mt-0.5 text-xs text-white/50">Nuts, equity and pot odds. Endless spots that target your weakest skill.</p>
          </span>
        </Link>

        <Link
          href="/solver"
          className="glass mt-3 flex items-center gap-3 rounded-[14px] p-4 active:scale-[0.99] transition-transform"
        >
          <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent ring-1 ring-accent/30">
            <Icon name="quiz" size={22} />
          </span>
          <span className="min-w-0">
            <h2 className="text-[15px] font-semibold text-white">Solver Trainer</h2>
            <p className="mt-0.5 text-xs text-white/50">Turn and river spots solved with game theory. See exactly what a perfect strategy does.</p>
          </span>
        </Link>

        {/* Pick up where you left off */}
        {progress && (progress.mistakes > 0 || progress.hands > 0) && (
          <div className="mt-3 grid grid-cols-2 gap-3" data-testid="home-progress">
            {progress.mistakes > 0 && (
              <Link href="/train?mode=review" className="rounded-[14px] border border-crimson/40 bg-crimson/[0.07] p-3 active:scale-[0.98] transition-transform">
                <p className="font-mono text-xl font-semibold leading-none text-white">{progress.mistakes}</p>
                <p className="mt-1.5 text-xs font-semibold text-white/85">Mistake{progress.mistakes === 1 ? '' : 's'} to fix</p>
                <p className="mt-0.5 text-[11px] text-white/45">Replay them as drills →</p>
              </Link>
            )}
            {progress.hands > 0 && (
              <Link href="/history" className={`glass rounded-[14px] p-3 active:scale-[0.98] transition-transform ${progress.mistakes > 0 ? '' : 'col-span-2'}`}>
                <p className={`font-mono text-xl font-semibold leading-none ${progress.bbPer100 > 0 ? 'text-win' : progress.bbPer100 < 0 ? 'text-[#ff9aab]' : 'text-white'}`}>
                  {progress.bbPer100 > 0 ? '+' : progress.bbPer100 < 0 ? '\u2212' : ''}{Math.abs(progress.bbPer100).toFixed(1)}
                </p>
                <p className="mt-1.5 text-xs font-semibold text-white/85">Big blinds per 100 hands</p>
                <p className="mt-0.5 text-[11px] text-white/45">{progress.hands} hand{progress.hands === 1 ? '' : 's'} against the AI →</p>
              </Link>
            )}
          </div>
        )}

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
              <Link href={tool.href} className="glass block rounded-[14px] p-4 h-full active:scale-[0.98] transition-transform">
                <span
                  className="flex w-10 h-10 items-center justify-center rounded-xl"
                  style={{ background: `${tool.tint}14`, color: tool.tint, boxShadow: `0 0 0 1px ${tool.tint}40` }}
                >
                  <Icon name={tool.icon} size={22} />
                </span>
                <h2 className="mt-3 text-[15px] font-semibold text-white">{tool.title}</h2>
                <p className="mt-0.5 text-xs text-white/45">{tool.description}</p>
              </Link>
            </motion.div>
          ))}
        </div>

        <Link href="/help" className="glass mt-3 flex items-center justify-between gap-3 rounded-[14px] px-4 py-3.5 active:scale-[0.99] transition-transform">
          <span>
            <span className="block text-[15px] font-semibold text-white">How to play</span>
            <span className="mt-0.5 block text-xs text-white/50">The rules, the buttons and which hand wins, in two minutes.</span>
          </span>
          <span className="text-lg text-accent" aria-hidden>&rarr;</span>
        </Link>

        <p className="mt-6 text-center text-[11px] text-white/35">
          <Link href="/stats" className="underline-offset-2 hover:underline">Usage</Link>
        </p>
      </div>
    </main>
  );
}

function PlayTile({ href, title, description, icon, className }: { href: string; title: string; description: string; icon: IconName; className: string }) {
  const primary = className.includes('btn-primary');
  return (
    <Link
      href={href}
      className={`relative block overflow-hidden rounded-[14px] p-4 active:scale-[0.98] transition-transform ${className}`}
    >
      <Icon name={icon} size={84} className={`absolute -right-4 -bottom-4 ${primary ? 'text-black/10' : 'text-white/[0.06]'}`} />
      <span className={`flex w-10 h-10 items-center justify-center rounded-xl ${primary ? 'bg-black/15 text-accent-ink' : 'bg-accent/10 text-accent ring-1 ring-accent/30'}`}>
        <Icon name={icon} size={22} />
      </span>
      <h2 className={`mt-3 text-lg font-semibold ${primary ? 'text-accent-ink' : 'text-white'}`}>{title}</h2>
      <p className={`mt-0.5 text-xs ${primary ? 'text-accent-ink/70' : 'text-white/50'}`}>{description}</p>
    </Link>
  );
}
