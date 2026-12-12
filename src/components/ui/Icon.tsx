const PATHS: Record<string, React.ReactNode> = {
  home: <path d="M3 11.2 12 4l9 7.2M5.5 9.8V20h4.8v-5.6h3.4V20h4.8V9.8" />,
  quiz: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" fill="currentColor" /></>,
  ranges: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" fill="currentColor" /></>,
  play: <><rect x="4" y="5" width="10" height="14" rx="2" transform="rotate(-10 9 12)" /><rect x="10" y="5" width="10" height="14" rx="2" transform="rotate(10 15 12)" /></>,
  multi: <><circle cx="8.5" cy="8.5" r="3.2" /><circle cx="16.5" cy="9.5" r="2.6" /><path d="M2.8 19c.5-3.3 2.8-5 5.7-5s5.2 1.7 5.7 5M15 14.3c3.2-.5 5.6 1.2 6.2 4.2" /></>,
  history: <><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4.5v4h4" /><path d="M12 7.8V12l3 2" /></>,
  equity: <path d="M4 19.5V10M9.3 19.5V4.5M14.7 19.5v-7M20 19.5V8" />,
  coach: <><path d="M2.5 9 12 4.5 21.5 9 12 13.5 2.5 9z" /><path d="M6.5 11.2V16c1.5 1.6 3.3 2.3 5.5 2.3s4-.7 5.5-2.3v-4.8" /></>,
  stats: <path d="M4 19.5V10M9.3 19.5V4.5M14.7 19.5v-7M20 19.5V8" />,
  chat: <path d="M4 5.5h16v10.5H10.5L6 19.8V16H4V5.5z" />,
  drill: <path d="M13 3 5 13.5h6L10 21l8.5-11H12.5L13 3z" />,
  share: <><path d="M12 15V4M8 7.5 12 3.5l4 4" /><path d="M5 12v7.5h14V12" /></>,
};

export type IconName = 'home' | 'quiz' | 'ranges' | 'play' | 'multi' | 'history' | 'equity' | 'coach' | 'stats' | 'chat' | 'share' | 'drill';

export function Icon({ name, size = 24, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}
    >
      {PATHS[name]}
    </svg>
  );
}
