import { Server, Socket } from 'socket.io';
import { RoomManager, RoomConfig } from './room-manager';
import type { ActionType } from '../engine/types';

const ACTION_TYPES: ActionType[] = ['fold', 'check', 'call', 'bet', 'raise', 'allin'];

// How long to hold a disconnected player's seat and chips before removing them.
// While away they sit out; the same browser reclaims the seat with its token
// (see 'rejoin-room'), so a locked phone or a page reload doesn't cost a stack.
// This MUST be >= server.ts connectionStateRecovery.maxDisconnectionDuration,
// otherwise the grace timer fires first and evicts the player (removing them
// from room.players) before connectionStateRecovery can resync them — capping
// the advertised recovery window and leaving "recovered" sockets seatless.
const DISCONNECT_GRACE_MS = 15 * 60 * 1000;

export function setupSocketHandlers(io: Server): void {
  const manager = new RoomManager(io);
  // socketId -> pending removal timer for a player who just disconnected.
  const disconnectTimers = new Map<string, NodeJS.Timeout>();

  // Cleanup empty rooms every 5 minutes
  setInterval(() => manager.cleanup(), 5 * 60 * 1000);

  io.on('connection', (socket: Socket) => {
    console.log(`[Socket] Connected: ${socket.id}${socket.recovered ? ' (recovered)' : ''}`);

    // If this socket recovered a prior session (same id), cancel its pending
    // removal — the player never really left.
    const pending = disconnectTimers.get(socket.id);
    if (pending) {
      clearTimeout(pending);
      disconnectTimers.delete(socket.id);
    }
    // Re-send current room/game state so a recovered client resyncs instantly.
    if (socket.recovered) {
      const room = manager.findRoomBySocket(socket.id);
      if (room) {
        room.setConnected(socket.id, true);
        room.resyncPlayer(socket.id);
        io.to(room.id).emit('room-state', room.getRoomState());
        room.resumeIfIdle();
      }
    }

    // Reclaim a held seat from the same browser on a brand-new connection.
    function reclaim(code: unknown, token: unknown): boolean {
      if (typeof code !== 'string' || typeof token !== 'string' || !token) return false;
      const room = manager.getRoom(code);
      const held = room?.findByToken(token);
      if (!room || !held) return false;
      const oldId = held.socketId;
      if (oldId !== socket.id) {
        const timer = disconnectTimers.get(oldId);
        if (timer) { clearTimeout(timer); disconnectTimers.delete(oldId); }
        io.sockets.sockets.get(oldId)?.leave(room.id);
        room.rebind(oldId, socket.id);
      }
      room.setConnected(socket.id, true);
      socket.join(room.id);
      socket.emit('room-joined', { code: room.id, seatIndex: held.seatIndex });
      room.resyncPlayer(socket.id);
      io.to(room.id).emit('room-state', room.getRoomState());
      room.resumeIfIdle();
      return true;
    }

    socket.on('rejoin-room', (code: string, token: string) => {
      if (!reclaim(code, token)) socket.emit('rejoin-failed');
    });

    socket.on('rebuy', () => {
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      const result = room.rebuy(socket.id);
      if (result.error) socket.emit('error', result.error);
    });

    socket.on('create-room', (config: RoomConfig, name: string, token?: string, avatar?: number) => {
      const room = manager.createRoom(config, socket.id);
      const result = room.join(socket.id, name, cleanToken(token), avatar);
      if ('error' in result) {
        socket.emit('error', result.error);
        return;
      }
      socket.join(room.id);
      socket.emit('room-created', { code: room.id });
      io.to(room.id).emit('room-state', room.getRoomState());
    });

    socket.on('join-room', (code: string, name: string, token?: string, avatar?: number) => {
      const room = manager.getRoom(code);
      if (!room) {
        socket.emit('error', 'Room not found');
        return;
      }
      // Already seated here from this browser: take the seat back instead of a second one.
      if (reclaim(code, cleanToken(token))) return;

      const result = room.join(socket.id, name, cleanToken(token), avatar);
      if ('error' in result) {
        socket.emit('error', result.error);
        return;
      }

      socket.join(room.id);
      socket.emit('room-joined', { code: room.id, seatIndex: result.seatIndex });
      io.to(room.id).emit('room-state', room.getRoomState());
      io.to(room.id).emit('chat', {
        sender: 'System',
        text: `${name} joined the room`,
        timestamp: Date.now(),
      });
    });

    socket.on('leave-room', () => {
      handleLeave(socket, manager, io);
    });

    socket.on('toggle-ready', () => {
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      room.toggleReady(socket.id);
      io.to(room.id).emit('room-state', room.getRoomState());
    });

    socket.on('start-game', () => {
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      if (socket.id !== room.hostSocketId) {
        socket.emit('error', 'Only the host can start the game');
        return;
      }
      const result = room.startHand();
      if (result.error) {
        socket.emit('error', result.error);
      }
    });

    socket.on('start-hand', () => {
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      if (socket.id !== room.hostSocketId) {
        socket.emit('error', 'Only the host can deal');
        return;
      }
      const result = room.startHand();
      if (result.error) {
        socket.emit('error', result.error);
      }
    });

    socket.on('player-action', (data: { type: string; amount?: number }) => {
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      const type = ACTION_TYPES.find(t => t === data?.type);
      if (!type) return;
      const amount = typeof data.amount === 'number' && Number.isFinite(data.amount) ? data.amount : 0;
      const result = room.handleAction(socket.id, type, amount);
      if (result.error) {
        socket.emit('error', result.error);
      }
    });

    socket.on('chat-message', (text: string) => {
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;
      room.addChat(player.name, text);
    });

    socket.on('disconnect', () => {
      console.log(`[Socket] Disconnected: ${socket.id}`);
      // Don't remove immediately — give the client a grace period to recover
      // (connectionStateRecovery reuses the same socket id). If they don't come
      // back in time, fold and remove them then.
      if (disconnectTimers.has(socket.id)) return;
      const room = manager.findRoomBySocket(socket.id);
      if (!room) return;
      room.setConnected(socket.id, false);
      io.to(room.id).emit('room-state', room.getRoomState());
      const timer = setTimeout(() => {
        disconnectTimers.delete(socket.id);
        handleLeave(socket, manager, io);
      }, DISCONNECT_GRACE_MS);
      disconnectTimers.set(socket.id, timer);
    });
  });
}

function cleanToken(token: unknown): string {
  return typeof token === 'string' ? token.slice(0, 64) : '';
}

function handleLeave(socket: Socket, manager: RoomManager, io: Server): void {
  const room = manager.findRoomBySocket(socket.id);
  if (!room) return;

  const player = room.players.get(socket.id);
  const name = player?.name ?? 'Unknown';

  room.leave(socket.id);
  socket.leave(room.id);

  if (room.playerCount === 0) {
    manager.deleteRoom(room.id);
  } else {
    io.to(room.id).emit('room-state', room.getRoomState());
    io.to(room.id).emit('chat', {
      sender: 'System',
      text: `${name} left the room`,
      timestamp: Date.now(),
    });
  }
}
