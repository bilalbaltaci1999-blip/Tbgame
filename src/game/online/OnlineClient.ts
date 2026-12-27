import {
  ClientMessage,
  CONNECTION_STATUS_LABELS,
  ConnectionState,
  CustomRoomState,
  CustomRoomSummary,
  isValidWebSocketUrl,
  MatchmakingState,
  ONLINE_CLIENT_STATE_INTERVAL_MS,
  ONLINE_PING_INTERVAL_MS,
  ONLINE_SLOW_RTT_MS,
  OnlineLobbyMode,
  OnlineRegion,
  OnlineRoomSnapshot,
  PartyInviteEntry,
  PartyState,
  PROTOCOL_VERSION,
  PublicPlayerProfile,
  RoomVisibility,
  sanitizePlayerName,
  sanitizeRoomId,
  ServerMessage,
  SocialStateSnapshot,
} from './protocol';
import { TeamId, WeaponId } from '../types';

export interface OnlineClientEvents {
  onStatusChange?: (state: ConnectionState, label: string, detail?: string) => void;
  onAuthOk?: (info: {
    accountId: string;
    profile: PublicPlayerProfile;
    resumed: boolean;
  }) => void;
  onSocialState?: (social: SocialStateSnapshot) => void;
  onSearchResults?: (query: string, results: PublicPlayerProfile[]) => void;
  onProfileData?: (profile: PublicPlayerProfile) => void;
  onPartyState?: (party: PartyState | null, pendingInvites: PartyInviteEntry[]) => void;
  onPartyInviteReceived?: (invite: PartyInviteEntry) => void;
  onRoomList?: (rooms: CustomRoomSummary[]) => void;
  onCustomRoomState?: (room: CustomRoomState | null) => void;
  onMatchmakingState?: (matchmaking: MatchmakingState) => void;
  onMatchFound?: (ev: Extract<ServerMessage, { type: 'match_found' }>) => void;
  onLobbyNotice?: (kind: 'info' | 'success' | 'error', message: string) => void;
  // Stage 7 combat events
  onJoined?: (info: {
    playerId: string;
    roomId: string;
    matchId: string;
    reconnected: boolean;
    snapshot: OnlineRoomSnapshot;
  }) => void;
  onSnapshot?: (snapshot: OnlineRoomSnapshot) => void;
  onCorrection?: (x: number, y: number, z: number, reason: string) => void;
  onFireEvent?: (ev: Extract<ServerMessage, { type: 'fire_event' }>) => void;
  onReloadEvent?: (ev: Extract<ServerMessage, { type: 'reload_event' }>) => void;
  onSwitchEvent?: (ev: Extract<ServerMessage, { type: 'switch_event' }>) => void;
  onDamageEvent?: (ev: Extract<ServerMessage, { type: 'damage_event' }>) => void;
  onPlayerLeft?: (ev: Extract<ServerMessage, { type: 'player_left' }>) => void;
  onRoundEvent?: (ev: Extract<ServerMessage, { type: 'round_event' }>) => void;
  onError?: (code: string, message: string) => void;
  onRttUpdate?: (rttMs: number | null) => void;
}

export interface OnlineJoinParams {
  serverUrl: string;
  roomId: string;
  playerName: string;
  preferredTeam?: TeamId;
}

const MAX_RECONNECT_ATTEMPTS = 4;
const CONNECT_TIMEOUT_MS = 6500;

/**
 * Unified WebSocket client for Stage 7 live combat and Stage 8 lobby/social/party/room/matchmaking.
 * - All tokens (`resumeToken`, `sessionToken`) live strictly in JS memory (never localStorage).
 * - Measures real RTT via ping/pong; never fakes players, queue counts, or statuses.
 */
export class OnlineClient {
  private ws: WebSocket | null = null;
  private events: OnlineClientEvents;
  private state: ConnectionState = 'idle';
  private serverUrl = '';
  private roomId = '';
  private playerName = '';
  private preferredTeam: TeamId | undefined;
  private pendingDirectJoin = false;
  private accountId: string | null = null;
  private resumeToken: string | null = null;
  private playerId: string | null = null;
  private matchId: string | null = null;
  private sessionToken: string | null = null;
  private lastRttMs: number | null = null;
  private intentionalDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private connectTimer: number | null = null;
  private pingTimer: number | null = null;
  private moveSeq = 1;
  private lastStateSentMs = 0;
  private lastSentSig = '';

  constructor(events: OnlineClientEvents = {}) {
    this.events = events;
  }

  getConnectionState(): ConnectionState {
    return this.state;
  }

  getStatusLabel(): string {
    return CONNECTION_STATUS_LABELS[this.state];
  }

  getAccountId(): string | null {
    return this.accountId;
  }

  getPlayerId(): string | null {
    return this.playerId;
  }

  getRoomId(): string {
    return this.roomId;
  }

  getMatchId(): string | null {
    return this.matchId;
  }

  getRttMs(): number | null {
    return this.lastRttMs;
  }

  getServerUrl(): string {
    return this.serverUrl;
  }

  isAuthenticated(): boolean {
    return this.accountId !== null && (this.state === 'connected' || this.state === 'slow');
  }

  isJoined(): boolean {
    return this.playerId !== null && (this.state === 'connected' || this.state === 'slow');
  }

  private setState(next: ConnectionState, detail?: string): void {
    this.state = next;
    this.events.onStatusChange?.(next, CONNECTION_STATUS_LABELS[next], detail);
  }

  /** Connects to server and authenticates profile for Stage 8 lobby hub. */
  connectLobby(serverUrl: string, playerName: string): boolean {
    const cleanUrl = serverUrl.trim();
    const cleanName = sanitizePlayerName(playerName);
    if (!isValidWebSocketUrl(cleanUrl)) {
      this.setState('unavailable', 'Geçerli bir ws:// veya wss:// sunucu adresi girin.');
      this.events.onError?.('bad_url', 'Geçerli bir ws:// veya wss:// sunucu adresi girin.');
      return false;
    }
    if (!cleanName) {
      this.events.onError?.('bad_name', 'Oyuncu adı 2–18 karakter olmalıdır.');
      return false;
    }

    this.disconnect(false);
    this.intentionalDisconnect = false;
    this.serverUrl = cleanUrl;
    this.playerName = cleanName;
    this.pendingDirectJoin = false;
    this.roomId = '';
    this.playerId = null;
    this.matchId = null;
    this.sessionToken = null;
    this.reconnectAttempts = 0;
    this.openSocket(false);
    return true;
  }

  /** Stage 7 shortcut: connects directly into a room code. */
  connectAndJoin(params: OnlineJoinParams): boolean {
    const cleanUrl = params.serverUrl.trim();
    const cleanRoom = sanitizeRoomId(params.roomId);
    const cleanName = sanitizePlayerName(params.playerName);
    if (!isValidWebSocketUrl(cleanUrl)) {
      this.setState('unavailable', 'Geçerli bir ws:// veya wss:// sunucu adresi girin.');
      this.events.onError?.('bad_url', 'Geçerli bir ws:// veya wss:// sunucu adresi girin.');
      return false;
    }
    if (!cleanRoom || !cleanName) {
      this.events.onError?.('bad_message', 'Oda kodu ve oyuncu adı geçerli olmalıdır.');
      return false;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.serverUrl === cleanUrl) {
      this.roomId = cleanRoom;
      this.playerName = cleanName;
      this.preferredTeam = params.preferredTeam;
      this.send({
        type: 'join_room',
        roomId: cleanRoom,
        playerName: cleanName,
        team: params.preferredTeam,
      });
      return true;
    }

    this.disconnect(false);
    this.intentionalDisconnect = false;
    this.serverUrl = cleanUrl;
    this.roomId = cleanRoom;
    this.playerName = cleanName;
    this.preferredTeam = params.preferredTeam;
    this.pendingDirectJoin = true;
    this.reconnectAttempts = 0;
    this.openSocket(false);
    return true;
  }

  private openSocket(isReconnect: boolean): void {
    this.clearTimers();
    this.setState(isReconnect ? 'reconnecting' : 'connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.serverUrl);
    } catch {
      this.handleOpenFailure(isReconnect);
      return;
    }

    this.ws = ws;
    let opened = false;

    this.connectTimer = window.setTimeout(() => {
      if (!opened && this.ws === ws) {
        try {
          ws.close();
        } catch {
          // Ignore close errors
        }
        this.handleOpenFailure(isReconnect);
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      opened = true;
      this.clearConnectTimer();
      this.reconnectAttempts = 0;
      this.send({ type: 'hello', protocolVersion: PROTOCOL_VERSION });
      this.send({
        type: 'auth_profile',
        playerName: this.playerName,
        resumeToken: this.resumeToken ?? undefined,
      });
      if (this.pendingDirectJoin && this.roomId) {
        this.setState('joining');
        this.send({
          type: 'join_room',
          roomId: this.roomId,
          playerName: this.playerName,
          team: this.preferredTeam,
          reconnectToken: isReconnect && this.sessionToken ? this.sessionToken : undefined,
        });
      } else if (isReconnect && this.roomId && this.sessionToken) {
        this.send({
          type: 'join_room',
          roomId: this.roomId,
          playerName: this.playerName,
          reconnectToken: this.sessionToken,
        });
      }
      this.startPingLoop();
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || typeof event.data !== 'string') return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      this.handleServerMessage(msg);
    };

    ws.onerror = () => {
      // Actual transition handled in onclose
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearTimers();
      this.lastRttMs = null;
      this.events.onRttUpdate?.(null);

      if (this.intentionalDisconnect) {
        this.setState('disconnected');
        return;
      }

      if (!opened && !this.resumeToken && !this.sessionToken) {
        this.handleOpenFailure(isReconnect);
        return;
      }

      this.scheduleReconnect();
    };
  }

  private handleOpenFailure(isReconnect: boolean): void {
    this.clearTimers();
    this.ws = null;
    if (isReconnect && (this.resumeToken || this.sessionToken) && this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      this.scheduleReconnect();
      return;
    }
    this.setState(
      'unavailable',
      'Oyun sunucusuna ulaşılamadı. Adresi ve sunucunun çalıştığını kontrol edin.',
    );
  }

  private scheduleReconnect(): void {
    if ((!this.resumeToken && !this.sessionToken) || this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.sessionToken = null;
      this.playerId = null;
      this.setState('expired', 'Yeniden bağlanma denemeleri tamamlanamadı.');
      return;
    }
    this.reconnectAttempts += 1;
    const delayMs = Math.min(8000, 900 * Math.pow(2, this.reconnectAttempts - 1));
    this.setState('reconnecting', `Deneme ${this.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}`);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalDisconnect) this.openSocket(true);
    }, delayMs);
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        return;

      case 'auth_ok':
        this.accountId = msg.accountId;
        this.resumeToken = msg.resumeToken;
        if (this.state !== 'joining') this.setState('connected');
        this.events.onAuthOk?.({
          accountId: msg.accountId,
          profile: msg.profile,
          resumed: msg.resumed,
        });
        return;

      case 'social_state':
        this.events.onSocialState?.(msg.social);
        return;

      case 'search_results':
        this.events.onSearchResults?.(msg.query, msg.results);
        return;

      case 'profile_data':
        this.events.onProfileData?.(msg.profile);
        return;

      case 'party_state':
        this.events.onPartyState?.(msg.party, msg.pendingInvites);
        return;

      case 'party_invite_received':
        this.events.onPartyInviteReceived?.(msg.invite);
        return;

      case 'room_list':
        this.events.onRoomList?.(msg.rooms);
        return;

      case 'custom_room_state':
        this.events.onCustomRoomState?.(msg.room);
        return;

      case 'matchmaking_state':
        this.events.onMatchmakingState?.(msg.matchmaking);
        return;

      case 'match_found':
        this.events.onMatchFound?.(msg);
        return;

      case 'lobby_notice':
        this.events.onLobbyNotice?.(msg.kind, msg.message);
        return;

      case 'room_joined':
        this.playerId = msg.playerId;
        this.sessionToken = msg.sessionToken;
        this.roomId = msg.roomId;
        this.matchId = msg.matchId;
        this.pendingDirectJoin = false;
        this.setState('connected');
        this.events.onJoined?.({
          playerId: msg.playerId,
          roomId: msg.roomId,
          matchId: msg.matchId,
          reconnected: msg.reconnected,
          snapshot: msg.snapshot,
        });
        return;

      case 'state_snapshot':
        this.events.onSnapshot?.(msg.snapshot);
        return;

      case 'state_correction':
        this.events.onCorrection?.(msg.x, msg.y, msg.z, msg.reason);
        return;

      case 'fire_event':
        this.events.onFireEvent?.(msg);
        return;

      case 'reload_event':
        this.events.onReloadEvent?.(msg);
        return;

      case 'switch_event':
        this.events.onSwitchEvent?.(msg);
        return;

      case 'damage_event':
        this.events.onDamageEvent?.(msg);
        return;

      case 'player_left':
        this.events.onPlayerLeft?.(msg);
        return;

      case 'round_event':
        this.events.onRoundEvent?.(msg);
        return;

      case 'pong': {
        const rtt = Math.max(0, Math.round(performance.now() - msg.clientTimeMs));
        this.lastRttMs = rtt;
        this.events.onRttUpdate?.(rtt);
        if (this.accountId !== null || this.playerId !== null) {
          if (rtt > ONLINE_SLOW_RTT_MS && this.state === 'connected') {
            this.setState('slow', `${rtt} ms`);
          } else if (rtt <= ONLINE_SLOW_RTT_MS && this.state === 'slow') {
            this.setState('connected');
          }
        }
        return;
      }

      case 'error':
        if (msg.code === 'session_expired') {
          this.sessionToken = null;
          this.playerId = null;
          this.setState('expired', msg.message);
        }
        this.events.onError?.(msg.code, msg.message);
        return;
    }
  }

  private startPingLoop(): void {
    this.clearPingTimer();
    const sendPing = () => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', clientTimeMs: performance.now() });
      }
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, ONLINE_PING_INTERVAL_MS);
  }

  // ---------- Stage 8 Social / Party / Custom Room / Matchmaking senders ----------

  searchPlayers(query: string): void {
    this.send({ type: 'search_players', query });
  }

  getProfile(accountId: string): void {
    this.send({ type: 'profile_get', accountId });
  }

  sendFriendRequest(targetAccountId: string): void {
    this.send({ type: 'friend_request_send', targetAccountId });
  }

  respondFriendRequest(requestId: string, accept: boolean): void {
    this.send({ type: 'friend_request_respond', requestId, accept });
  }

  removeFriend(targetAccountId: string): void {
    this.send({ type: 'friend_remove', targetAccountId });
  }

  blockPlayer(targetAccountId: string): void {
    this.send({ type: 'player_block', targetAccountId });
  }

  unblockPlayer(targetAccountId: string): void {
    this.send({ type: 'player_unblock', targetAccountId });
  }

  createParty(mode: OnlineLobbyMode = 'tactical5v5'): void {
    this.send({ type: 'party_create', mode });
  }

  sendPartyInvite(targetAccountId: string): void {
    this.send({ type: 'party_invite_send', targetAccountId });
  }

  respondPartyInvite(inviteId: string, accept: boolean): void {
    this.send({ type: 'party_invite_respond', inviteId, accept });
  }

  cancelPartyInvite(inviteId: string): void {
    this.send({ type: 'party_invite_cancel', inviteId });
  }

  leaveParty(): void {
    this.send({ type: 'party_leave' });
  }

  kickPartyMember(targetAccountId: string): void {
    this.send({ type: 'party_kick', targetAccountId });
  }

  transferPartyLeader(targetAccountId: string): void {
    this.send({ type: 'party_transfer_leader', targetAccountId });
  }

  setPartyReady(ready: boolean): void {
    this.send({ type: 'party_set_ready', ready });
  }

  setPartyMode(mode: OnlineLobbyMode): void {
    this.send({ type: 'party_set_mode', mode });
  }

  requestRoomList(): void {
    this.send({ type: 'room_list_request' });
  }

  createCustomRoom(params: {
    roomName: string;
    password?: string;
    mode: OnlineLobbyMode;
    teamSize: number;
    roundsToWin: number;
    visibility: RoomVisibility;
  }): void {
    this.send({
      type: 'custom_room_create',
      roomName: params.roomName,
      password: params.password || undefined,
      mode: params.mode,
      mapId: 'kiyi_deposu',
      teamSize: params.teamSize,
      roundsToWin: params.roundsToWin,
      visibility: params.visibility,
    });
  }

  joinCustomRoom(roomCode: string, password?: string): void {
    this.send({ type: 'custom_room_join', roomCode, password: password || undefined });
  }

  leaveCustomRoom(): void {
    this.send({ type: 'custom_room_leave' });
  }

  switchCustomRoomTeam(team: TeamId): void {
    this.send({ type: 'custom_room_switch_team', team });
  }

  setCustomRoomReady(ready: boolean): void {
    this.send({ type: 'custom_room_set_ready', ready });
  }

  kickCustomRoomMember(targetAccountId: string): void {
    this.send({ type: 'custom_room_kick', targetAccountId });
  }

  startCustomRoom(): void {
    this.send({ type: 'custom_room_start' });
  }

  joinMatchmaking(mode: OnlineLobbyMode, region: OnlineRegion = 'ANY'): void {
    this.send({ type: 'matchmaking_join', mode, region });
  }

  cancelMatchmaking(): void {
    this.send({ type: 'matchmaking_cancel' });
  }

  // ---------- Stage 7 live combat senders ----------

  sendInputState(
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    crouching: boolean,
    force = false,
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.playerId) return;
    const now = performance.now();
    if (!force && now - this.lastStateSentMs < ONLINE_CLIENT_STATE_INTERVAL_MS) return;
    const rx = Math.round(x * 100) / 100;
    const ry = Math.round(y * 100) / 100;
    const rz = Math.round(z * 100) / 100;
    const ryaw = Math.round(yaw * 1000) / 1000;
    const rpitch = Math.round(pitch * 1000) / 1000;
    const sig = `${rx},${ry},${rz},${ryaw},${rpitch},${crouching ? 1 : 0}`;
    if (!force && sig === this.lastSentSig && now - this.lastStateSentMs < 500) return;
    this.lastSentSig = sig;
    this.lastStateSentMs = now;
    this.send({ type: 'input_state', seq: this.moveSeq++, x: rx, y: ry, z: rz, yaw: ryaw, pitch: rpitch, crouching });
  }

  sendFire(shotId: number, dirX: number, dirY: number, dirZ: number): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.playerId) return;
    this.send({ type: 'fire', shotId, dirX, dirY, dirZ });
  }

  sendReload(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.playerId) return;
    this.send({ type: 'reload' });
  }

  sendSwitchWeapon(weaponId: WeaponId): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.playerId) return;
    this.send({ type: 'switch_weapon', weaponId });
  }

  leaveMatchOnly(): void {
    this.send({ type: 'leave' });
    this.playerId = null;
    this.matchId = null;
    this.roomId = '';
    this.sessionToken = null;
  }

  private send(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch {
      // Handled by socket close/error listeners
    }
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearConnectTimer();
    this.clearPingTimer();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  disconnect(sendLeave = true): void {
    this.intentionalDisconnect = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      if (sendLeave && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'leave' }));
        } catch {
          // Ignore close errors
        }
      }
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
    }
    this.playerId = null;
    this.matchId = null;
    this.sessionToken = null;
    if (sendLeave) {
      this.accountId = null;
      this.resumeToken = null;
      this.lastRttMs = null;
      this.events.onRttUpdate?.(null);
      this.setState('idle');
    }
  }
}
