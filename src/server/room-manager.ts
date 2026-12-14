import { Server } from 'socket.io';
import {
  ActionRecord, ActionType, GameState, GameVariant, PlayerState,
} from '../engine/types';
import { createNewHand, isHandOver, getNextPlayerIndex } from '../engine/game-state';
import { AI_ACTION_DELAY, STREET_DELAY, applyStep, nextStep } from '../engine/ai/step';
import { applyAction, getValidActions } from '../engine/betting';
import { createAIPlayer, AIPlayer } from '../engine/ai/ai-player';
import { sanitizeForPlayer } from '../engine/state-sanitizer';
import { AI_NAMES, freeAvatars, validAvatar } from '../lib/avatars';

export interface RoomPlayer {
  socketId: string;
  name: string;
  seatIndex: number;
  isReady: boolean;
  /** Stable id the player's browser keeps, so a reloaded or sleeping phone can reclaim its seat. */
  token: string;
  connected: boolean;
  avatar?: number;
}

export interface RoomConfig {
  variant: GameVariant;
  smallBlind: number;
  bigBlind: number;
  buyIn: number;
  maxPlayers: number;
  aiCount: number;
  aiDifficulty: 'fish' | 'regular' | 'shark' | 'random';
}

interface ChatMessage {
  sender: string;
  text: string;
  timestamp: number;
}

export const TURN_TIMER_SECONDS = 45;
// After a hand ends, wait this long (so players can see the showdown) then deal
// the next hand automatically — no one has to click "Deal Next Hand".
const AUTO_DEAL_DELAY_MS = 4000;

export class ServerGameRoom {
  id: string;
  config: RoomConfig;
  players: Map<string, RoomPlayer> = new Map();
  gameState: GameState | null = null;
  aiPlayers: Map<number, AIPlayer> = new Map();
  hostSocketId: string;
  chat: ChatMessage[] = [];
  dealerIndex = 0;
  handNumber = 0;
  chipCounts: Map<number, number> = new Map(); // seatIndex -> chips (persisted between hands)
  buyIns: Map<number, number> = new Map(); // seatIndex -> number of buy-ins taken
  private aiNames: Map<number, string> = new Map();
  private aiAvatars: Map<number, number> = new Map();
  private turnTimer: NodeJS.Timeout | null = null;
  private autoDealTimer: NodeJS.Timeout | null = null;
  private aiTimer: NodeJS.Timeout | null = null;
  private io: Server;

  constructor(id: string, config: RoomConfig, hostSocketId: string, io: Server) {
    this.id = id;
    this.config = config;
    this.hostSocketId = hostSocketId;
    this.io = io;
  }

  get playerCount(): number {
    return this.players.size;
  }

  get allReady(): boolean {
    if (this.players.size < 1) return false;
    for (const p of this.players.values()) {
      if (!p.isReady) return false;
    }
    return true;
  }

  join(socketId: string, name: string, token = '', avatar?: number): { seatIndex: number } | { error: string } {
    if (this.players.size >= this.config.maxPlayers) {
      return { error: 'Room is full' };
    }
    if (this.players.has(socketId)) {
      return { error: 'Already in room' };
    }

    // Find next available seat
    const taken = new Set([...this.players.values()].map(p => p.seatIndex));
    let seat = 0;
    while (taken.has(seat)) seat++;

    const player: RoomPlayer = { socketId, name, seatIndex: seat, isReady: false, token, connected: true, avatar: validAvatar(avatar) };
    this.players.set(socketId, player);
    this.chipCounts.set(seat, this.config.buyIn);
    this.buyIns.set(seat, 1);

    return { seatIndex: seat };
  }

  leave(socketId: string): void {
    const player = this.players.get(socketId);
    if (!player) return;

    // If game is active, fold this player and let the hand carry on without them.
    if (this.gameState && !this.gameState.isHandComplete) {
      const state = this.gameState;
      const gamePlayer = state.players.find(p => p.id === player.seatIndex);
      if (gamePlayer && gamePlayer.isActive) {
        const wasTheirTurn = state.players[state.currentPlayerIndex]?.id === player.seatIndex;
        gamePlayer.isActive = false; // mark as folded
        if (isHandOver(state) || wasTheirTurn) {
          this.clearTurnTimer();
          this.clearAITimer();
          this.playOn(wasTheirTurn && !isHandOver(state)
            ? { ...state, currentPlayerIndex: getNextPlayerIndex(state) }
            : state);
        }
      }
    }

    this.players.delete(socketId);
    // Free the seat's stack so whoever sits here next starts fresh.
    this.chipCounts.delete(player.seatIndex);
    this.buyIns.delete(player.seatIndex);

    // Transfer host if host left
    if (socketId === this.hostSocketId && this.players.size > 0) {
      this.hostSocketId = this.players.values().next().value!.socketId;
    }
  }

  findByToken(token: string): RoomPlayer | undefined {
    if (!token) return undefined;
    for (const p of this.players.values()) if (p.token === token) return p;
    return undefined;
  }

  /** Move a seat to a new socket after its owner reconnects from the same browser. */
  rebind(oldSocketId: string, newSocketId: string): RoomPlayer | undefined {
    const player = this.players.get(oldSocketId);
    if (!player) return undefined;
    this.players.delete(oldSocketId);
    player.socketId = newSocketId;
    player.connected = true;
    this.players.set(newSocketId, player);
    if (this.hostSocketId === oldSocketId) this.hostSocketId = newSocketId;
    return player;
  }

  setConnected(socketId: string, connected: boolean): void {
    const player = this.players.get(socketId);
    if (player) player.connected = connected;
  }

  private get connectedCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return n;
  }

  /** A busted player buys back in for the table's buy-in. */
  rebuy(socketId: string): { error?: string } {
    const player = this.players.get(socketId);
    if (!player) return { error: 'Not in room' };
    const inLiveHand = this.gameState && !this.gameState.isHandComplete
      && this.gameState.players.some(p => p.id === player.seatIndex);
    if (inLiveHand || (this.chipCounts.get(player.seatIndex) ?? 0) > 0) {
      return { error: 'You can rebuy once you are out of chips' };
    }
    this.chipCounts.set(player.seatIndex, this.config.buyIn);
    this.buyIns.set(player.seatIndex, (this.buyIns.get(player.seatIndex) ?? 1) + 1);
    this.addChat('System', `${player.name} bought back in`);
    this.io.to(this.id).emit('room-state', this.getRoomState());
    this.resumeIfIdle();
    return {};
  }

  /** Restart dealing if the table stalled between hands (too few players, everyone away). */
  resumeIfIdle(): void {
    if (this.gameState?.isHandComplete && !this.autoDealTimer) this.scheduleAutoDeal();
  }

  toggleReady(socketId: string): boolean {
    const player = this.players.get(socketId);
    if (!player) return false;
    player.isReady = !player.isReady;
    return player.isReady;
  }

  startHand(): { error?: string } {
    const totalPlayers = this.players.size + this.config.aiCount;
    if (totalPlayers < 2) return { error: 'Need at least 2 players' };

    this.clearTurnTimer();
    this.clearAutoDeal();
    this.clearAITimer();
    this.handNumber++;
    this.dealerIndex = (this.dealerIndex + 1) % totalPlayers;

    // Create AI players
    this.aiPlayers.clear();
    const humanSeats = [...this.players.values()].map(p => p.seatIndex);
    let aiSeatIndex = this.config.maxPlayers; // AI seats start after max human seats
    for (let i = 0; i < this.config.aiCount; i++) {
      while (humanSeats.includes(aiSeatIndex)) aiSeatIndex++;
      this.aiPlayers.set(aiSeatIndex, createAIPlayer(this.config.aiDifficulty));
      if (!this.buyIns.has(aiSeatIndex)) {
        this.buyIns.set(aiSeatIndex, 1);
        this.chipCounts.set(aiSeatIndex, this.config.buyIn);
        this.aiNames.set(aiSeatIndex, AI_NAMES[i % AI_NAMES.length]);
        const taken = [...[...this.players.values()].map(p => p.avatar), ...this.aiAvatars.values()];
        this.aiAvatars.set(aiSeatIndex, freeAvatars(taken, 1)[0]);
      } else if ((this.chipCounts.get(aiSeatIndex) ?? 0) <= 0) {
        // AI seats top up on their own so the table never runs dry.
        this.chipCounts.set(aiSeatIndex, this.config.buyIn);
        this.buyIns.set(aiSeatIndex, (this.buyIns.get(aiSeatIndex) ?? 1) + 1);
      }
      aiSeatIndex++;
    }

    // Build player list
    const allPlayers: Omit<PlayerState, 'holeCards' | 'currentBet' | 'totalBetThisHand' | 'isActive' | 'position'>[] = [];

    for (const rp of this.players.values()) {
      // Players whose phone has dropped sit out (keeping their chips) until they return.
      if (!rp.connected) continue;
      allPlayers.push({
        id: rp.seatIndex,
        name: rp.name,
        avatar: rp.avatar,
        chips: this.chipCounts.get(rp.seatIndex) ?? this.config.buyIn,
        isHuman: true,
        isSittingOut: false,
      });
    }

    for (const [seatIdx] of this.aiPlayers) {
      allPlayers.push({
        id: seatIdx,
        name: this.aiNames.get(seatIdx) ?? 'AI',
        avatar: this.aiAvatars.get(seatIdx),
        chips: this.chipCounts.get(seatIdx) ?? this.config.buyIn,
        isHuman: false,
        isSittingOut: false,
      });
    }

    // Sort by seat index for consistent ordering
    allPlayers.sort((a, b) => a.id - b.id);

    // Filter out busted players
    const activePlayers = allPlayers.filter(p => p.chips > 0);
    if (activePlayers.length < 2) return { error: 'Not enough players with chips' };

    const newState = createNewHand(
      activePlayers, this.config.variant,
      this.config.smallBlind, this.config.bigBlind,
      this.dealerIndex % activePlayers.length, this.handNumber,
    );

    // Seats (and AI names) can change between hands; keep the standings current.
    this.gameState = newState;
    this.io.to(this.id).emit('room-state', this.getRoomState());
    this.playOn(newState);

    return {};
  }

  handleAction(socketId: string, actionType: ActionType, amount: number = 0): { error?: string } {
    if (!this.gameState || this.gameState.isHandComplete) {
      return { error: 'No active hand' };
    }
    // The table is mid-pause (an AI is about to act or a card is about to fall).
    if (this.aiTimer) return { error: 'Not your turn' };

    const player = this.players.get(socketId);
    if (!player) return { error: 'Not in room' };

    const currentPlayer = this.gameState.players[this.gameState.currentPlayerIndex];
    if (currentPlayer.id !== player.seatIndex) {
      return { error: 'Not your turn' };
    }

    this.clearTurnTimer();

    const action: ActionRecord = {
      playerId: currentPlayer.id,
      type: actionType,
      amount,
      street: this.gameState.street,
      timestamp: Date.now(),
    };

    try {
      const applied = applyAction(this.gameState, action);
      this.playOn({ ...applied, currentPlayerIndex: getNextPlayerIndex(applied) });
      return {};
    } catch (e) {
      return { error: `Invalid action: ${(e as Error).message}` };
    }
  }

  addChat(sender: string, text: string): void {
    const msg: ChatMessage = { sender, text: text.slice(0, 200), timestamp: Date.now() };
    this.chat.push(msg);
    if (this.chat.length > 100) this.chat.shift();
    this.io.to(this.id).emit('chat', msg);
  }

  /**
   * Carry the hand forward from `state` until a human must act or it ends.
   * AI actions are shown one at a time with a pause, so everyone can follow
   * who did what; cards that follow a human's action are dealt at once.
   */
  private playOn(state: GameState, afterAIAction = false): void {
    let now = state;
    let kind = nextStep(now, this.aiPlayers);
    try {
      while (!afterAIAction && (kind === 'street' || kind === 'showdown')) {
        now = applyStep(now, kind, this.aiPlayers);
        kind = nextStep(now, this.aiPlayers);
      }
    } catch {
      kind = 'wait';
    }
    this.gameState = now;

    if (kind === 'wait') {
      if (now.isHandComplete) this.saveChipCounts();
      this.broadcastGameState();
      if (now.isHandComplete) this.scheduleAutoDeal();
      else this.startTurnTimerIfHuman();
      return;
    }

    // While the table pauses before the next card, nobody is "to act".
    this.broadcastGameState(kind === 'action' ? undefined : -1);
    const step = kind;
    this.aiTimer = setTimeout(() => {
      this.aiTimer = null;
      if (!this.gameState || this.gameState.isHandComplete) return;
      let next: GameState;
      try {
        next = applyStep(this.gameState, step, this.aiPlayers);
      } catch {
        return;
      }
      this.playOn(next, step === 'action');
    }, kind === 'action' ? AI_ACTION_DELAY : STREET_DELAY);
  }

  private clearAITimer(): void {
    if (this.aiTimer) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  private broadcastGameState(toAct?: number): void {
    if (!this.gameState) return;
    const shown = toAct === undefined ? this.gameState : { ...this.gameState, currentPlayerIndex: toAct };

    for (const rp of this.players.values()) {
      const sanitized = sanitizeForPlayer(shown, rp.seatIndex);
      this.io.to(rp.socketId).emit('game-state', sanitized);
    }
  }

  private startTurnTimerIfHuman(): void {
    if (!this.gameState || this.gameState.isHandComplete) return;

    const currentPlayer = this.gameState.players[this.gameState.currentPlayerIndex];
    if (!currentPlayer.isHuman) return;

    // Find socket for this player
    const rp = [...this.players.values()].find(p => p.seatIndex === currentPlayer.id);
    if (!rp) return;

    let seconds = TURN_TIMER_SECONDS;
    this.io.to(this.id).emit('turn-timer', { playerId: currentPlayer.id, seconds });

    this.turnTimer = setInterval(() => {
      seconds--;
      this.io.to(this.id).emit('turn-timer', { playerId: currentPlayer.id, seconds });

      if (seconds <= 0) {
        this.clearTurnTimer();
        // Auto-fold or check
        const validActions = getValidActions(this.gameState!);
        const canCheck = validActions.some(a => a.type === 'check');
        this.handleAction(rp.socketId, canCheck ? 'check' : 'fold', 0);
      }
    }, 1000);
  }

  private clearTurnTimer(): void {
    if (this.turnTimer) {
      clearInterval(this.turnTimer);
      this.turnTimer = null;
    }
  }

  /**
   * Deal the next hand automatically a few seconds after one ends, so the host
   * never has to click. Skips if the table can no longer continue (< 2 seats).
   */
  private scheduleAutoDeal(): void {
    this.clearAutoDeal();
    if (this.players.size + this.config.aiCount < 2) return;
    this.autoDealTimer = setTimeout(() => {
      this.autoDealTimer = null;
      // Still complete and someone is actually here? Deal. startHand() no-ops
      // safely if too few players have chips left; resumeIfIdle() restarts the
      // table once someone returns or rebuys.
      if (this.gameState?.isHandComplete && this.connectedCount > 0) {
        this.startHand();
      }
    }, AUTO_DEAL_DELAY_MS);
  }

  private clearAutoDeal(): void {
    if (this.autoDealTimer) {
      clearTimeout(this.autoDealTimer);
      this.autoDealTimer = null;
    }
  }

  private saveChipCounts(): void {
    if (!this.gameState) return;
    for (const p of this.gameState.players) {
      this.chipCounts.set(p.id, p.chips);
    }
    // Standings changed.
    this.io.to(this.id).emit('room-state', this.getRoomState());
  }

  private standings() {
    const row = (seatIndex: number, name: string, isAI: boolean, connected: boolean, avatar?: number) => {
      const chips = this.chipCounts.get(seatIndex) ?? this.config.buyIn;
      const buyIns = this.buyIns.get(seatIndex) ?? 1;
      return { seatIndex, name, isAI, connected, avatar, chips, buyIns, net: chips - buyIns * this.config.buyIn };
    };
    return [
      ...[...this.players.values()].map(p => row(p.seatIndex, p.name, false, p.connected, p.avatar)),
      ...[...this.aiNames.entries()].map(([seat, name]) => row(seat, name, true, true, this.aiAvatars.get(seat))),
    ].sort((a, b) => b.net - a.net);
  }

  getRoomState() {
    return {
      id: this.id,
      config: this.config,
      players: [...this.players.values()].map(p => ({
        name: p.name,
        seatIndex: p.seatIndex,
        isReady: p.isReady,
        isHost: p.socketId === this.hostSocketId,
        connected: p.connected,
        avatar: p.avatar,
      })),
      standings: this.standings(),
      aiCount: this.config.aiCount,
      isPlaying: this.gameState !== null && !this.gameState.isHandComplete,
      handNumber: this.handNumber,
    };
  }

  /** Re-send current room + (sanitized) game state to one socket after it recovers. */
  resyncPlayer(socketId: string): void {
    const rp = this.players.get(socketId);
    if (!rp) return;
    this.io.to(socketId).emit('room-state', this.getRoomState());
    if (this.gameState) {
      this.io.to(socketId).emit('game-state', sanitizeForPlayer(this.gameState, rp.seatIndex));
    }
  }

  destroy(): void {
    this.clearAITimer();
    this.clearTurnTimer();
    this.clearAutoDeal();
  }
}

export class RoomManager {
  private rooms: Map<string, ServerGameRoom> = new Map();
  private io: Server;

  constructor(io: Server) {
    this.io = io;
  }

  private generateCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return this.rooms.has(code) ? this.generateCode() : code;
  }

  createRoom(config: RoomConfig, hostSocketId: string): ServerGameRoom {
    const code = this.generateCode();
    const room = new ServerGameRoom(code, config, hostSocketId, this.io);
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code: string): ServerGameRoom | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  deleteRoom(code: string): void {
    const room = this.rooms.get(code);
    if (room) {
      room.destroy();
      this.rooms.delete(code);
    }
  }

  findRoomBySocket(socketId: string): ServerGameRoom | undefined {
    for (const room of this.rooms.values()) {
      if (room.players.has(socketId)) return room;
    }
    return undefined;
  }

  cleanup(): void {
    // Remove empty rooms
    for (const [code, room] of this.rooms) {
      if (room.players.size === 0) {
        room.destroy();
        this.rooms.delete(code);
      }
    }
  }
}
