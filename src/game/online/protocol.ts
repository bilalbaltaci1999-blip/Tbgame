import { HitZone, RoundPhase, RoundWinner, TeamId, WeaponId } from '../types';

export const PROTOCOL_VERSION = 2;
export const ONLINE_TICK_RATE_HZ = 20;
export const ONLINE_SNAPSHOT_INTERVAL_MS = 50; // 20 Hz
export const ONLINE_CLIENT_STATE_INTERVAL_MS = 50; // 20 Hz max client state send
export const ONLINE_PING_INTERVAL_MS = 2500;
export const ONLINE_SLOW_RTT_MS = 220;
export const ONLINE_MAX_MSG_BYTES = 4096;
export const ONLINE_MAX_TEAM_SIZE = 5;
export const ONLINE_MAX_PLAYERS_PER_ROOM = 10;
export const ONLINE_RECONNECT_GRACE_MS = 20_000;
export const ONLINE_INVITE_EXPIRY_MS = 60_000;
export const ONLINE_ROUNDS_TO_WIN = 5;

export type ConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'joining'
  | 'slow'
  | 'disconnected'
  | 'reconnecting'
  | 'unavailable'
  | 'expired';

export const CONNECTION_STATUS_LABELS: Record<ConnectionState, string> = {
  idle: 'Bağlı değil',
  connecting: 'Sunucuya bağlanılıyor',
  connected: 'Bağlantı başarılı',
  joining: 'Maça katılınıyor',
  slow: 'Bağlantı yavaş',
  disconnected: 'Bağlantı kesildi',
  reconnecting: 'Sunucuya yeniden bağlanılıyor',
  unavailable: 'Maç sunucusu kullanılamıyor',
  expired: 'Oturum sona erdi',
};

export type OnlineLobbyMode = 'duel1v1' | 'skirmish2v2' | 'tactical5v5';
export type OnlineRegion = 'TR-LOCAL' | 'EU' | 'ANY';
export type OnlineMapId = 'kiyi_deposu';
export type PresenceStatus =
  | 'offline'
  | 'online'
  | 'in_party'
  | 'in_room'
  | 'matchmaking'
  | 'in_match';

export type RoomVisibility = 'public' | 'private';

export interface OnlineModeRule {
  id: OnlineLobbyMode;
  label: string;
  shortLabel: string;
  teamSize: number;
  requiredPlayers: number;
  defaultRoundsToWin: number;
  ranked: boolean; // Reserved for future ranked matchmaking — always false in Stage 8
}

export const ONLINE_MODE_RULES: Record<OnlineLobbyMode, OnlineModeRule> = {
  duel1v1: {
    id: 'duel1v1',
    label: '1v1 Düello',
    shortLabel: '1v1',
    teamSize: 1,
    requiredPlayers: 2,
    defaultRoundsToWin: 5,
    ranked: false,
  },
  skirmish2v2: {
    id: 'skirmish2v2',
    label: '2v2 Çatışma',
    shortLabel: '2v2',
    teamSize: 2,
    requiredPlayers: 4,
    defaultRoundsToWin: 5,
    ranked: false,
  },
  tactical5v5: {
    id: 'tactical5v5',
    label: '5v5 Taktiksel',
    shortLabel: '5v5',
    teamSize: 5,
    requiredPlayers: 10,
    defaultRoundsToWin: 5,
    ranked: false,
  },
};

export const ONLINE_MODE_ORDER: OnlineLobbyMode[] = ['duel1v1', 'skirmish2v2', 'tactical5v5'];

export const ONLINE_REGION_LABELS: Record<OnlineRegion, string> = {
  ANY: 'Otomatik',
  'TR-LOCAL': 'Türkiye / Yerel',
  EU: 'Avrupa',
};

export const PRESENCE_LABELS: Record<PresenceStatus, string> = {
  offline: 'Çevrim dışı',
  online: 'Çevrim içi',
  in_party: 'Takımda',
  in_room: 'Özel odada',
  matchmaking: 'Maç arıyor',
  in_match: 'Maçta',
};

export const ONLINE_MAP_BOUNDS = {
  minX: -31.5,
  maxX: 31.5,
  minZ: -27.5,
  maxZ: 27.5,
  minY: -0.2,
  maxY: 6.5,
};

export const ONLINE_SPAWN_POINTS: Record<
  TeamId,
  Array<{ x: number; y: number; z: number; yaw: number }>
> = {
  gunes: [
    { x: 0, y: 0, z: 24.2, yaw: 0 },
    { x: -4.8, y: 0, z: 24.2, yaw: 0 },
    { x: 4.8, y: 0, z: 24.2, yaw: 0 },
    { x: -9.6, y: 0, z: 23.6, yaw: -0.1 },
    { x: 9.6, y: 0, z: 23.6, yaw: 0.1 },
  ],
  ay: [
    { x: 0, y: 0, z: -24.2, yaw: Math.PI },
    { x: -4.8, y: 0, z: -24.2, yaw: Math.PI },
    { x: 4.8, y: 0, z: -24.2, yaw: Math.PI },
    { x: -9.6, y: 0, z: -23.6, yaw: Math.PI + 0.1 },
    { x: 9.6, y: 0, z: -23.6, yaw: Math.PI - 0.1 },
  ],
};

// ---------- Stage 8 Social / Party / Room / Matchmaking Models ----------

export interface PublicPlayerProfile {
  accountId: string;
  name: string;
  level: number;
  xp: number;
  xpToNext: number;
  status: PresenceStatus;
  kills: number;
  deaths: number;
  matchesPlayed: number;
  wins: number;
  isFriend?: boolean;
  isBlocked?: boolean;
  pendingOutgoing?: boolean;
  pendingIncoming?: boolean;
}

export interface FriendEntry {
  accountId: string;
  name: string;
  level: number;
  status: PresenceStatus;
}

export interface FriendRequestEntry {
  requestId: string;
  fromId: string;
  fromName: string;
  fromLevel: number;
  toId: string;
  toName: string;
  createdAtMs: number;
}

export interface BlockedEntry {
  accountId: string;
  name: string;
}

export interface SocialStateSnapshot {
  self: PublicPlayerProfile;
  friends: FriendEntry[];
  incomingRequests: FriendRequestEntry[];
  outgoingRequests: FriendRequestEntry[];
  blocked: BlockedEntry[];
}

export interface PartyMemberState {
  accountId: string;
  name: string;
  level: number;
  ready: boolean;
  connected: boolean;
  isLeader: boolean;
}

export interface PartyInviteEntry {
  inviteId: string;
  partyId: string;
  fromId: string;
  fromName: string;
  mode: OnlineLobbyMode;
  expiresAtMs: number;
}

export interface PartyState {
  partyId: string;
  leaderId: string;
  mode: OnlineLobbyMode;
  maxMembers: number;
  members: PartyMemberState[];
  outgoingInvites: Array<{ inviteId: string; toId: string; toName: string; expiresAtMs: number }>;
}

export interface CustomRoomSettings {
  roomName: string;
  hasPassword: boolean;
  mode: OnlineLobbyMode;
  mapId: OnlineMapId;
  teamSize: number;
  roundsToWin: number;
  visibility: RoomVisibility;
}

export interface CustomRoomMember {
  accountId: string;
  name: string;
  level: number;
  team: TeamId;
  ready: boolean;
  connected: boolean;
  isLeader: boolean;
}

export interface CustomRoomSummary {
  roomCode: string;
  roomName: string;
  mode: OnlineLobbyMode;
  mapId: OnlineMapId;
  teamSize: number;
  roundsToWin: number;
  hasPassword: boolean;
  playerCount: number;
  maxPlayers: number;
  status: 'lobby' | 'in_match';
}

export interface CustomRoomState extends CustomRoomSettings {
  roomCode: string;
  leaderId: string;
  status: 'lobby' | 'in_match';
  members: CustomRoomMember[];
}

export interface MatchmakingState {
  active: boolean;
  mode: OnlineLobbyMode;
  region: OnlineRegion;
  queueSize: number;
  requiredPlayers: number;
  waitSec: number;
  statusText: string;
  partyId: string | null;
}

// ---------- Stage 7 In-Match Player & Snapshot Models ----------

export interface OnlinePlayerState {
  id: string;
  name: string;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  hasHelmet: boolean;
  alive: boolean;
  weaponId: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
  reloading: boolean;
  kills: number;
  deaths: number;
  score: number;
  headshots: number;
  damageDealt: number;
  connected: boolean;
}

export interface OnlineRoomSnapshot {
  roomId: string;
  matchId: string;
  roundPhase: RoundPhase;
  roundNumber: number;
  roundTimerSec: number;
  maxRoundsToWin: number;
  scores: Record<TeamId, number>;
  winnerTeam: RoundWinner | null;
  lastRoundReason: string;
  players: OnlinePlayerState[];
  serverTimeMs: number;
}

// ---------- Client -> Server Messages ----------

export type ClientMessage =
  | { type: 'hello'; protocolVersion: number }
  | {
      type: 'auth_profile';
      playerName: string;
      resumeToken?: string;
    }
  | { type: 'profile_get'; accountId: string }
  | { type: 'search_players'; query: string }
  | { type: 'friend_request_send'; targetAccountId: string }
  | { type: 'friend_request_respond'; requestId: string; accept: boolean }
  | { type: 'friend_remove'; targetAccountId: string }
  | { type: 'player_block'; targetAccountId: string }
  | { type: 'player_unblock'; targetAccountId: string }
  | { type: 'party_create'; mode?: OnlineLobbyMode }
  | { type: 'party_invite_send'; targetAccountId: string }
  | { type: 'party_invite_respond'; inviteId: string; accept: boolean }
  | { type: 'party_invite_cancel'; inviteId: string }
  | { type: 'party_leave' }
  | { type: 'party_kick'; targetAccountId: string }
  | { type: 'party_transfer_leader'; targetAccountId: string }
  | { type: 'party_set_ready'; ready: boolean }
  | { type: 'party_set_mode'; mode: OnlineLobbyMode }
  | { type: 'room_list_request' }
  | {
      type: 'custom_room_create';
      roomName: string;
      password?: string;
      mode: OnlineLobbyMode;
      mapId?: OnlineMapId;
      teamSize: number;
      roundsToWin: number;
      visibility: RoomVisibility;
    }
  | { type: 'custom_room_join'; roomCode: string; password?: string }
  | { type: 'custom_room_leave' }
  | { type: 'custom_room_switch_team'; team: TeamId }
  | { type: 'custom_room_set_ready'; ready: boolean }
  | { type: 'custom_room_kick'; targetAccountId: string }
  | {
      type: 'custom_room_update_settings';
      roomName?: string;
      password?: string;
      mode?: OnlineLobbyMode;
      teamSize?: number;
      roundsToWin?: number;
      visibility?: RoomVisibility;
    }
  | { type: 'custom_room_start' }
  | { type: 'matchmaking_join'; mode: OnlineLobbyMode; region?: OnlineRegion }
  | { type: 'matchmaking_cancel' }
  // Stage 7 direct room + live combat messages
  | {
      type: 'join_room';
      roomId: string;
      playerName: string;
      team?: TeamId;
      reconnectToken?: string;
    }
  | {
      type: 'input_state';
      seq: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      crouching: boolean;
    }
  | {
      type: 'fire';
      shotId: number;
      dirX: number;
      dirY: number;
      dirZ: number;
    }
  | { type: 'reload' }
  | { type: 'switch_weapon'; weaponId: WeaponId }
  | { type: 'leave' }
  | { type: 'ping'; clientTimeMs: number };

// ---------- Server -> Client Messages ----------

export type ServerMessage =
  | {
      type: 'welcome';
      protocolVersion: number;
      serverTimeMs: number;
      tickRateHz: number;
      reconnectGraceMs: number;
    }
  | {
      type: 'auth_ok';
      accountId: string;
      resumeToken: string;
      profile: PublicPlayerProfile;
      resumed: boolean;
    }
  | { type: 'social_state'; social: SocialStateSnapshot }
  | { type: 'search_results'; query: string; results: PublicPlayerProfile[] }
  | { type: 'profile_data'; profile: PublicPlayerProfile }
  | { type: 'party_state'; party: PartyState | null; pendingInvites: PartyInviteEntry[] }
  | { type: 'party_invite_received'; invite: PartyInviteEntry }
  | { type: 'room_list'; rooms: CustomRoomSummary[] }
  | { type: 'custom_room_state'; room: CustomRoomState | null }
  | { type: 'matchmaking_state'; matchmaking: MatchmakingState }
  | {
      type: 'match_found';
      roomId: string;
      matchId: string;
      mode: OnlineLobbyMode;
      source: 'matchmaking' | 'custom_room';
    }
  | { type: 'lobby_notice'; kind: 'info' | 'success' | 'error'; message: string }
  // Stage 7 live combat messages
  | {
      type: 'room_joined';
      playerId: string;
      sessionToken: string;
      roomId: string;
      matchId: string;
      reconnected: boolean;
      snapshot: OnlineRoomSnapshot;
    }
  | {
      type: 'state_snapshot';
      snapshot: OnlineRoomSnapshot;
    }
  | {
      type: 'state_correction';
      x: number;
      y: number;
      z: number;
      reason: string;
    }
  | {
      type: 'fire_event';
      shotId: number;
      shooterId: string;
      shooterName: string;
      shooterTeam: TeamId;
      weaponId: WeaponId;
      fromX: number;
      fromY: number;
      fromZ: number;
      toX: number;
      toY: number;
      toZ: number;
      hitTargetId?: string;
      hitZone?: HitZone;
      damageApplied?: number;
      killed?: boolean;
      magAmmo: number;
    }
  | {
      type: 'reload_event';
      playerId: string;
      weaponId: WeaponId;
      started: boolean;
      magAmmo: number;
      reserveAmmo: number;
      durationSec?: number;
    }
  | {
      type: 'switch_event';
      playerId: string;
      weaponId: WeaponId;
      magAmmo: number;
      reserveAmmo: number;
    }
  | {
      type: 'damage_event';
      shotId: number;
      attackerId: string;
      attackerName: string;
      attackerTeam: TeamId;
      targetId: string;
      targetName: string;
      targetTeam: TeamId;
      weaponId: WeaponId;
      weaponName: string;
      damageApplied: number;
      hitZone: HitZone;
      killed: boolean;
    }
  | {
      type: 'player_left';
      playerId: string;
      playerName: string;
      permanent: boolean;
    }
  | {
      type: 'round_event';
      phase: RoundPhase;
      roundNumber: number;
      scores: Record<TeamId, number>;
      winnerTeam: RoundWinner | null;
      reason: string;
    }
  | {
      type: 'pong';
      clientTimeMs: number;
      serverTimeMs: number;
    }
  | {
      type: 'error';
      code:
        | 'bad_message'
        | 'payload_too_large'
        | 'rate_limited'
        | 'protocol_mismatch'
        | 'unauthorized'
        | 'forbidden'
        | 'not_found'
        | 'wrong_password'
        | 'room_full'
        | 'party_full'
        | 'duplicate'
        | 'blocked'
        | 'not_in_room'
        | 'session_expired'
        | 'action_rejected'
        | 'server_busy';
      message: string;
    };

// ---------- Shared Validation & Sanitization ----------

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isTeamId(v: unknown): v is TeamId {
  return v === 'gunes' || v === 'ay';
}

export function isWeaponId(v: unknown): v is WeaponId {
  return v === 'mpt76k' || v === 'k9';
}

export function isLobbyMode(v: unknown): v is OnlineLobbyMode {
  return v === 'duel1v1' || v === 'skirmish2v2' || v === 'tactical5v5';
}

export function isRegion(v: unknown): v is OnlineRegion {
  return v === 'TR-LOCAL' || v === 'EU' || v === 'ANY';
}

export function isVisibility(v: unknown): v is RoomVisibility {
  return v === 'public' || v === 'private';
}

export function sanitizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleaned.length < 2 || cleaned.length > 24) return null;
  return cleaned;
}

export function sanitizeRoomName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[<>{}[\]`\\]/g, '').replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 28) return null;
  return cleaned;
}

export function sanitizePlayerName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[<>{}[\]`\\]/g, '').replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 18) return null;
  return cleaned;
}

export function sanitizeAccountId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  if (!/^TB-[A-Z0-9]{4,10}$/.test(cleaned)) return null;
  return cleaned;
}

export function sanitizePassword(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > 32) return trimmed.slice(0, 32);
  return trimmed;
}

export function isValidWebSocketUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'ws:' || u.protocol === 'wss:';
  } catch {
    return false;
  }
}

export function parseClientMessage(raw: string): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > ONLINE_MAX_MSG_BYTES) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const type = obj.type;

  switch (type) {
    case 'hello':
      if (!isFiniteNumber(obj.protocolVersion)) return null;
      return { type: 'hello', protocolVersion: obj.protocolVersion };

    case 'auth_profile': {
      const playerName = sanitizePlayerName(obj.playerName);
      if (!playerName) return null;
      const resumeToken =
        typeof obj.resumeToken === 'string' && /^[a-f0-9]{16,64}$/i.test(obj.resumeToken)
          ? obj.resumeToken
          : undefined;
      return { type: 'auth_profile', playerName, resumeToken };
    }

    case 'profile_get': {
      const accountId = sanitizeAccountId(obj.accountId);
      if (!accountId) return null;
      return { type: 'profile_get', accountId };
    }

    case 'search_players': {
      if (typeof obj.query !== 'string') return null;
      const q = obj.query.trim().slice(0, 24);
      if (q.length < 2) return null;
      return { type: 'search_players', query: q };
    }

    case 'friend_request_send':
    case 'friend_remove':
    case 'player_block':
    case 'player_unblock':
    case 'party_invite_send':
    case 'party_kick':
    case 'party_transfer_leader':
    case 'custom_room_kick': {
      const targetAccountId = sanitizeAccountId(obj.targetAccountId);
      if (!targetAccountId) return null;
      return { type, targetAccountId };
    }

    case 'friend_request_respond': {
      if (typeof obj.requestId !== 'string' || obj.requestId.length < 4 || obj.requestId.length > 40) return null;
      if (typeof obj.accept !== 'boolean') return null;
      return { type: 'friend_request_respond', requestId: obj.requestId, accept: obj.accept };
    }

    case 'party_create': {
      const mode = obj.mode === undefined ? undefined : isLobbyMode(obj.mode) ? obj.mode : null;
      if (mode === null) return null;
      return { type: 'party_create', mode };
    }

    case 'party_invite_respond': {
      if (typeof obj.inviteId !== 'string' || obj.inviteId.length < 4 || obj.inviteId.length > 40) return null;
      if (typeof obj.accept !== 'boolean') return null;
      return { type: 'party_invite_respond', inviteId: obj.inviteId, accept: obj.accept };
    }

    case 'party_invite_cancel': {
      if (typeof obj.inviteId !== 'string' || obj.inviteId.length < 4 || obj.inviteId.length > 40) return null;
      return { type: 'party_invite_cancel', inviteId: obj.inviteId };
    }

    case 'party_leave':
    case 'room_list_request':
    case 'custom_room_leave':
    case 'custom_room_start':
    case 'matchmaking_cancel':
    case 'reload':
    case 'leave':
      return { type };

    case 'party_set_ready':
    case 'custom_room_set_ready':
      if (typeof obj.ready !== 'boolean') return null;
      return { type, ready: obj.ready };

    case 'party_set_mode':
      if (!isLobbyMode(obj.mode)) return null;
      return { type: 'party_set_mode', mode: obj.mode };

    case 'custom_room_create': {
      const roomName = sanitizeRoomName(obj.roomName);
      if (!roomName || !isLobbyMode(obj.mode) || !isVisibility(obj.visibility)) return null;
      if (!isFiniteNumber(obj.teamSize) || !isFiniteNumber(obj.roundsToWin)) return null;
      const teamSize = Math.max(1, Math.min(5, Math.floor(obj.teamSize)));
      const roundsToWin = Math.max(1, Math.min(13, Math.floor(obj.roundsToWin)));
      return {
        type: 'custom_room_create',
        roomName,
        password: sanitizePassword(obj.password),
        mode: obj.mode,
        mapId: 'kiyi_deposu',
        teamSize,
        roundsToWin,
        visibility: obj.visibility,
      };
    }

    case 'custom_room_join': {
      const roomCode = sanitizeRoomId(obj.roomCode);
      if (!roomCode) return null;
      return { type: 'custom_room_join', roomCode, password: sanitizePassword(obj.password) };
    }

    case 'custom_room_switch_team':
      if (!isTeamId(obj.team)) return null;
      return { type: 'custom_room_switch_team', team: obj.team };

    case 'custom_room_update_settings': {
      const mode = obj.mode === undefined ? undefined : isLobbyMode(obj.mode) ? obj.mode : null;
      const visibility = obj.visibility === undefined ? undefined : isVisibility(obj.visibility) ? obj.visibility : null;
      if (mode === null || visibility === null) return null;
      const roomName = obj.roomName === undefined ? undefined : sanitizeRoomName(obj.roomName) ?? undefined;
      const teamSize = isFiniteNumber(obj.teamSize) ? Math.max(1, Math.min(5, Math.floor(obj.teamSize))) : undefined;
      const roundsToWin = isFiniteNumber(obj.roundsToWin) ? Math.max(1, Math.min(13, Math.floor(obj.roundsToWin))) : undefined;
      return {
        type: 'custom_room_update_settings',
        roomName,
        password: obj.password === '' ? '' : sanitizePassword(obj.password),
        mode,
        teamSize,
        roundsToWin,
        visibility,
      };
    }

    case 'matchmaking_join': {
      if (!isLobbyMode(obj.mode)) return null;
      const region = obj.region === undefined ? 'ANY' : isRegion(obj.region) ? obj.region : null;
      if (region === null) return null;
      return { type: 'matchmaking_join', mode: obj.mode, region };
    }

    case 'join_room': {
      const roomId = sanitizeRoomId(obj.roomId);
      const playerName = sanitizePlayerName(obj.playerName);
      if (!roomId || !playerName) return null;
      const team = obj.team === undefined ? undefined : isTeamId(obj.team) ? obj.team : null;
      if (team === null) return null;
      const reconnectToken =
        typeof obj.reconnectToken === 'string' && /^[a-f0-9]{16,64}$/i.test(obj.reconnectToken)
          ? obj.reconnectToken
          : undefined;
      return { type: 'join_room', roomId, playerName, team, reconnectToken };
    }

    case 'input_state': {
      if (
        !isFiniteNumber(obj.seq) ||
        !isFiniteNumber(obj.x) ||
        !isFiniteNumber(obj.y) ||
        !isFiniteNumber(obj.z) ||
        !isFiniteNumber(obj.yaw) ||
        !isFiniteNumber(obj.pitch) ||
        typeof obj.crouching !== 'boolean'
      ) {
        return null;
      }
      return {
        type: 'input_state',
        seq: Math.floor(obj.seq),
        x: obj.x,
        y: obj.y,
        z: obj.z,
        yaw: obj.yaw,
        pitch: obj.pitch,
        crouching: obj.crouching,
      };
    }

    case 'fire': {
      if (
        !isFiniteNumber(obj.shotId) ||
        !isFiniteNumber(obj.dirX) ||
        !isFiniteNumber(obj.dirY) ||
        !isFiniteNumber(obj.dirZ)
      ) {
        return null;
      }
      const len = Math.hypot(obj.dirX, obj.dirY, obj.dirZ);
      if (!Number.isFinite(len) || len < 0.01) return null;
      return {
        type: 'fire',
        shotId: Math.floor(obj.shotId),
        dirX: obj.dirX / len,
        dirY: obj.dirY / len,
        dirZ: obj.dirZ / len,
      };
    }

    case 'switch_weapon':
      if (!isWeaponId(obj.weaponId)) return null;
      return { type: 'switch_weapon', weaponId: obj.weaponId };

    case 'ping':
      if (!isFiniteNumber(obj.clientTimeMs)) return null;
      return { type: 'ping', clientTimeMs: obj.clientTimeMs };

    default:
      return null;
  }
}

export function normalizeAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}
