'use client';

const CHIP_COLORS: [string, string][] = [
  ['#e8ecf3', '#8e9ab0'], // white
  ['#ef4662', '#8f1f33'], // red
  ['#3d8bff', '#1c4fa8'], // blue
  ['#16b673', '#0a6a3d'], // green
  ['#2a3145', '#05070c'], // black
];

/** A little stack of chips whose height and colours grow with the bet size. */
export function ChipStack({ amount, bigBlind, size = 18 }: { amount: number; bigBlind: number; size?: number }) {
  const bbs = amount / Math.max(1, bigBlind);
  const count = bbs <= 1 ? 1 : bbs <= 3 ? 2 : bbs <= 8 ? 3 : bbs <= 20 ? 4 : 5;
  const step = Math.max(2, Math.round(size * 0.17));

  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size + (count - 1) * step + 2 }} aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const [face, edge] = CHIP_COLORS[i % CHIP_COLORS.length];
        return (
          <span
            key={i}
            className="chip absolute left-0"
            style={{ width: size, height: size, bottom: i * step + 2, ['--chip' as string]: face, ['--chip-edge' as string]: edge }}
          />
        );
      })}
    </span>
  );
}

export function formatChips(n: number): string {
  return `$${n.toLocaleString('en-US')}`;
}
