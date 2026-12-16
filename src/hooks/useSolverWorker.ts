import { useCallback, useEffect, useRef } from 'react';
import { reviewStreet, type PlayedHand, type RiverReview } from '@/engine/solver-review';
import { generateTrainerSpot, type SolverStreet, type TrainerSpot } from '@/engine/solver-trainer';
import type { GameVariant } from '@/engine/types';

export type SolverJob =
  | { variant: GameVariant; street: SolverStreet }
  | { review: { hand: PlayedHand; heroId: number; street: SolverStreet } };

export interface SolverAnswer { spot?: TrainerSpot; review?: RiverReview | null }

function solveHere(job: SolverJob): SolverAnswer {
  return 'review' in job
    ? { review: reviewStreet(job.review.hand, job.review.heroId, job.review.street) }
    : { spot: generateTrainerSpot(job.variant, Math.random, job.street) };
}

/**
 * Solves spots in a Web Worker, falling back to the main thread if workers are
 * unavailable. Only the answer to the latest job is delivered.
 */
export function useSolverWorker() {
  const workerRef = useRef<Worker | null>(null);
  const request = useRef(0);

  useEffect(() => () => {
    request.current++;
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  return useCallback((job: SolverJob, onAnswer: (answer: SolverAnswer) => void) => {
    const id = ++request.current;
    const fallback = () => setTimeout(() => {
      if (id !== request.current) return;
      let answer: SolverAnswer;
      try { answer = solveHere(job); } catch { answer = 'review' in job ? { review: null } : {}; }
      onAnswer(answer);
    }, 30);
    try {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL('../engine/solver.worker.ts', import.meta.url), { type: 'module' });
      }
      const worker = workerRef.current;
      worker.onmessage = (e: MessageEvent<SolverAnswer & { id: number }>) => {
        if (e.data.id === request.current) onAnswer(e.data);
      };
      worker.onerror = () => { workerRef.current = null; fallback(); };
      worker.postMessage({ id, ...job });
    } catch {
      fallback();
    }
  }, []);
}
