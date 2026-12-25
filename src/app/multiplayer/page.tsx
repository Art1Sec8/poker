'use client';

import Link from 'next/link';
import { saveFamilyHand } from '@/lib/hand-history';
import { isNativeApp, saveServerUrl, serverUrl } from '@/lib/native';
import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useGame } from '@/context/GameContext';
import { useUI } from '@/context/UIContext';
import { useMultiplayer } from '@/hooks/useMultiplayer';
import { GameVariantToggle } from '@/components/shared/GameVariantToggle';
import { PokerTable } from '@/components/play/PokerTable';
import { BettingControls } from '@/components/play/BettingControls';
import { Icon } from '@/components/ui/Icon';
import { useMathCoach } from '@/hooks/useMathCoach';
import { ReviewList, reviewSummary } from '@/components/play/HandReview';
import { ActionType } from '@/engine/types';
import { Verdict } from '@/engine/coach';
import { track } from '@/lib/usage';
import { loadAvatar, saveAvatar } from '@/lib/avatars';
import { AvatarPicker, PlayerAvatar, SoundSwitch } from '@/components/ui/PlayerAvatar';
import { setSoundEnabled, soundEnabled } from '@/lib/sound';
import { useTableFeedback } from '@/hooks/useTableFeedback';

type Screen = 'lobby' | 'room' | 'playing';

export default function MultiplayerPage() {
  const { variant } = useGame();
  const { setImmersive } = useUI();
  const mp = useMultiplayer();
  const [screen, setScreen] = useState<Screen>('lobby');
  const [playerName, setPlayerName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(false);
  const [aiCount, setAICount] = useState(0);
  const [aiDifficulty, setAIDifficulty] = useState<'fish' | 'regular' | 'shark' | 'random'>('regular');
  const [blinds, setBlinds] = useState({ small: 5, big: 10 });
  const [buyIn, setBuyIn] = useState(1000);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [showStandings, setShowStandings] = useState(false);
  const [showCoach, setShowCoach] = useState(false);
  const [avatar, setAvatar] = useState(1);
  const [inApp, setInApp] = useState(false);
  const [server, setServer] = useState('');
  const [sound, setSound] = useState(false);
  useTableFeedback(mp.gameState, mp.mySeatIndex ?? undefined, mp.isPlayerTurn);
  // The coach grades your decisions privately; nobody else at the table sees it.
  const maths = useMathCoach();
  const [lastReview, setLastReview] = useState<{ hand: number; review: Verdict[] } | null>(null);

  // Remember the player's name, and prefill the room code from an invite
  // link (/multiplayer?room=CODE) so family can join with one tap.
  useEffect(() => {
    try {
      const saved = localStorage.getItem('poker-player-name');
      // Read after mount so the server-rendered markup still matches.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setPlayerName(saved);
      setAvatar(loadAvatar());
      setInApp(isNativeApp());
      setServer(serverUrl());
      setSound(soundEnabled());
    } catch { /* storage unavailable */ }
    const room = new URLSearchParams(window.location.search).get('room');
    if (room) setJoinCode(room.toUpperCase().slice(0, 6));
    // Still seated at a table from before a reload? Go straight back to it.
    mp.resume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The table closed (or our seat expired) while we were away.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!mp.roomState && screen !== 'lobby') setScreen('lobby');
  }, [mp.roomState, screen]);

  function rememberName() {
    try { localStorage.setItem('poker-player-name', playerName.trim()); } catch { /* ignore */ }
  }

  async function handleInvite() {
    if (!mp.roomState) return;
    const url = `${window.location.origin}/multiplayer?room=${mp.roomState.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Join my poker table', text: `Join my table with code ${mp.roomState.id}`, url });
      } else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch { /* share sheet dismissed */ }
  }

  const handNumber = mp.gameState?.handNumber;
  const handDone = mp.gameState?.isHandComplete;
  useEffect(() => {
    if (handNumber !== undefined && !handDone) maths.startHand(handNumber);
    if (handNumber !== undefined) track('event', 'family-hand');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handNumber]);
  // Hands are dealt automatically, so keep the last review around to read later.
  // Only when the review itself changes: on a new deal the old review is still in
  // state for one render, and must not be relabelled with the new hand number.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (handNumber !== undefined && maths.review.length > 0) setLastReview({ hand: handNumber, review: maths.review });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maths.review]);

  // Family hands go to Hand History too, on this phone only.
  useEffect(() => {
    const state = mp.gameState;
    if (!state?.isHandComplete || mp.mySeatIndex == null || !mp.roomState) return;
    if (!state.players.some(p => p.id === mp.mySeatIndex && p.holeCards.length > 0)) return;
    saveFamilyHand(state, mp.mySeatIndex, mp.roomState.id, maths.review);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mp.gameState?.isHandComplete, mp.gameState?.handNumber, maths.review]);

  function handleAction(type: ActionType, amount?: number) {
    if (mp.gameState && mp.isPlayerTurn) maths.record(mp.gameState, type, amount ?? 0);
    mp.sendAction(type, amount);
  }

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mp.chatMessages]);

  // Transition to room when room state arrives
  useEffect(() => {
    if (mp.roomState && screen === 'lobby') setScreen('room');
  }, [mp.roomState, screen]);

  // Transition to playing when game state arrives
  useEffect(() => {
    if (mp.gameState && screen === 'room') setScreen('playing');
  }, [mp.gameState, screen]);

  // Hide the bottom nav during the live game so the table owns the screen.
  useEffect(() => {
    setImmersive(screen === 'playing');
    return () => setImmersive(false);
  }, [screen, setImmersive]);

  function handleCreateRoom() {
    if (!playerName.trim()) return;
    rememberName();
    mp.createRoom({
      variant,
      smallBlind: blinds.small,
      bigBlind: blinds.big,
      buyIn,
      maxPlayers: 6,
      aiCount,
      aiDifficulty,
    }, playerName.trim(), avatar);
  }

  function handleJoinRoom() {
    if (!playerName.trim() || !joinCode.trim()) return;
    rememberName();
    mp.joinRoom(joinCode.trim(), playerName.trim(), avatar);
  }

  function handleLeave() {
    mp.leaveRoom();
    setScreen('lobby');
  }

  function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    mp.sendChat(chatInput.trim());
    setChatInput('');
  }

  const isHost = mp.roomState?.players.some(p => p.seatIndex === mp.mySeatIndex && p.isHost);

  // Error toast
  useEffect(() => {
    if (mp.error) {
      const t = setTimeout(() => mp.clearError(), 4000);
      return () => clearTimeout(t);
    }
  }, [mp.error, mp.clearError]);

  // ========== LOBBY ==========
  if (screen === 'lobby') {
    return (
      <main className="min-h-screen pb-24 pt-6">
        <div className="max-w-lg mx-auto px-4">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-3xl font-bold text-white">
                Multiplayer
              </h1>
              <p className="text-sm text-white/55 mt-0.5">One table, everyone on their own phone.</p>
            </div>
            <GameVariantToggle />
          </div>

          {/* In the iPhone app the family table needs the address of the poker server */}
          {inApp && (
            <div className="glass rounded-[14px] p-4 mb-4" data-testid="server-card">
              <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-2 block">
                Family Server
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={server}
                  onChange={e => setServer(e.target.value)}
                  placeholder="mini.your-tailnet.ts.net"
                  className="min-w-0 flex-1 h-12 bg-[#0a0d11] border border-white/15 rounded-xl px-3.5 text-base text-white placeholder:text-white/35 focus:outline-none focus:border-accent"
                />
                <button
                  onClick={() => { saveServerUrl(server); window.location.reload(); }}
                  className="h-12 px-4 rounded-xl text-sm font-semibold btn-glass"
                >
                  Save
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-white/45">
                {mp.isConnected
                  ? 'Connected. Everyone at the table uses the same address.'
                  : 'The address of the computer running the poker server. Training and solo play work without it.'}
              </p>
            </div>
          )}

          {/* Player name */}
          <div className="glass rounded-[14px] p-4 mb-4">
            <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-2 block">
              Your Name
            </label>
            <input
              type="text"
              value={playerName}
              onChange={e => setPlayerName(e.target.value)}
              maxLength={16}
              placeholder="Enter your name..."
              autoComplete="given-name"
              enterKeyHint="done"
              className="w-full h-12 bg-[#0a0d11] border border-white/15 rounded-xl px-3.5 text-base text-white placeholder:text-white/35 focus:outline-none focus:border-accent"
            />
          </div>

          {/* Join Room: what most people at the table need, so it comes first */}
          <div className="glass rounded-[14px] p-4 mb-4" data-testid="join-card">
            <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-2 block">
              Join a table
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={e => setJoinCode(e.target.value.toUpperCase())}
                maxLength={6}
                autoCapitalize="characters"
                autoCorrect="off"
                placeholder="Room code..."
                className="flex-1 min-w-0 h-12 bg-[#0a0d11] border border-white/15 rounded-xl px-3 text-base text-white placeholder:text-white/35 placeholder:tracking-normal focus:outline-none focus:border-accent uppercase tracking-[0.25em] text-center font-mono font-bold"
              />
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleJoinRoom}
                disabled={!playerName.trim() || joinCode.length < 4}
                className={`px-7 h-12 rounded-xl font-display font-semibold text-base disabled:opacity-30 ${joinCode.length >= 4 ? 'btn-primary' : 'btn-glass'}`}
              >
                Join
              </motion.button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-white/45" data-testid="join-hint">
              {joinCode.length >= 4
                ? playerName.trim() ? `Ready to join table ${joinCode}.` : `You are invited to table ${joinCode}. Type your name above, then tap Join.`
                : 'Ask the host for the code, or open the invite link they sent.'}
            </p>
          </div>

          {/* Create Room */}
          <div className="glass rounded-[14px] p-4 mb-4">
            <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-3 block">
              Or host a table
            </label>

            <div className="space-y-3">
              {/* AI Opponents */}
              <div>
                <label className="text-[11px] text-white/45 uppercase tracking-wider mb-1 block">AI Opponents</label>
                <div className="flex gap-2">
                  {[0, 1, 2, 3, 4].map(n => (
                    <button
                      key={n}
                      onClick={() => setAICount(n)}
                      className={`flex-1 h-10 rounded-xl font-bold text-sm transition-all ${
                        aiCount === n
                          ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                          : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {aiCount > 0 && (
                <div>
                  <label className="text-[11px] text-white/45 uppercase tracking-wider mb-1 block">AI Difficulty</label>
                  <div className="flex gap-2">
                    {(['fish', 'regular', 'shark', 'random'] as const).map(d => (
                      <button
                        key={d}
                        onClick={() => setAIDifficulty(d)}
                        className={`flex-1 h-10 rounded-xl text-xs font-bold capitalize transition-all ${
                          aiDifficulty === d
                            ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                            : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Blinds */}
              <div>
                <label className="text-[11px] text-white/45 uppercase tracking-wider mb-1 block">Blinds</label>
                <div className="flex gap-2">
                  {[{ s: 1, b: 2 }, { s: 5, b: 10 }, { s: 25, b: 50 }, { s: 50, b: 100 }].map(bl => (
                    <button
                      key={bl.s}
                      onClick={() => setBlinds({ small: bl.s, big: bl.b })}
                      className={`flex-1 h-10 rounded-xl text-xs font-bold transition-all ${
                        blinds.small === bl.s
                          ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                          : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      {bl.s}/{bl.b}
                    </button>
                  ))}
                </div>
              </div>

              {/* Buy-in */}
              <div>
                <label className="text-[11px] text-white/45 uppercase tracking-wider mb-1 block">Buy-in</label>
                <div className="flex gap-2">
                  {[500, 1000, 2000, 5000].map(amt => (
                    <button
                      key={amt}
                      onClick={() => setBuyIn(amt)}
                      className={`flex-1 h-10 rounded-xl text-xs font-bold transition-all ${
                        buyIn === amt
                          ? 'bg-accent/12 text-accent border border-accent/60 shadow-[0_0_16px_-6px_var(--accent)]'
                          : 'text-white/75 bg-white/5 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={handleCreateRoom}
              disabled={!playerName.trim()}
              className="w-full mt-4 h-13 py-3.5 rounded-[14px] font-display font-bold text-base btn-primary disabled:opacity-30"
            >
              Create Room
            </motion.button>
          </div>

          {/* Avatar and sounds */}
          <div className="glass rounded-[14px] p-4 mt-4">
            <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-3 block">
              Your Avatar
            </label>
            <AvatarPicker value={avatar} onChange={a => { setAvatar(a); saveAvatar(a); }} />
            <div className="mt-4 border-t border-white/[0.07] pt-3.5">
              <SoundSwitch on={sound} onChange={on => { setSound(on); setSoundEnabled(on); }} />
            </div>
          </div>

          <p className="mt-4 text-center text-xs text-white/50">
            New to poker? <Link href="/help" className="font-semibold text-accent underline-offset-2 hover:underline">How to play</Link>
          </p>

          {/* Connection status */}
          <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-white/45">
            <div className={`w-2 h-2 rounded-full ${mp.isConnected ? 'bg-emerald-400' : 'bg-red-400'}`} />
            {mp.isConnected ? 'Connected' : 'Connecting...'}
          </div>
        </div>
      </main>
    );
  }

  // ========== ROOM (Waiting) ==========
  if (screen === 'room' && mp.roomState) {
    return (
      <main className="min-h-screen pb-24 pt-6">
        <div className="max-w-lg mx-auto px-4">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <button onClick={handleLeave} className="h-9 px-3.5 rounded-full bg-white/10 text-white/75 text-xs font-semibold">
              &larr; Leave
            </button>
            <h1 className="text-lg font-bold text-white">
              Room
            </h1>
            <div className="w-[76px]" />
          </div>

          {/* Room code + invite */}
          <div className="glass rounded-[14px] p-5 mb-4 text-center shadow-[0_0_60px_-24px_var(--accent)]">
            <p className="text-[10px] font-medium uppercase tracking-[0.3em] text-white/45">Room code</p>
            <div className="font-mono font-semibold text-accent text-4xl tracking-[0.3em] pl-[0.3em] my-2 [text-shadow:0_0_24px_rgba(95,233,208,0.55)]" data-testid="room-code">{mp.roomState.id}</div>
            <button
              onClick={handleInvite}
              className="mt-2 inline-flex items-center gap-2 h-10 px-5 rounded-full bg-white text-black text-sm font-semibold active:scale-95 transition-transform"
            >
              <Icon name="share" size={17} />
              {copied ? 'Link copied' : 'Invite family'}
            </button>
          </div>

          {/* Room info */}
          <div className="glass rounded-[14px] p-4 mb-4">
            <div className="flex justify-between text-[11px] font-semibold text-white/65 uppercase tracking-wider">
              <span>{mp.roomState.config.variant}</span>
              <span>Blinds {mp.roomState.config.smallBlind}/{mp.roomState.config.bigBlind}</span>
              <span>Buy-in ${mp.roomState.config.buyIn}</span>
            </div>
          </div>

          {/* Players */}
          <div className="glass rounded-[14px] p-4 mb-4">
            <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-3 block">
              Players ({mp.roomState.players.length + mp.roomState.aiCount})
            </label>
            <div className="space-y-2">
              {mp.roomState.players.map(p => (
                <div key={p.seatIndex} className="flex items-center justify-between py-2 px-2.5 rounded-xl bg-[#0a0d11]/70">
                  <div className="flex items-center gap-2">
                    <PlayerAvatar avatar={p.avatar} name={p.name} size={32} />
                    <span className="text-sm font-semibold text-white">{p.name}</span>
                    {p.isHost && <span className="text-[9px] font-bold text-[#02130f] bg-accent px-1.5 py-0.5 rounded-full uppercase tracking-wider">Host</span>}
                  </div>
                  <span className={`text-[10px] font-bold uppercase tracking-wider ${!p.connected ? 'text-[#ff9aab]' : p.isReady ? 'text-win' : 'text-white/40'}`}>
                    {!p.connected ? 'Away' : p.isReady ? 'Ready' : 'Not Ready'}
                  </span>
                </div>
              ))}
              {mp.roomState.aiCount > 0 && (
                <div className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-midnight/30 opacity-60">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-[10px] font-bold text-white/70">AI</div>
                    <span className="text-sm text-mist/60">{mp.roomState.aiCount} AI Player{mp.roomState.aiCount > 1 ? 's' : ''}</span>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-400/60 uppercase tracking-wider">Ready</span>
                </div>
              )}
            </div>
          </div>

          {/* Chat */}
          <div className="glass rounded-[14px] p-4 mb-4">
            <label className="text-[11px] text-white/55 uppercase tracking-wider font-semibold mb-2 block">Chat</label>
            <div className="h-28 overflow-y-auto mb-2 space-y-1">
              {mp.chatMessages.map((msg, i) => (
                <div key={i} className="text-[13px]">
                  <span className={`font-semibold ${msg.sender === 'System' ? 'text-white/45' : 'text-accent'}`}>{msg.sender}: </span>
                  <span className="text-white/80">{msg.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <form onSubmit={handleSendChat} className="flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                maxLength={200}
                placeholder="Type a message..."
                className="flex-1 min-w-0 h-10 bg-[#0a0d11] border border-white/15 rounded-xl px-3 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-accent"
              />
              <button type="submit" className="px-4 h-10 rounded-xl text-sm font-semibold btn-glass">
                Send
              </button>
            </form>
          </div>

          {/* Action buttons: guests say they are ready, the host starts the game */}
          {(() => {
            const me = mp.roomState.players.find(p => p.seatIndex === mp.mySeatIndex);
            const notReady = mp.roomState.players.filter(p => !p.isReady && p.seatIndex !== mp.mySeatIndex).map(p => p.name);
            const hint = isHost
              ? notReady.length > 0
                ? `Waiting for ${notReady.join(' and ')} to tap Ready.`
                : mp.roomState.players.length < 2 && mp.roomState.config.aiCount === 0
                  ? 'Invite someone, or add AI players, to start.'
                  : 'Everyone is ready.'
              : me?.isReady ? 'You are ready. The host starts the game.' : 'Tap Ready when you are set. The host starts the game.';
            return (
              <>
                <p className="mb-2 text-center text-xs text-white/55" data-testid="room-hint">{hint}</p>
                <div className="flex gap-3">
                  {!isHost && (
                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      onClick={mp.toggleReady}
                      className={`flex-1 h-14 rounded-[14px] font-display font-bold text-base transition-all ${
                        me?.isReady ? 'bg-win/15 text-win ring-1 ring-win/60' : 'btn-primary'
                      }`}
                    >
                      {me?.isReady ? 'Ready!' : 'Ready Up'}
                    </motion.button>
                  )}
                  {isHost && (
                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      onClick={() => {
                        // The host is ready by pressing Start.
                        if (!me?.isReady) mp.toggleReady();
                        mp.startGame();
                      }}
                      disabled={notReady.length > 0}
                      className="flex-1 h-14 rounded-[14px] font-display font-bold text-base btn-primary disabled:opacity-30"
                    >
                      Start Game
                    </motion.button>
                  )}
                </div>
              </>
            );
          })()}
        </div>

        <ErrorToast error={mp.error} />
      </main>
    );
  }

  // ========== PLAYING ==========
  const standings = mp.roomState?.standings ?? [];
  const mine = standings.find(s => !s.isAI && s.seatIndex === mp.mySeatIndex);
  const inHand = !!mp.gameState?.players.some(p => p.id === mp.mySeatIndex);
  const canRebuy = !!mine && mine.chips === 0 && (!inHand || !!mp.gameState?.isHandComplete);

  if (!mp.gameState) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-accent/50 animate-pulse">Waiting for game...</div>
      </main>
    );
  }

  return (
    <main className="h-dvh overflow-hidden pt-2 flex flex-col pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {/* Header */}
      <div className="h-10 shrink-0 flex items-center justify-between px-3">
        <button onClick={handleLeave} className="h-9 px-3.5 rounded-full bg-white/10 text-white/75 text-xs font-semibold">
          Leave
        </button>
        <div className="text-center">
          <div className="font-display text-sm font-bold text-white leading-tight">
            Hand #{mp.gameState.handNumber}
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/45 leading-tight">
            {mp.gameState.variant === 'plo' ? 'Omaha' : 'Hold’em'} &middot; Room <span className="font-mono">{mp.roomState?.id}</span>
          </div>
        </div>
        <div className="flex gap-1.5">
          <button onClick={() => setShowCoach(true)} aria-label="Coach review" className="relative w-9 h-9 rounded-full bg-white/10 text-white/75 flex items-center justify-center">
            <Icon name="coach" size={18} />
            {lastReview?.review.some(v => v.grade === 'mistake') && (
              <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-crimson ring-2 ring-[#0a0d11]" />
            )}
          </button>
          <button onClick={() => setShowStandings(true)} aria-label="Standings" className="w-9 h-9 rounded-full bg-white/10 text-white/75 flex items-center justify-center">
            <Icon name="stats" size={18} />
          </button>
          <button onClick={() => setShowChat(!showChat)} aria-label="Chat" className="w-9 h-9 rounded-full bg-white/10 text-white/75 flex items-center justify-center">
            <Icon name="chat" size={18} />
          </button>
        </div>
      </div>

      {/* Connection indicator */}
      {!mp.isConnected && (
        <div className="mx-4 mb-2 py-1.5 px-3 rounded-lg bg-crimson/20 text-[#ff9aab] text-xs text-center font-semibold">
          Reconnecting...
        </div>
      )}

      {/* Poker table */}
      <div className="flex-1 min-h-0 px-2 pb-1 overflow-y-auto hide-scrollbar">
        <PokerTable
          state={mp.gameState}
          heroId={mp.mySeatIndex ?? undefined}
          timerSeconds={mp.turnTimer?.seconds ?? 45}
          timerTotal={45}
          isTimerRunning={mp.turnTimer !== null && !mp.gameState.isHandComplete}
        />
      </div>

      {/* Hand complete overlay */}
      <AnimatePresence>
        {mp.gameState.isHandComplete && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="px-4 mb-2"
          >
            <div className="glass rounded-[14px] p-3.5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50 mb-1">
                Hand Complete
              </p>
              {mp.gameState.showdownResult && (
                <p className="font-display text-[17px] font-bold text-white leading-snug mb-1">
                  {(() => {
                    const r = mp.gameState!.showdownResult!;
                    const names = r.winners.map(w => (w.id === mp.mySeatIndex ? 'You' : w.name));
                    const who = names.join(' & ');
                    const verb = names.length > 1 ? 'split' : names[0] === 'You' ? 'win' : 'wins';
                    if (r.wonByFold) return `${who} ${verb} — everyone else folded`;
                    // If winners hold different hands (main pot vs side pot), label
                    // each with their own hand instead of one shared description.
                    const distinct = new Set(r.winners.map(w => w.handDescription));
                    if (r.winners.length > 1 && distinct.size > 1) {
                      return r.winners
                        .map(w => `${w.id === mp.mySeatIndex ? 'You' : w.name} ${w.id === mp.mySeatIndex ? 'win' : 'wins'} with ${w.handDescription}`)
                        .join('; ');
                    }
                    return `${who} ${verb} with ${r.handDescription}`;
                  })()}
                </p>
              )}
              <p className="text-sm text-white/55 mb-2">Next hand starting&hellip;</p>
              {isHost && (
                <button
                  onClick={mp.startHand}
                  className="w-full h-12 rounded-[14px] font-display font-bold text-base btn-primary"
                >
                  Deal Now
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Out of chips: buy back in */}
      {canRebuy && (
        <div className="px-4 mb-2">
          <div className="glass rounded-[14px] p-3.5 text-center" data-testid="rebuy-panel">
            <p className="font-display text-[15px] font-bold text-white mb-0.5">You&rsquo;re out of chips</p>
            <p className="text-xs text-white/55 mb-2.5">Buy back in and you&rsquo;re dealt into the next hand.</p>
            <button onClick={mp.rebuy} className="w-full h-12 rounded-[14px] font-display font-bold text-base btn-primary">
              Rebuy ${mp.roomState?.config.buyIn}
            </button>
          </div>
        </div>
      )}

      {/* Betting controls */}
      {!mp.gameState.isHandComplete && !canRebuy && (
        <div className="px-4">
          <BettingControls
            validActions={mp.validActions}
            pot={mp.gameState.pot}
            committed={mp.gameState.players[mp.gameState.currentPlayerIndex]?.currentBet ?? 0}
            waitingFor={mp.gameState.players[mp.gameState.currentPlayerIndex]?.name}
            onAction={handleAction}
            disabled={!mp.isPlayerTurn}
          />
        </div>
      )}

      {/* Chat drawer */}
      <AnimatePresence>
        {showChat && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25 }}
            className="fixed bottom-0 left-0 right-0 z-50 rounded-t-3xl border-t border-white/12 bg-[#0d1116] shadow-[0_-20px_60px_rgba(0,0,0,0.7)] pb-[env(safe-area-inset-bottom)]"
          >
            <div className="max-w-lg mx-auto p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] text-white/55 uppercase tracking-wider font-semibold">Chat</span>
                <button onClick={() => setShowChat(false)} aria-label="Close chat" className="w-8 h-8 rounded-full bg-white/10 text-white/70 text-lg leading-none">&times;</button>
              </div>
              <div className="h-40 overflow-y-auto mb-2 space-y-1">
                {mp.chatMessages.map((msg, i) => (
                  <div key={i} className="text-[13px]">
                    <span className={`font-semibold ${msg.sender === 'System' ? 'text-white/45' : 'text-accent'}`}>{msg.sender}: </span>
                    <span className="text-white/80">{msg.text}</span>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              <form onSubmit={handleSendChat} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  maxLength={200}
                  placeholder="Type a message..."
                  className="flex-1 min-w-0 h-10 bg-[#0a0d11] border border-white/15 rounded-xl px-3 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-accent"
                />
                <button type="submit" className="px-4 h-10 rounded-xl text-sm font-semibold btn-glass">
                  Send
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Coach sheet: private review of your own decisions */}
      <AnimatePresence>
        {showCoach && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25 }}
            className="fixed bottom-0 left-0 right-0 z-50 rounded-t-3xl border-t border-white/12 bg-[#0d1116] shadow-[0_-20px_60px_rgba(0,0,0,0.7)] pb-[env(safe-area-inset-bottom)]"
            data-testid="coach-sheet"
          >
            <div className="max-w-lg mx-auto p-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] text-white/55 uppercase tracking-wider font-semibold">
                  Coach {lastReview ? `· hand ${lastReview.hand}` : ''}
                </span>
                <button onClick={() => setShowCoach(false)} aria-label="Close coach" className="w-8 h-8 rounded-full bg-white/10 text-white/70 text-lg leading-none">&times;</button>
              </div>
              {lastReview ? (
                <>
                  <p className="mb-2 text-[11px] text-white/40">{reviewSummary(lastReview.review)}</p>
                  <div className="max-h-[45vh] overflow-y-auto">
                    <ReviewList key={lastReview.hand + '-' + lastReview.review.length} review={lastReview.review} />
                  </div>
                </>
              ) : (
                <p className="py-4 text-sm text-white/50">Play a hand and the coach reviews each decision you made.</p>
              )}
              <p className="mt-3 text-[11px] leading-relaxed text-white/40">
                Only you can see this. Mistakes are saved to Drills under &ldquo;Fix my mistakes&rdquo;.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Standings sheet */}
      <AnimatePresence>
        {showStandings && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25 }}
            className="fixed bottom-0 left-0 right-0 z-50 rounded-t-3xl border-t border-white/12 bg-[#0d1116] shadow-[0_-20px_60px_rgba(0,0,0,0.7)] pb-[env(safe-area-inset-bottom)]"
            data-testid="standings"
          >
            <div className="max-w-lg mx-auto p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] text-white/55 uppercase tracking-wider font-semibold">Standings &middot; hand {mp.gameState.handNumber}</span>
                <button onClick={() => setShowStandings(false)} aria-label="Close standings" className="w-8 h-8 rounded-full bg-white/10 text-white/70 text-lg leading-none">&times;</button>
              </div>
              <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
                {standings.map((s, i) => (
                  <div key={s.seatIndex} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${!s.isAI && s.seatIndex === mp.mySeatIndex ? 'bg-accent/10 ring-1 ring-accent/40' : 'bg-[#0a0d11]/70'}`}>
                    <span className="w-5 text-center font-display text-sm font-bold text-white/45">{i + 1}</span>
                    <PlayerAvatar avatar={s.avatar} name={s.name} size={32} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {s.name}
                        {s.isAI && <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-white/40">AI</span>}
                        {!s.connected && <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-[#ff9aab]">Away</span>}
                      </div>
                      <div className="text-[11px] text-white/45">
                        ${s.chips} &middot; {s.buyIns} buy-in{s.buyIns > 1 ? 's' : ''}
                      </div>
                    </div>
                    <span className={`font-display text-[15px] font-bold ${s.net > 0 ? 'text-win' : s.net < 0 ? 'text-[#ff9aab]' : 'text-white/60'}`}>
                      {s.net > 0 ? '+' : s.net < 0 ? '\u2212' : ''}${Math.abs(s.net)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-white/40 text-center">Updated after each hand.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ErrorToast error={mp.error} />
    </main>
  );
}

function ErrorToast({ error }: { error: string | null }) {
  return (
    <AnimatePresence>
      {error && (
        <motion.div
          initial={{ opacity: 0, y: 50 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 50 }}
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-crimson text-white text-sm font-semibold px-4 py-2 rounded-full shadow-lg"
        >
          {error}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
