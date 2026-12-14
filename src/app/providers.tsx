'use client';

import { GameProvider } from '@/context/GameContext';
import { UIProvider } from '@/context/UIContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { UsageTracker } from '@/components/UsageTracker';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <UIProvider>
        <GameProvider>{children}</GameProvider>
        <UsageTracker />
      </UIProvider>
    </ErrorBoundary>
  );
}
