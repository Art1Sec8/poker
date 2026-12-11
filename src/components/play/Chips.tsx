'use client';

const CHIP_COLORS: [string, string][] = [
  ['#dfe6ec', '#7d8a97'], // platinum
  ['#5fe9d0', '#17806f'], // accent
  ['#2b333d', '#0a0d11'], // graphite
  ['#e9c98a', '#8a6a2c'], // champagne
  ['#f0566a', '#8a2432'], // ruby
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
