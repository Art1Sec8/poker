'use client';

import { usePathname } from 'next/navigation';
import { useUI } from '@/context/UIContext';
import { Icon, IconName } from '@/components/ui/Icon';

const ITEMS: { href: string; icon: IconName; label: string }[] = [
  { href: '/', icon: 'home', label: 'Home' },
  { href: '/play', icon: 'play', label: 'Play' },
  { href: '/multiplayer', icon: 'multi', label: 'Family' },
  { href: '/quiz', icon: 'quiz', label: 'Quiz' },
  { href: '/ranges', icon: 'ranges', label: 'Ranges' },
  { href: '/history', icon: 'history', label: 'History' },
];

export function BottomNav() {
  const { immersive } = useUI();
  const pathname = usePathname();
  // During a live game the table owns the screen — the nav gets out of the way.
  if (immersive) return null;

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-[#06080b]/80 backdrop-blur-xl border-t border-white/[0.07] safe-area-bottom">
      <div className="flex items-stretch justify-around h-16 max-w-lg mx-auto px-1">
        {ITEMS.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <a
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-1 flex-col items-center justify-center gap-1 min-w-[44px] transition-colors ${
                active ? 'text-accent' : 'text-white/40 hover:text-white'
              }`}
            >
              {active && <span className="absolute top-0 h-px w-10 bg-accent shadow-[0_0_12px_2px_var(--accent)]" />}
              <Icon name={item.icon} size={22} />
              <span className="text-[9px] font-medium uppercase tracking-[0.08em]">{item.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
