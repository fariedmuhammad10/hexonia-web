import Peer, { DataConnection } from 'peerjs';
import { SerializedGameState, TribeId } from '../game/types';

export type P2PRole = 'none' | 'host' | 'guest';

export interface P2PStatus {
  role: P2PRole;
  roomCode: string;
  connected: boolean;
  localTribe: TribeId | null;
  remoteTribe: TribeId | null;
  statusText: string;
}

type P2PMessage =
  | { type: 'welcome'; guestTribe: TribeId; state: SerializedGameState }
  | { type: 'sync_state'; state: SerializedGameState; toast?: string }
  | { type: 'chat_ping'; text: string };

const PEER_PREFIX = 'hexonia-v6-';

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `HEX-${code}`;
}

function normalizeCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^HEX-/, '').replace(/[^A-Z0-9]/g, '');
  return cleaned.slice(0, 6);
}

export interface P2PCallbacks {
  onStatusChange: (status: P2PStatus) => void;
  onReceiveState: (state: SerializedGameState, localTribe: TribeId, toast?: string) => void;
  onPeerConnected: (remoteTribe: TribeId) => void;
  onToast: (msg: string) => void;
}

/**
 * Serverless PeerJS WebRTC P2P Multiplayer controller for HEXONIA: Reborn v6.0.
 * Works directly on GitHub Pages with zero custom backend!
 * Turn-based lockstep synchronization: whichever peer owns `engine.activeHumanTribe`
 * plays their turn and broadcasts the updated `SerializedGameState` after actions & turn handoff.
 */
export class P2PMultiplayer {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private callbacks: P2PCallbacks;
  private getHostStateFn: (() => { state: SerializedGameState; guestTribe: TribeId } | null) | null = null;

  status: P2PStatus = {
    role: 'none',
    roomCode: '',
    connected: false,
    localTribe: null,
    remoteTribe: null,
    statusText: 'Offline',
  };

  constructor(callbacks: P2PCallbacks) {
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.status.role !== 'none';
  }

  isConnected(): boolean {
    return this.status.connected && this.conn !== null && this.conn.open;
  }

  /** Returns true if it is currently our local peer's turn in an online match */
  isMyTurn(activeTribe: TribeId): boolean {
    if (!this.isActive()) return true;
    return this.status.localTribe === activeTribe;
  }

  getShareUrl(): string {
    if (!this.status.roomCode) return window.location.href;
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.status.roomCode);
    return url.toString();
  }

  private emitStatus(patch: Partial<P2PStatus>): void {
    this.status = { ...this.status, ...patch };
    this.callbacks.onStatusChange(this.status);
  }

  disconnect(): void {
    try {
      this.conn?.close();
    } catch {
      // ignore
    }
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.conn = null;
    this.peer = null;
    this.getHostStateFn = null;
    this.emitStatus({
      role: 'none',
      roomCode: '',
      connected: false,
      localTribe: null,
      remoteTribe: null,
      statusText: 'Offline',
    });
  }

  /** Host a new WebRTC room and wait for a Guest player to connect */
  hostRoom(
    localTribe: TribeId,
    remoteTribe: TribeId,
    getHostState: () => { state: SerializedGameState; guestTribe: TribeId } | null
  ): string {
    this.disconnect();
    const roomCode = randomRoomCode();
    const shortId = normalizeCode(roomCode);
    const peerId = `${PEER_PREFIX}${shortId}`;
    this.getHostStateFn = getHostState;

    this.emitStatus({
      role: 'host',
      roomCode,
      connected: false,
      localTribe,
      remoteTribe,
      statusText: `Creating room ${roomCode}...`,
    });

    const peer = new Peer(peerId, { debug: 0 });
    this.peer = peer;

    peer.on('open', () => {
      this.emitStatus({
        statusText: `Waiting for Player 2 in ${roomCode}...`,
      });
      this.callbacks.onToast(`🌐 Online Room ${roomCode} ready! Share code or link with Player 2.`);
    });

    peer.on('connection', (conn) => {
      if (this.conn && this.conn.open) {
        conn.close();
        return;
      }
      this.conn = conn;
      this.bindConnection(conn, true);
    });

    peer.on('error', (err) => {
      const msg = err?.message || String(err);
      this.emitStatus({ statusText: `P2P Error: ${msg}` });
      this.callbacks.onToast(`⚠️ Online P2P error: ${msg}`);
    });

    return roomCode;
  }

  /** Join an existing WebRTC room hosted by another player */
  joinRoom(rawCode: string): void {
    const shortId = normalizeCode(rawCode);
    if (!shortId) {
      this.callbacks.onToast('Enter a valid room code (e.g. HEX-4K9P)');
      return;
    }
    this.disconnect();
    const roomCode = `HEX-${shortId}`;
    const hostPeerId = `${PEER_PREFIX}${shortId}`;

    this.emitStatus({
      role: 'guest',
      roomCode,
      connected: false,
      localTribe: null,
      remoteTribe: null,
      statusText: `Connecting to ${roomCode}...`,
    });

    const peer = new Peer({ debug: 0 });
    this.peer = peer;

    peer.on('open', () => {
      const conn = peer.connect(hostPeerId, { reliable: true });
      this.conn = conn;
      this.bindConnection(conn, false);
    });

    peer.on('error', (err) => {
      const msg = err?.message || String(err);
      this.emitStatus({ statusText: `Connection failed: ${msg}` });
      this.callbacks.onToast(`⚠️ Could not join ${roomCode}: ${msg}`);
    });
  }

  private bindConnection(conn: DataConnection, isHost: boolean): void {
    conn.on('open', () => {
      this.emitStatus({
        connected: true,
        statusText: isHost ? `Connected (${this.status.roomCode})` : `Joined ${this.status.roomCode}`,
      });
      if (isHost && this.getHostStateFn) {
        const snap = this.getHostStateFn();
        if (snap) {
          this.send({ type: 'welcome', guestTribe: snap.guestTribe, state: snap.state });
          this.callbacks.onPeerConnected(snap.guestTribe);
        }
      }
      this.callbacks.onToast(`🌐 Connected to Online P2P Room ${this.status.roomCode}!`);
    });

    conn.on('data', (raw) => {
      const msg = raw as P2PMessage;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'welcome') {
        const hostTribe = msg.state.config.playerTribe;
        this.emitStatus({
          connected: true,
          localTribe: msg.guestTribe,
          remoteTribe: hostTribe,
          statusText: `Online • ${msg.guestTribe.toUpperCase()} (${this.status.roomCode})`,
        });
        this.callbacks.onReceiveState(msg.state, msg.guestTribe, `Joined ${this.status.roomCode} as ${msg.guestTribe.toUpperCase()}!`);
      } else if (msg.type === 'sync_state') {
        if (this.status.localTribe) {
          this.callbacks.onReceiveState(msg.state, this.status.localTribe, msg.toast);
        }
      } else if (msg.type === 'chat_ping') {
        this.callbacks.onToast(`🌐 Peer: ${msg.text}`);
      }
    });

    conn.on('close', () => {
      this.emitStatus({
        connected: false,
        statusText: `Peer disconnected (${this.status.roomCode})`,
      });
      this.callbacks.onToast('⚠️ Online peer disconnected.');
    });
  }

  private send(msg: P2PMessage): void {
    if (this.conn && this.conn.open) {
      this.conn.send(msg);
    }
  }

  broadcastState(state: SerializedGameState, toast?: string): void {
    if (!this.isConnected()) return;
    this.send({ type: 'sync_state', state, toast });
  }
}
