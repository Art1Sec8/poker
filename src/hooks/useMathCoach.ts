'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionType, GameState } from '@/engine/types';
import { Advice, DecisionSpot, SpotRead, Verdict, advise, gradeDecision, readSpot, spotFromState } from '@/engine/coach';
import { recordVerdict } from '@/lib/leaks';
import { saveMistake } from '@/lib/mistakes';
import { track } from '@/lib/usage';

export interface LiveRead { read: SpotRead; action: Advice; reason: string }

/**
 * The maths coach for the solo table. It reads the spot before the player acts
 * (shown only when the coach is switched on) and grades every decision the
 * player makes, so each hand ends with a review. Works without an API key.
 */
export function useMathCoach() {
  const workerRef = useRef<Worker | null>(null);
  const waiting = useRef(new Map<number, (read: SpotRead) => void>());
  const nextId = useRef(0);
  const liveId = useRef(0);
  const handRef = useRef(-1);
  const [live, setLive] = useState<LiveRead | null>(null);
  const [review, setReview] = useState<(Verdict & { order: number })[]>([]);

  useEffect(() => () => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const ask = useCallback((spot: DecisionSpot) => new Promise<SpotRead>(resolve => {
    const id = ++nextId.current;
    const onMainThread = () => setTimeout(() => resolve(readSpot(spot)), 0);
    try {
      if (!workerRef.current) {
        const worker = new Worker(new URL('../engine/coach.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<{ id: number; read: SpotRead }>) => {
          waiting.current.get(e.data.id)?.(e.data.read);
          waiting.current.delete(e.data.id);
        };
        worker.onerror = () => {
          // Answer anything in flight on the main thread and stop using the worker.
          workerRef.current = null;
          const stranded = [...waiting.current.values()];
          waiting.current.clear();
          stranded.forEach(redo => redo(null as unknown as SpotRead));
        };
        workerRef.current = worker;
      }
      waiting.current.set(id, read => (read ? resolve(read) : onMainThread()));
      workerRef.current.postMessage({ id, spot });
    } catch {
      onMainThread();
    }
  }), []);

  /** Read the spot the player is about to act in. */
  const readLive = useCallback((state: GameState) => {
    const spot = spotFromState(state);
    const id = ++liveId.current;
    setLive(null);
    ask(spot).then(read => {
      if (liveId.current === id) setLive({ read, ...advise(spot, read) });
    });
  }, [ask]);

  /** Grade a decision. Call with the state from before the action is applied. */
  const record = useCallback((state: GameState, type: ActionType, amount: number) => {
    const spot = spotFromState(state);
    const hand = state.handNumber;
    const order = state.actionHistory.length;
    ask(spot).then(read => {
      const verdict = gradeDecision(spot, read, { type, amount });
      recordVerdict(verdict);
      saveMistake(spot, verdict);
      if (verdict.grade === 'mistake') track('event', 'coach-mistake');
      if (handRef.current !== hand) return;
      setReview(prev => [...prev, { ...verdict, order }].sort((a, b) => a.order - b.order));
    });
  }, [ask]);

  const startHand = useCallback((handNumber: number) => {
    handRef.current = handNumber;
    liveId.current++;
    setReview([]);
    setLive(null);
  }, []);

  return { live, review, readLive, record, startHand };
}
