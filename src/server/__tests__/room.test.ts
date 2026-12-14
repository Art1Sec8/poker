import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Server } from 'socket.io';
import { RoomManager, RoomConfig } from '../room-manager';

const config: RoomConfig = {
  variant: 'plo', smallBlind: 5, bigBlind: 10, buyIn: 1000,
  maxPlayers: 6, aiCount: 0, aiDifficulty: 'fish',
};

function fakeIo() {
  const sent: { to: string; event: string; data: unknown }[] = [];
  const io = {
    to: (to: string) => ({ emit: (event: string, data: unknown) => { sent.push({ to, event, data }); } }),
  } as unknown as Server;
  return { io, sent };
}

describe('multiplayer room', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('hands a seat back to the same browser token on a new socket', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom(config, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.join('b', 'Bob', 'tok-b');
    room.startHand();
    const bobStack = room.gameState!.players.find(p => p.name === 'Bob')!.chips;

    const held = room.findByToken('tok-b')!;
    expect(held.socketId).toBe('b');
    room.rebind('b', 'b2');

    expect(room.players.has('b')).toBe(false);
    expect(room.players.get('b2')!.seatIndex).toBe(held.seatIndex);
    expect(room.gameState!.players.find(p => p.name === 'Bob')!.chips).toBe(bobStack);
    expect(room.findByToken('nope')).toBeUndefined();
    room.destroy();
  });

  it('keeps host rights when the host reconnects', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom(config, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.rebind('a', 'a2');
    expect(room.hostSocketId).toBe('a2');
    expect(room.getRoomState().players[0].isHost).toBe(true);
  });

  it('sits out a player who is away and deals them back in on return', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom({ ...config, aiCount: 1 }, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.join('b', 'Bob', 'tok-b');
    room.setConnected('b', false);
    room.startHand();
    expect(room.gameState!.players.map(p => p.name)).not.toContain('Bob');
    expect(room.getRoomState().standings.find(s => s.name === 'Bob')!.chips).toBe(1000);

    room.setConnected('b', true);
    room.startHand();
    expect(room.gameState!.players.map(p => p.name)).toContain('Bob');
    room.destroy();
  });

  it('lets a busted player rebuy, and tracks it in the standings', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom(config, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.join('b', 'Bob', 'tok-b');

    expect(room.rebuy('b').error).toBeTruthy(); // still has chips

    const bob = room.players.get('b')!.seatIndex;
    const alice = room.players.get('a')!.seatIndex;
    room.chipCounts.set(bob, 0);
    room.chipCounts.set(alice, 2000);
    expect(room.rebuy('b').error).toBeUndefined();

    const standings = room.getRoomState().standings;
    expect(standings[0]).toMatchObject({ name: 'Alice', net: 1000, buyIns: 1 });
    expect(standings[1]).toMatchObject({ name: 'Bob', chips: 1000, buyIns: 2, net: -1000 });
    room.destroy();
  });

  it('gives a fresh stack to whoever takes a seat someone left', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom(config, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.join('b', 'Bob', 'tok-b');
    const seat = room.players.get('b')!.seatIndex;
    room.chipCounts.set(seat, 40);
    room.leave('b');
    room.join('c', 'Cara', 'tok-c');
    expect(room.players.get('c')!.seatIndex).toBe(seat);
    expect(room.chipCounts.get(seat)).toBe(1000);
  });

  it('does not keep dealing to an empty table', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom({ ...config, aiCount: 2 }, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.startHand();
    room.setConnected('a', false);
    // Let any running hand time out and several deal timers pass.
    vi.advanceTimersByTime(10 * 60 * 1000);
    const hands = room.handNumber;
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(room.handNumber).toBe(hands);
    room.destroy();
  });
});

describe('paced AI turns', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows AI actions one at a time instead of all at once', () => {
    const { io, sent } = fakeIo();
    const room = new RoomManager(io).createRoom({ ...config, aiCount: 3 }, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.startHand();

    const states = () => sent.filter(m => m.event === 'game-state').length;
    const actions = () => room.gameState!.actionHistory.length;
    let lastStates = states();
    let lastActions = actions();
    // Step through the pauses: each one adds at most one AI action.
    for (let i = 0; i < 40 && !room.gameState!.isHandComplete; i++) {
      const human = room.gameState!.players[room.gameState!.currentPlayerIndex]?.isHuman;
      if (human && room.handleAction('a', 'fold').error === undefined) {
        lastActions = actions();
        lastStates = states();
        continue;
      }
      vi.advanceTimersByTime(800);
      expect(actions() - lastActions).toBeLessThanOrEqual(1);
      if (actions() > lastActions) expect(states()).toBeGreaterThan(lastStates);
      lastActions = actions();
      lastStates = states();
    }
    room.destroy();
  });

  it('refuses a human action while the table is mid-pause', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom({ ...config, aiCount: 1 }, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.join('b', 'Bob', 'tok-b');
    room.startHand();
    // Run until an AI is about to act.
    for (let i = 0; i < 20; i++) {
      const s = room.gameState!;
      if (s.isHandComplete) break;
      const current = s.players[s.currentPlayerIndex];
      if (!current.isHuman) {
        expect(room.handleAction('a', 'fold').error).toBeTruthy();
        expect(room.handleAction('b', 'fold').error).toBeTruthy();
        break;
      }
      const socket = current.name === 'Alice' ? 'a' : 'b';
      const toCall = Math.max(...s.players.map(p => p.currentBet)) - current.currentBet;
      room.handleAction(socket, toCall > 0 ? 'call' : 'check');
    }
    room.destroy();
  });

  it('keeps the hand moving when the player to act leaves', () => {
    const { io } = fakeIo();
    const room = new RoomManager(io).createRoom(config, 'a');
    room.join('a', 'Alice', 'tok-a');
    room.join('b', 'Bob', 'tok-b');
    room.join('c', 'Cara', 'tok-c');
    room.startHand();
    const s = room.gameState!;
    const toAct = s.players[s.currentPlayerIndex];
    const socket = { Alice: 'a', Bob: 'b', Cara: 'c' }[toAct.name]!;
    room.leave(socket);
    const after = room.gameState!;
    expect(after.isHandComplete || after.players[after.currentPlayerIndex].id !== toAct.id).toBe(true);
    room.destroy();
  });
});
