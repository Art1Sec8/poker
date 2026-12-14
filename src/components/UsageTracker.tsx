'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { flushUsage, track } from '@/lib/usage';

/** Records page views (with load time for the first one) and uncaught errors. Renders nothing. */
export function UsageTracker() {
  const pathname = usePathname();
  const first = useRef(true);

  useEffect(() => {
    let loadMs = 0;
    if (first.current) {
      first.current = false;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      // How long until the page was usable, for the visit's first page only.
      loadMs = nav ? Math.round(nav.domContentLoadedEventEnd || performance.now()) : 0;
    }
    track('view', '', loadMs);
  }, [pathname]);

  useEffect(() => {
    const onError = (e: ErrorEvent) => track('error', e.message || 'Error');
    const onRejection = (e: PromiseRejectionEvent) => track('error', String(e.reason?.message ?? e.reason ?? 'Unhandled rejection'));
    const onHide = () => { if (document.visibilityState === 'hidden') flushUsage(); };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  return null;
}
