import Link from 'next/link';
import { CardGroup } from '@/components/ui/PlayingCard';
import { parseCards } from '@/engine/card';

export const metadata = { title: 'How to play' };

const RANKINGS: { name: string; cards: string; note: string }[] = [
  { name: 'Royal flush', cards: 'AsKsQsJsTs', note: 'Ace to ten, all one suit' },
  { name: 'Straight flush', cards: '9h8h7h6h5h', note: 'Five in a row, all one suit' },
  { name: 'Four of a kind', cards: 'QcQdQhQs4d', note: 'All four of one rank' },
  { name: 'Full house', cards: 'JsJhJd8c8s', note: 'Three of one rank and two of another' },
  { name: 'Flush', cards: 'AdJd8d6d3d', note: 'Five of one suit' },
  { name: 'Straight', cards: 'Tc9d8s7h6c', note: 'Five in a row' },
  { name: 'Three of a kind', cards: '7s7h7dKc2s', note: 'Three of one rank' },
  { name: 'Two pair', cards: 'AcAd9s9hQd', note: 'Two different pairs' },
  { name: 'One pair', cards: 'KsKh9d5c2h', note: 'Two of one rank' },
  { name: 'High card', cards: 'AhJc8d5s3c', note: 'Nothing else: highest card plays' },
];

const ACTIONS: [string, string][] = [
  ['Fold', 'Give up this hand. You lose only what you already put in.'],
  ['Check', 'Pass without betting. Only possible when nobody has bet yet.'],
  ['Call', 'Match the bet in front of you to stay in.'],
  ['Bet / Raise', 'Put chips in, or put in more than the last bet. Everyone else must match it or fold.'],
  ['All-in', 'Bet every chip you have left.'],
];

export default function HelpPage() {
  return (
    <main className="min-h-screen pb-28 pt-6">
      <div className="mx-auto max-w-lg px-4">
        <p className="text-[10px] font-medium uppercase tracking-[0.32em] text-accent">New here?</p>
        <h1 className="mt-1 font-display text-3xl font-bold text-white">How to play</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/60">
          Make the best five-card hand, or get everyone else to fold. Whoever does wins the pot.
        </p>

        <Section title="A hand, start to finish">
          <ol className="space-y-2.5 text-sm leading-relaxed text-white/75">
            <Step n={1}>Two players post the <b className="text-white">blinds</b>, small forced bets that start the pot.</Step>
            <Step n={2}>Everyone gets their own cards, face down: <b className="text-white">four</b> in Omaha, <b className="text-white">two</b> in Hold&rsquo;em.</Step>
            <Step n={3}>A round of betting, then three shared cards are dealt face up (the <b className="text-white">flop</b>).</Step>
            <Step n={4}>Another round of betting, then a fourth shared card (the <b className="text-white">turn</b>).</Step>
            <Step n={5}>Another round of betting, then the fifth and last shared card (the <b className="text-white">river</b>).</Step>
            <Step n={6}>A final round of betting. Anyone still in shows their cards and the best hand wins.</Step>
          </ol>
        </Section>

        <Section title="On your turn">
          <dl className="space-y-2.5">
            {ACTIONS.map(([name, text]) => (
              <div key={name} className="flex gap-3">
                <dt className="w-24 shrink-0 text-sm font-semibold text-white">{name}</dt>
                <dd className="text-sm leading-relaxed text-white/65">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-white/45">
            The table lights up your seat and shows only the buttons you can use. Tap Bet or Raise to choose an amount, then tap it again to confirm.
          </p>
        </Section>

        <Section title="The Omaha rule everyone forgets">
          <p className="text-sm leading-relaxed text-white/75">
            In Omaha your hand is <b className="text-white">exactly two</b> of your four cards plus <b className="text-white">exactly three</b> from the board. Not one, not three.
          </p>
          <div className="mt-3 rounded-[12px] table-felt px-2 py-3" data-testid="omaha-example">
            <Caption>Board</Caption>
            <div className="flex justify-center"><CardGroup cards={parseCards('Ah9h5h2hKc')} size="sm" overlap={false} /></div>
            <Caption className="mt-3">Your cards</Caption>
            <div className="flex justify-center"><CardGroup cards={parseCards('QhAsKdJc')} size="sm" overlap={false} /></div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-white/75">
            Four hearts on the board and you hold the queen of hearts, but this is <b className="text-white">not a flush</b>: a flush would need two hearts from your hand. Your best hand is two pair, aces and kings.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-white/45">
            The table shows the hand you currently have under your cards, so you never have to work it out alone.
          </p>
        </Section>

        <Section title="How much can I bet?">
          <p className="text-sm leading-relaxed text-white/75">
            Omaha here is <b className="text-white">pot-limit</b>: the most you can bet is the size of the pot. Hold&rsquo;em is <b className="text-white">no-limit</b>: you can bet everything at any time. The slider never lets you pick an amount that is not allowed.
          </p>
        </Section>

        <Section title="Which hand wins">
          <ul className="space-y-3" data-testid="hand-rankings">
            {RANKINGS.map((r, i) => (
              <li key={r.name} className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-center font-mono text-xs text-white/35">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-white">{r.name}</span>
                  <span className="block text-xs text-white/50">{r.note}</span>
                </span>
                <CardGroup cards={parseCards(r.cards)} size="xs" />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-white/45">Strongest at the top. If two players tie, they split the pot.</p>
        </Section>

        <Section title="Playing with the family">
          <ol className="space-y-2.5 text-sm leading-relaxed text-white/75">
            <Step n={1}>One person opens <b className="text-white">Family</b>, types a name and taps <b className="text-white">Create Room</b>.</Step>
            <Step n={2}>They tap <b className="text-white">Invite</b> and send the link. Everyone else opens it, types a name and taps <b className="text-white">Join</b>.</Step>
            <Step n={3}>When everyone is seated, the host starts the game. Each phone shows only its own cards.</Step>
          </ol>
        </Section>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <Link href="/play" className="flex h-13 items-center justify-center rounded-[14px] py-3.5 font-display text-base font-bold btn-primary">Practice vs AI</Link>
          <Link href="/multiplayer" className="flex h-13 items-center justify-center rounded-[14px] py-3.5 font-display text-base font-semibold btn-glass">Family table</Link>
        </div>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="glass mt-4 rounded-[14px] p-4">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-accent/80">{title}</h2>
      {children}
    </section>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[11px] font-semibold text-accent">{n}</span>
      <span>{children}</span>
    </li>
  );
}

function Caption({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <p className={`mb-1.5 text-center text-[10px] font-semibold uppercase tracking-widest text-white/40 ${className}`}>{children}</p>;
}
