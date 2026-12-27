import crypto from 'crypto';
import { DamageSystem } from '../src/game/DamageSystem';
import {
  ClientMessage,
  CustomRoomState,
  CustomRoomSummary,
  MatchmakingState,
  ONLINE_INVITE_EXPIRY_MS,
  ONLINE_MAP_BOUNDS,
  ONLINE_MAX_PLAYERS_PER_ROOM,
  ONLINE_MAX_TEAM_SIZE,
  ONLINE_MODE_RULES,
  ONLINE_RECONNECT_GRACE_MS,
  ONLINE_ROUNDS_TO_WIN,
  ONLINE_SPAWN_POINTS,
  OnlineLobbyMode,
  OnlineMapId,
  OnlinePlayerState,
  OnlineRegion,
  OnlineRoomSnapshot,
  PartyInviteEntry,
  PartyState,
  PresenceStatus,
  PROTOCOL_VERSION,
  RoomVisibility,
  ServerMessage,
} from '../src/game/online/protocol';
import { HitZone, RoundPhase, RoundWinner, TeamId, WeaponId } from '../src/game/types';
import { getWeaponDefinition, WEAPON_DEFINITIONS } from '../src/game/WeaponDefinition';
import {
  generateShortCode,
  hashRoomPassword,
  SocialStore,
  verifyRoomPassword,
} from './socialStore';

export interface ServerWeaponSlot {
  id: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
}

interface ServerPlayer {
  id: string;
  accountId?: string;
  sessionToken: string;
  name: string;
  team: TeamId;
  socketId: string | null;
  connected: boolean;
  disconnectedAtMs: number | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  lastMoveSeq: number;
  lastMoveAtMs: number;
  weapons: Record<WeaponId, ServerWeaponSlot>;
  activeWeapon: WeaponId;
  lastFireAtMs: number;
  reloadEndsAtMs: number | null;
  switchEndsAtMs: number | null;
  kills: number;
  deaths: number;
  score: number;
  headshots: number;
  damageDealt: number;
  slotIndex: number;
}

interface ServerRoom {
  roomId: string;
  matchId: string;
  players: Map<string, ServerPlayer>;
  damageSystem: DamageSystem;
  roundPhase: RoundPhase;
  roundNumber: number;
  roundTimerSec: number;
  roundsToWin: number;
  scores: Record<TeamId, number>;
  winnerTeam: RoundWinner | null;
  lastRoundReason: string;
  phaseEndsAtMs: number | null;
  shotCounter: number;
  createdAtMs: number;
  matchStatsRecorded: boolean;
  sourceCustomRoomCode?: string;
}

interface ServerPartyMember {
  accountId: string;
  ready: boolean;
}

interface ServerParty {
  partyId: string;
  leaderId: string;
  mode: OnlineLobbyMode;
  members: ServerPartyMember[];
}

interface ServerPartyInvite {
  inviteId: string;
  partyId: string;
  fromId: string;
  toId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

interface ServerCustomRoomMember {
  accountId: string;
  team: TeamId;
  ready: boolean;
}

interface ServerCustomRoom {
  roomCode: string;
  roomName: string;
  passwordHash: string | null; // scrypt salted hash — NEVER broadcast!
  mode: OnlineLobbyMode;
  mapId: OnlineMapId;
  teamSize: number;
  roundsToWin: number;
  visibility: RoomVisibility;
  leaderId: string;
  status: 'lobby' | 'in_match';
  activeMatchRoomId: string | null;
  members: ServerCustomRoomMember[];
}

interface QueueTicket {
  ticketId: string;
  mode: OnlineLobbyMode;
  region: OnlineRegion;
  partyId: string | null;
  memberAccountIds: string[];
  joinedAtMs: number;
}

interface SocketRateState {
  windowStartMs: number;
  messageCount: number;
}

export interface OnlineCoreConfig {
  maxRooms?: number;
  maxPlayersPerRoom?: number;
  reconnectGraceMs?: number;
  roundsToWin?: number;
  maxMessagesPerSecond?: number;
  roundDurationSec?: number;
  roundEndDelaySec?: number;
  dataFilePath?: string | null;
  now?: () => number;
}

interface ServerBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

const SERVER_WORLD_BLOCKERS: ServerBox[] = [
  { minX: -5.3, maxX: 5.3, minY: 0, maxY: 3.6, minZ: 21.3, maxZ: 22.1 },
  { minX: -5.3, maxX: 5.3, minY: 0, maxY: 3.6, minZ: -22.1, maxZ: -21.3 },
  { minX: -1.8, maxX: 1.8, minY: 0, maxY: 4.0, minZ: -1.8, maxZ: 1.8 },
  { minX: 14.0, maxX: 14.8, minY: 0, maxY: 5.6, minZ: -8.6, maxZ: -2.4 },
  { minX: 14.0, maxX: 14.8, minY: 0, maxY: 5.6, minZ: 2.4, maxZ: 8.6 },
  { minX: 26.2, maxX: 27.0, minY: 0, maxY: 5.6, minZ: -8.6, maxZ: 8.6 },
  { minX: -12.8, maxX: -10.2, minY: 0, maxY: 2.6, minZ: 6.2, maxZ: 12.2 },
  { minX: -12.8, maxX: -10.2, minY: 0, maxY: 2.6, minZ: -12.2, maxZ: -6.2 },
];

const MAX_MOVE_SPEED_MPS = 7.4;
const MOVE_SPEED_TOLERANCE = 1.65;
const MAX_BURST_DISTANCE_M = 3.2;
const ROUND_DURATION_SEC = 120;
const ROUND_END_DELAY_SEC = 3.5;

function rayIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: ServerBox,
  maxDist: number,
): number | null {
  let tmin = 0;
  let tmax = maxDist;
  const checkAxis = (o: number, d: number, min: number, max: number): boolean => {
    if (Math.abs(d) < 1e-8) return o >= min && o <= max;
    let t1 = (min - o) / d;
    let t2 = (max - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };
  if (!checkAxis(ox, dx, box.minX, box.maxX)) return null;
  if (!checkAxis(oy, dy, box.minY, box.maxY)) return null;
  if (!checkAxis(oz, dz, box.minZ, box.maxZ)) return null;
  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

function raySphereDistance(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number,
): number | null {
  const vx = cx - ox;
  const vy = cy - oy;
  const vz = cz - oz;
  const proj = vx * dx + vy * dy + vz * dz;
  if (proj < 0 || proj > maxDist + radius) return null;
  const perpSq = vx * vx + vy * vy + vz * vz - proj * proj;
  if (perpSq > radius * radius) return null;
  const thc = Math.sqrt(Math.max(0, radius * radius - perpSq));
  const hitDist = proj - thc;
  if (hitDist < 0 || hitDist > maxDist) return null;
  return hitDist;
}

function createInitialWeapons(): Record<WeaponId, ServerWeaponSlot> {
  const mpt = WEAPON_DEFINITIONS.mpt76k;
  const k9 = WEAPON_DEFINITIONS.k9;
  return {
    mpt76k: { id: 'mpt76k', magAmmo: mpt.magazineSize, reserveAmmo: mpt.startingReserveAmmo },
    k9: { id: 'k9', magAmmo: k9.magazineSize, reserveAmmo: k9.startingReserveAmmo },
  };
}

/**
 * Unified server-authoritative core for:
 * - Stage 7 live combat rooms (speed, ammo, fire-rate, hit, round, reconnect validation)
 * - Stage 8 identity, friends, blocks, parties, password-protected custom rooms & matchmaking
 */
export class OnlineGameCore {
  private readonly rooms = new Map<string, ServerRoom>();
  private readonly socketToPlayer = new Map<string, { roomId: string; playerId: string }>();
  private readonly socketRates = new Map<string, SocketRateState>();

  // Stage 8 social / party / custom room / matchmaking state
  private readonly social: SocialStore;
  private readonly socketToAccount = new Map<string, string>();
  private readonly accountToSocket = new Map<string, string>();
  private readonly parties = new Map<string, ServerParty>();
  private readonly accountToParty = new Map<string, string>();
  private readonly partyInvites = new Map<string, ServerPartyInvite>();
  private readonly customRooms = new Map<string, ServerCustomRoom>();
  private readonly accountToCustomRoom = new Map<string, string>();
  private readonly queueTickets: QueueTicket[] = [];

  private readonly maxRooms: number;
  private readonly maxPlayersPerRoom: number;
  private readonly reconnectGraceMs: number;
  private readonly roundsToWin: number;
  private readonly maxMessagesPerSecond: number;
  private readonly roundDurationSec: number;
  private readonly roundEndDelaySec: number;
  private readonly nowFn: () => number;
  private readonly emitToSocket: (socketId: string, msg: ServerMessage) => void;
  private queueBroadcastAccum = 0;

  constructor(
    emitToSocket: (socketId: string, msg: ServerMessage) => void,
    config: OnlineCoreConfig = {},
  ) {
    this.emitToSocket = emitToSocket;
    this.social = new SocialStore(config.dataFilePath);
    this.maxRooms = config.maxRooms ?? 24;
    this.maxPlayersPerRoom = Math.min(ONLINE_MAX_PLAYERS_PER_ROOM, config.maxPlayersPerRoom ?? 10);
    this.reconnectGraceMs = config.reconnectGraceMs ?? ONLINE_RECONNECT_GRACE_MS;
    this.roundsToWin = config.roundsToWin ?? ONLINE_ROUNDS_TO_WIN;
    this.maxMessagesPerSecond = config.maxMessagesPerSecond ?? 90;
    this.roundDurationSec = config.roundDurationSec ?? ROUND_DURATION_SEC;
    this.roundEndDelaySec = config.roundEndDelaySec ?? ROUND_END_DELAY_SEC;
    this.nowFn = config.now ?? (() => Date.now());
  }

  private now(): number {
    return this.nowFn();
  }

  getStats(): {
    activeRooms: number;
    activePlayers: number;
    connectedSockets: number;
    onlineAccounts: number;
    customRooms: number;
    queuedPlayers: number;
  } {
    let activePlayers = 0;
    for (const room of this.rooms.values()) activePlayers += room.players.size;
    let queuedPlayers = 0;
    for (const q of this.queueTickets) queuedPlayers += q.memberAccountIds.length;
    return {
      activeRooms: this.rooms.size,
      activePlayers,
      connectedSockets: this.socketToPlayer.size,
      onlineAccounts: this.accountToSocket.size,
      customRooms: this.customRooms.size,
      queuedPlayers,
    };
  }

  private emitToAccount(accountId: string, msg: ServerMessage): void {
    const sid = this.accountToSocket.get(accountId);
    if (sid) this.emitToSocket(sid, msg);
  }

  private requireAuth(socketId: string): string | null {
    const accountId = this.socketToAccount.get(socketId);
    if (!accountId) {
      this.emitToSocket(socketId, {
        type: 'error',
        code: 'unauthorized',
        message: 'Önce oyuncu profili ile oturum açmalısınız.',
      });
      return null;
    }
    return accountId;
  }

  private getPresenceStatus(accountId: string): PresenceStatus {
    if (!this.accountToSocket.has(accountId)) return 'offline';
    const sid = this.accountToSocket.get(accountId)!;
    if (this.socketToPlayer.has(sid)) return 'in_match';
    if (this.findQueueTicketByAccount(accountId)) return 'matchmaking';
    if (this.accountToCustomRoom.has(accountId)) return 'in_room';
    if (this.accountToParty.has(accountId)) return 'in_party';
    return 'online';
  }

  private pushSocialState(accountId: string): void {
    const social = this.social.buildSocialSnapshot(accountId, (id) => this.getPresenceStatus(id));
    if (social) this.emitToAccount(accountId, { type: 'social_state', social });
  }

  private notifyFriendsPresence(accountId: string): void {
    for (const fid of this.social.getFriendIds(accountId)) {
      if (this.accountToSocket.has(fid)) {
        this.pushSocialState(fid);
      }
    }
  }

  private pushPartyState(accountId: string): void {
    const partyId = this.accountToParty.get(accountId);
    const party = partyId ? this.buildPartyView(this.parties.get(partyId)!) : null;
    const pendingInvites = this.getPendingInvitesFor(accountId);
    this.emitToAccount(accountId, { type: 'party_state', party, pendingInvites });
  }

  private broadcastParty(party: ServerParty): void {
    for (const m of party.members) {
      this.pushPartyState(m.accountId);
    }
  }

  private buildPartyView(party: ServerParty): PartyState {
    const maxMembers = ONLINE_MODE_RULES[party.mode].teamSize;
    const members = party.members.map((m) => {
      const acc = this.social.getAccount(m.accountId);
      return {
        accountId: m.accountId,
        name: acc?.name ?? m.accountId,
        level: acc?.level ?? 1,
        ready: m.ready,
        connected: this.accountToSocket.has(m.accountId),
        isLeader: party.leaderId === m.accountId,
      };
    });
    const outgoingInvites: PartyState['outgoingInvites'] = [];
    for (const inv of this.partyInvites.values()) {
      if (inv.partyId === party.partyId) {
        outgoingInvites.push({
          inviteId: inv.inviteId,
          toId: inv.toId,
          toName: this.social.getAccount(inv.toId)?.name ?? inv.toId,
          expiresAtMs: inv.expiresAtMs,
        });
      }
    }
    return {
      partyId: party.partyId,
      leaderId: party.leaderId,
      mode: party.mode,
      maxMembers,
      members,
      outgoingInvites,
    };
  }

  private getPendingInvitesFor(accountId: string): PartyInviteEntry[] {
    const out: PartyInviteEntry[] = [];
    for (const inv of this.partyInvites.values()) {
      if (inv.toId !== accountId) continue;
      const party = this.parties.get(inv.partyId);
      if (!party) continue;
      out.push({
        inviteId: inv.inviteId,
        partyId: inv.partyId,
        fromId: inv.fromId,
        fromName: this.social.getAccount(inv.fromId)?.name ?? inv.fromId,
        mode: party.mode,
        expiresAtMs: inv.expiresAtMs,
      });
    }
    return out;
  }

  private buildCustomRoomView(room: ServerCustomRoom): CustomRoomState {
    return {
      roomCode: room.roomCode,
      roomName: room.roomName,
      hasPassword: room.passwordHash !== null,
      mode: room.mode,
      mapId: room.mapId,
      teamSize: room.teamSize,
      roundsToWin: room.roundsToWin,
      visibility: room.visibility,
      leaderId: room.leaderId,
      status: room.status,
      members: room.members.map((m) => {
        const acc = this.social.getAccount(m.accountId);
        return {
          accountId: m.accountId,
          name: acc?.name ?? m.accountId,
          level: acc?.level ?? 1,
          team: m.team,
          ready: m.ready,
          connected: this.accountToSocket.has(m.accountId),
          isLeader: room.leaderId === m.accountId,
        };
      }),
    };
  }

  private broadcastCustomRoom(room: ServerCustomRoom): void {
    const view = this.buildCustomRoomView(room);
    for (const m of room.members) {
      this.emitToAccount(m.accountId, { type: 'custom_room_state', room: view });
    }
  }

  private buildPublicRoomList(): CustomRoomSummary[] {
    const list: CustomRoomSummary[] = [];
    for (const r of this.customRooms.values()) {
      if (r.visibility !== 'public') continue;
      list.push({
        roomCode: r.roomCode,
        roomName: r.roomName,
        mode: r.mode,
        mapId: r.mapId,
        teamSize: r.teamSize,
        roundsToWin: r.roundsToWin,
        hasPassword: r.passwordHash !== null,
        playerCount: r.members.length,
        maxPlayers: r.teamSize * 2,
        status: r.status,
      });
    }
    return list;
  }

  private findQueueTicketByAccount(accountId: string): QueueTicket | undefined {
    return this.queueTickets.find((q) => q.memberAccountIds.includes(accountId));
  }

  private getQueuePlayerCount(mode: OnlineLobbyMode): number {
    let n = 0;
    for (const q of this.queueTickets) {
      if (q.mode === mode) n += q.memberAccountIds.length;
    }
    return n;
  }

  private pushMatchmakingState(accountId: string, modeHint: OnlineLobbyMode = 'duel1v1'): void {
    const ticket = this.findQueueTicketByAccount(accountId);
    if (!ticket) {
      const mm: MatchmakingState = {
        active: false,
        mode: modeHint,
        region: 'ANY',
        queueSize: this.getQueuePlayerCount(modeHint),
        requiredPlayers: ONLINE_MODE_RULES[modeHint].requiredPlayers,
        waitSec: 0,
        statusText: '',
        partyId: null,
      };
      this.emitToAccount(accountId, { type: 'matchmaking_state', matchmaking: mm });
      return;
    }
    const queueSize = this.getQueuePlayerCount(ticket.mode);
    const required = ONLINE_MODE_RULES[ticket.mode].requiredPlayers;
    const waitSec = Math.max(0, Math.floor((this.now() - ticket.joinedAtMs) / 1000));
    const missing = Math.max(0, required - queueSize);
    const statusText =
      missing > 0
        ? `Oyuncu bekleniyor (${queueSize}/${required}) · ${missing} kişi daha gerekli`
        : 'Eşleşme hazırlanıyor...';
    this.emitToAccount(accountId, {
      type: 'matchmaking_state',
      matchmaking: {
        active: true,
        mode: ticket.mode,
        region: ticket.region,
        queueSize,
        requiredPlayers: required,
        waitSec,
        statusText,
        partyId: ticket.partyId,
      },
    });
  }

  private broadcastQueueCounts(): void {
    for (const ticket of this.queueTickets) {
      for (const accId of ticket.memberAccountIds) {
        this.pushMatchmakingState(accId, ticket.mode);
      }
    }
  }

  registerSocket(socketId: string): void {
    this.socketRates.set(socketId, { windowStartMs: this.now(), messageCount: 0 });
    this.emitToSocket(socketId, {
      type: 'welcome',
      protocolVersion: PROTOCOL_VERSION,
      serverTimeMs: this.now(),
      tickRateHz: 20,
      reconnectGraceMs: this.reconnectGraceMs,
    });
  }

  private checkRateLimit(socketId: string): boolean {
    const t = this.now();
    let state = this.socketRates.get(socketId);
    if (!state) {
      state = { windowStartMs: t, messageCount: 0 };
      this.socketRates.set(socketId, state);
    }
    if (t - state.windowStartMs >= 1000) {
      state.windowStartMs = t;
      state.messageCount = 0;
    }
    state.messageCount += 1;
    return state.messageCount <= this.maxMessagesPerSecond;
  }

  handleMessage(socketId: string, msg: ClientMessage): void {
    if (!this.checkRateLimit(socketId)) {
      this.emitToSocket(socketId, {
        type: 'error',
        code: 'rate_limited',
        message: 'Çok sık mesaj gönderildi.',
      });
      return;
    }

    switch (msg.type) {
      case 'hello':
        if (msg.protocolVersion !== PROTOCOL_VERSION) {
          this.emitToSocket(socketId, {
            type: 'error',
            code: 'protocol_mismatch',
            message: `Protokol sürümü uyumsuz. Sunucu sürümü: ${PROTOCOL_VERSION}.`,
          });
          return;
        }
        this.emitToSocket(socketId, {
          type: 'welcome',
          protocolVersion: PROTOCOL_VERSION,
          serverTimeMs: this.now(),
          tickRateHz: 20,
          reconnectGraceMs: this.reconnectGraceMs,
        });
        return;

      case 'ping':
        this.emitToSocket(socketId, {
          type: 'pong',
          clientTimeMs: msg.clientTimeMs,
          serverTimeMs: this.now(),
        });
        return;

      case 'auth_profile':
        this.handleAuthProfile(socketId, msg.playerName, msg.resumeToken);
        return;

      case 'profile_get': {
        const viewer = this.requireAuth(socketId);
        if (!viewer) return;
        const p = this.social.toPublicProfile(msg.accountId, viewer, (id) => this.getPresenceStatus(id));
        if (!p) {
          this.emitToSocket(socketId, { type: 'error', code: 'not_found', message: 'Oyuncu bulunamadı.' });
          return;
        }
        this.emitToSocket(socketId, { type: 'profile_data', profile: p });
        return;
      }

      case 'search_players': {
        const viewer = this.requireAuth(socketId);
        if (!viewer) return;
        const results = this.social.searchPlayers(msg.query, viewer, (id) => this.getPresenceStatus(id));
        this.emitToSocket(socketId, { type: 'search_results', query: msg.query, results });
        return;
      }

      case 'friend_request_send':
        this.handleFriendRequestSend(socketId, msg.targetAccountId);
        return;

      case 'friend_request_respond':
        this.handleFriendRequestRespond(socketId, msg.requestId, msg.accept);
        return;

      case 'friend_remove': {
        const viewer = this.requireAuth(socketId);
        if (!viewer) return;
        if (this.social.removeFriend(viewer, msg.targetAccountId)) {
          this.pushSocialState(viewer);
          this.pushSocialState(msg.targetAccountId);
          this.emitToSocket(socketId, { type: 'lobby_notice', kind: 'info', message: 'Arkadaşlıktan çıkarıldı.' });
        }
        return;
      }

      case 'player_block': {
        const viewer = this.requireAuth(socketId);
        if (!viewer) return;
        const res = this.social.blockPlayer(viewer, msg.targetAccountId);
        if (!res.ok) {
          this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: res.message });
          return;
        }
        // Clean any pending party invites between them
        for (const [id, inv] of Array.from(this.partyInvites.entries())) {
          if (
            (inv.fromId === viewer && inv.toId === msg.targetAccountId) ||
            (inv.fromId === msg.targetAccountId && inv.toId === viewer)
          ) {
            this.partyInvites.delete(id);
          }
        }
        this.pushSocialState(viewer);
        this.pushSocialState(msg.targetAccountId);
        this.pushPartyState(viewer);
        this.pushPartyState(msg.targetAccountId);
        this.emitToSocket(socketId, { type: 'lobby_notice', kind: 'info', message: res.message });
        return;
      }

      case 'player_unblock': {
        const viewer = this.requireAuth(socketId);
        if (!viewer) return;
        if (this.social.unblockPlayer(viewer, msg.targetAccountId)) {
          this.pushSocialState(viewer);
          this.emitToSocket(socketId, { type: 'lobby_notice', kind: 'success', message: 'Engel kaldırıldı.' });
        }
        return;
      }

      case 'party_create':
        this.handlePartyCreate(socketId, msg.mode ?? 'tactical5v5');
        return;
      case 'party_invite_send':
        this.handlePartyInviteSend(socketId, msg.targetAccountId);
        return;
      case 'party_invite_respond':
        this.handlePartyInviteRespond(socketId, msg.inviteId, msg.accept);
        return;
      case 'party_invite_cancel':
        this.handlePartyInviteCancel(socketId, msg.inviteId);
        return;
      case 'party_leave':
        this.handlePartyLeave(socketId);
        return;
      case 'party_kick':
        this.handlePartyKick(socketId, msg.targetAccountId);
        return;
      case 'party_transfer_leader':
        this.handlePartyTransferLeader(socketId, msg.targetAccountId);
        return;
      case 'party_set_ready':
        this.handlePartySetReady(socketId, msg.ready);
        return;
      case 'party_set_mode':
        this.handlePartySetMode(socketId, msg.mode);
        return;

      case 'room_list_request':
        this.emitToSocket(socketId, { type: 'room_list', rooms: this.buildPublicRoomList() });
        return;
      case 'custom_room_create':
        this.handleCustomRoomCreate(socketId, msg);
        return;
      case 'custom_room_join':
        this.handleCustomRoomJoin(socketId, msg.roomCode, msg.password);
        return;
      case 'custom_room_leave':
        this.handleCustomRoomLeave(socketId);
        return;
      case 'custom_room_switch_team':
        this.handleCustomRoomSwitchTeam(socketId, msg.team);
        return;
      case 'custom_room_set_ready':
        this.handleCustomRoomSetReady(socketId, msg.ready);
        return;
      case 'custom_room_kick':
        this.handleCustomRoomKick(socketId, msg.targetAccountId);
        return;
      case 'custom_room_update_settings':
        this.handleCustomRoomUpdateSettings(socketId, msg);
        return;
      case 'custom_room_start':
        this.handleCustomRoomStart(socketId);
        return;

      case 'matchmaking_join':
        this.handleMatchmakingJoin(socketId, msg.mode, msg.region ?? 'ANY');
        return;
      case 'matchmaking_cancel':
        this.handleMatchmakingCancel(socketId);
        return;

      // Stage 7 direct room + live combat
      case 'join_room':
        this.handleJoinRoom(socketId, msg.roomId, msg.playerName, msg.team, msg.reconnectToken);
        return;
      case 'leave':
        this.handleMatchLeaveOnly(socketId);
        return;
      case 'input_state':
        this.handleInputState(socketId, msg);
        return;
      case 'fire':
        this.handleFire(socketId, msg);
        return;
      case 'reload':
        this.handleReload(socketId);
        return;
      case 'switch_weapon':
        this.handleSwitchWeapon(socketId, msg.weaponId);
        return;
    }
  }

  // ---------- Stage 8 Auth & Friends ----------

  private handleAuthProfile(socketId: string, playerName: string, resumeToken?: string): void {
    const prevAccount = this.socketToAccount.get(socketId);
    if (prevAccount) {
      this.accountToSocket.delete(prevAccount);
    }

    const { account, resumeToken: issuedToken, resumed } = this.social.authenticateOrCreate(
      playerName,
      resumeToken,
    );

    const existingSid = this.accountToSocket.get(account.accountId);
    if (existingSid && existingSid !== socketId) {
      this.socketToAccount.delete(existingSid);
    }

    this.socketToAccount.set(socketId, account.accountId);
    this.accountToSocket.set(account.accountId, socketId);

    const profile = this.social.toPublicProfile(account.accountId, account.accountId, (id) =>
      this.getPresenceStatus(id),
    )!;

    this.emitToSocket(socketId, {
      type: 'auth_ok',
      accountId: account.accountId,
      resumeToken: issuedToken,
      profile,
      resumed,
    });
    this.pushSocialState(account.accountId);
    this.pushPartyState(account.accountId);
    const crCode = this.accountToCustomRoom.get(account.accountId);
    this.emitToSocket(socketId, {
      type: 'custom_room_state',
      room: crCode && this.customRooms.has(crCode) ? this.buildCustomRoomView(this.customRooms.get(crCode)!) : null,
    });
    this.emitToSocket(socketId, { type: 'room_list', rooms: this.buildPublicRoomList() });
    this.pushMatchmakingState(account.accountId);
    this.notifyFriendsPresence(account.accountId);
  }

  private handleFriendRequestSend(socketId: string, targetAccountId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const res = this.social.sendFriendRequest(actor, targetAccountId, this.now());
    if (!res.ok) {
      this.emitToSocket(socketId, { type: 'error', code: res.code, message: res.message });
      return;
    }
    this.pushSocialState(actor);
    this.pushSocialState(targetAccountId);
    this.emitToSocket(socketId, { type: 'lobby_notice', kind: 'success', message: 'Arkadaşlık isteği gönderildi.' });
    this.emitToAccount(targetAccountId, {
      type: 'lobby_notice',
      kind: 'info',
      message: `${this.social.getAccount(actor)?.name ?? actor} sana arkadaşlık isteği gönderdi.`,
    });
  }

  private handleFriendRequestRespond(socketId: string, requestId: string, accept: boolean): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const res = this.social.respondFriendRequest(actor, requestId, accept);
    if (!res.ok) {
      this.emitToSocket(socketId, { type: 'error', code: res.code, message: res.message });
      return;
    }
    this.pushSocialState(res.fromId);
    this.pushSocialState(res.toId);
    this.emitToSocket(socketId, {
      type: 'lobby_notice',
      kind: accept ? 'success' : 'info',
      message: accept ? 'Arkadaşlık isteği kabul edildi.' : 'Arkadaşlık isteği reddedildi.',
    });
  }

  // ---------- Stage 8 Party Management ----------

  private handlePartyCreate(socketId: string, mode: OnlineLobbyMode): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    if (this.accountToParty.has(actor)) {
      this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Zaten bir takımdasınız.' });
      return;
    }
    const partyId = `PT-${generateShortCode(6)}`;
    const party: ServerParty = {
      partyId,
      leaderId: actor,
      mode,
      members: [{ accountId: actor, ready: false }],
    };
    this.parties.set(partyId, party);
    this.accountToParty.set(actor, partyId);
    this.broadcastParty(party);
    this.notifyFriendsPresence(actor);
  }

  private handlePartyInviteSend(socketId: string, targetAccountId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    if (actor === targetAccountId) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Kendinizi davet edemezsiniz.' });
      return;
    }
    const targetAcc = this.social.getAccount(targetAccountId);
    if (!targetAcc || !this.accountToSocket.has(targetAccountId)) {
      this.emitToSocket(socketId, { type: 'error', code: 'not_found', message: 'Oyuncu çevrim içi değil.' });
      return;
    }
    if (this.social.isBlockedEitherWay(actor, targetAccountId)) {
      this.emitToSocket(socketId, { type: 'error', code: 'blocked', message: 'Engelleme nedeniyle davet gönderilemiyor.' });
      return;
    }
    if (this.accountToParty.has(targetAccountId)) {
      this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Bu oyuncu zaten bir takımda.' });
      return;
    }

    // Auto-create a party if inviter isn't in one yet
    let partyId = this.accountToParty.get(actor);
    if (!partyId) {
      this.handlePartyCreate(socketId, 'tactical5v5');
      partyId = this.accountToParty.get(actor);
    }
    if (!partyId) return;
    const party = this.parties.get(partyId)!;
    if (party.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Takıma yalnızca lider davet gönderebilir.' });
      return;
    }
    const maxMembers = ONLINE_MODE_RULES[party.mode].teamSize;
    if (party.members.length >= maxMembers) {
      this.emitToSocket(socketId, { type: 'error', code: 'party_full', message: 'Takım kapasitesi dolu.' });
      return;
    }
    for (const inv of this.partyInvites.values()) {
      if (inv.partyId === partyId && inv.toId === targetAccountId) {
        this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Bu oyuncuya zaten davet gönderilmiş.' });
        return;
      }
    }

    const nowMs = this.now();
    const invite: ServerPartyInvite = {
      inviteId: `PI-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      partyId,
      fromId: actor,
      toId: targetAccountId,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + ONLINE_INVITE_EXPIRY_MS,
    };
    this.partyInvites.set(invite.inviteId, invite);
    this.broadcastParty(party);
    this.emitToAccount(targetAccountId, {
      type: 'party_invite_received',
      invite: {
        inviteId: invite.inviteId,
        partyId,
        fromId: actor,
        fromName: this.social.getAccount(actor)?.name ?? actor,
        mode: party.mode,
        expiresAtMs: invite.expiresAtMs,
      },
    });
    this.pushPartyState(targetAccountId);
    this.emitToSocket(socketId, { type: 'lobby_notice', kind: 'success', message: `${targetAcc.name} takıma davet edildi.` });
  }

  private handlePartyInviteRespond(socketId: string, inviteId: string, accept: boolean): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const inv = this.partyInvites.get(inviteId);
    if (!inv || inv.expiresAtMs < this.now()) {
      if (inv) this.partyInvites.delete(inviteId);
      this.pushPartyState(actor);
      this.emitToSocket(socketId, { type: 'error', code: 'not_found', message: 'Davet süresi dolmuş veya geçersiz.' });
      return;
    }
    if (inv.toId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Bu davete yalnızca alıcı yanıt verebilir.' });
      return;
    }
    this.partyInvites.delete(inviteId);
    const party = this.parties.get(inv.partyId);
    if (!party) {
      this.pushPartyState(actor);
      this.emitToSocket(socketId, { type: 'error', code: 'not_found', message: 'Takım artık mevcut değil.' });
      return;
    }

    if (!accept) {
      this.pushPartyState(actor);
      this.broadcastParty(party);
      return;
    }

    if (this.accountToParty.has(actor)) {
      this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Zaten bir takımdasınız.' });
      return;
    }
    const maxMembers = ONLINE_MODE_RULES[party.mode].teamSize;
    if (party.members.length >= maxMembers) {
      this.pushPartyState(actor);
      this.emitToSocket(socketId, { type: 'error', code: 'party_full', message: 'Takım kapasitesi doldu.' });
      return;
    }

    party.members.push({ accountId: actor, ready: false });
    this.accountToParty.set(actor, party.partyId);
    this.broadcastParty(party);
    this.notifyFriendsPresence(actor);
  }

  private handlePartyInviteCancel(socketId: string, inviteId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const inv = this.partyInvites.get(inviteId);
    if (!inv) return;
    const party = this.parties.get(inv.partyId);
    if (!party || party.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Daveti yalnızca takım lideri iptal edebilir.' });
      return;
    }
    this.partyInvites.delete(inviteId);
    this.broadcastParty(party);
    this.pushPartyState(inv.toId);
  }

  private removeAccountFromParty(accountId: string): void {
    const partyId = this.accountToParty.get(accountId);
    if (!partyId) return;
    this.accountToParty.delete(accountId);
    // Cancel any queue ticket involving this party cleanly
    this.removeAccountFromQueue(accountId);

    const party = this.parties.get(partyId);
    if (!party) return;
    party.members = party.members.filter((m) => m.accountId !== accountId);

    if (party.members.length === 0) {
      this.parties.delete(partyId);
      for (const [id, inv] of Array.from(this.partyInvites.entries())) {
        if (inv.partyId === partyId) {
          this.partyInvites.delete(id);
          this.pushPartyState(inv.toId);
        }
      }
    } else {
      if (party.leaderId === accountId) {
        const nextConnected = party.members.find((m) => this.accountToSocket.has(m.accountId));
        party.leaderId = (nextConnected ?? party.members[0]).accountId;
      }
      this.broadcastParty(party);
    }
    this.pushPartyState(accountId);
    this.notifyFriendsPresence(accountId);
  }

  private handlePartyLeave(socketId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    this.removeAccountFromParty(actor);
  }

  private handlePartyKick(socketId: string, targetAccountId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const partyId = this.accountToParty.get(actor);
    const party = partyId ? this.parties.get(partyId) : undefined;
    if (!party || party.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Oyuncu çıkarma yetkisi yalnızca takım liderine aittir.' });
      return;
    }
    if (targetAccountId === actor || !party.members.some((m) => m.accountId === targetAccountId)) return;
    this.removeAccountFromParty(targetAccountId);
    this.emitToAccount(targetAccountId, { type: 'lobby_notice', kind: 'info', message: 'Takımdan çıkarıldınız.' });
  }

  private handlePartyTransferLeader(socketId: string, targetAccountId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const partyId = this.accountToParty.get(actor);
    const party = partyId ? this.parties.get(partyId) : undefined;
    if (!party || party.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Liderlik devri yalnızca takım liderine aittir.' });
      return;
    }
    if (!party.members.some((m) => m.accountId === targetAccountId)) {
      this.emitToSocket(socketId, { type: 'error', code: 'not_found', message: 'Hedef oyuncu takımda değil.' });
      return;
    }
    party.leaderId = targetAccountId;
    this.broadcastParty(party);
  }

  private handlePartySetReady(socketId: string, ready: boolean): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const partyId = this.accountToParty.get(actor);
    const party = partyId ? this.parties.get(partyId) : undefined;
    if (!party) return;
    const member = party.members.find((m) => m.accountId === actor);
    if (!member) return;
    member.ready = ready;
    this.broadcastParty(party);
  }

  private handlePartySetMode(socketId: string, mode: OnlineLobbyMode): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const partyId = this.accountToParty.get(actor);
    const party = partyId ? this.parties.get(partyId) : undefined;
    if (!party || party.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Modu yalnızca takım lideri değiştirebilir.' });
      return;
    }
    if (party.members.length > ONLINE_MODE_RULES[mode].teamSize) {
      this.emitToSocket(socketId, {
        type: 'error',
        code: 'action_rejected',
        message: 'Takım üye sayısı seçilen mod kapasitesini aşıyor.',
      });
      return;
    }
    party.mode = mode;
    this.broadcastParty(party);
  }

  // ---------- Stage 8 Custom Rooms ----------

  private handleCustomRoomCreate(
    socketId: string,
    msg: Extract<ClientMessage, { type: 'custom_room_create' }>,
  ): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    if (this.accountToCustomRoom.has(actor)) {
      this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Zaten bir özel odadasınız.' });
      return;
    }
    this.removeAccountFromQueue(actor);

    let roomCode = '';
    for (let i = 0; i < 20; i++) {
      const c = generateShortCode(6);
      if (!this.customRooms.has(c) && !this.rooms.has(c)) {
        roomCode = c;
        break;
      }
    }
    if (!roomCode) {
      this.emitToSocket(socketId, { type: 'error', code: 'server_busy', message: 'Oda kodu üretilemedi.' });
      return;
    }

    const maxTeamForMode = ONLINE_MODE_RULES[msg.mode].teamSize;
    const teamSize = Math.max(1, Math.min(maxTeamForMode, msg.teamSize));
    const room: ServerCustomRoom = {
      roomCode,
      roomName: msg.roomName,
      passwordHash: msg.password ? hashRoomPassword(msg.password) : null,
      mode: msg.mode,
      mapId: 'kiyi_deposu',
      teamSize,
      roundsToWin: Math.max(1, Math.min(13, msg.roundsToWin)),
      visibility: msg.visibility,
      leaderId: actor,
      status: 'lobby',
      activeMatchRoomId: null,
      members: [{ accountId: actor, team: 'gunes', ready: true }],
    };

    this.customRooms.set(roomCode, room);
    this.accountToCustomRoom.set(actor, roomCode);
    this.broadcastCustomRoom(room);
    this.broadcastPublicRoomList();
    this.notifyFriendsPresence(actor);
  }

  private handleCustomRoomJoin(socketId: string, roomCode: string, password?: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    if (this.accountToCustomRoom.has(actor)) {
      this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Önce mevcut odadan ayrılın.' });
      return;
    }
    const room = this.customRooms.get(roomCode.toUpperCase());
    if (!room) {
      this.emitToSocket(socketId, { type: 'error', code: 'not_found', message: 'Özel oda bulunamadı.' });
      return;
    }
    if (room.status !== 'lobby') {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Bu odadaki maç zaten başlamış.' });
      return;
    }
    if (!verifyRoomPassword(password, room.passwordHash)) {
      this.emitToSocket(socketId, { type: 'error', code: 'wrong_password', message: 'Oda parolası hatalı.' });
      return;
    }
    if (room.members.length >= room.teamSize * 2) {
      this.emitToSocket(socketId, { type: 'error', code: 'room_full', message: 'Bu özel oda dolu.' });
      return;
    }

    this.removeAccountFromQueue(actor);
    const redCount = room.members.filter((m) => m.team === 'gunes').length;
    const blueCount = room.members.filter((m) => m.team === 'ay').length;
    const team: TeamId = redCount <= blueCount && redCount < room.teamSize ? 'gunes' : 'ay';

    room.members.push({ accountId: actor, team, ready: false });
    this.accountToCustomRoom.set(actor, room.roomCode);
    this.broadcastCustomRoom(room);
    this.broadcastPublicRoomList();
    this.notifyFriendsPresence(actor);
  }

  private removeAccountFromCustomRoom(accountId: string): void {
    const code = this.accountToCustomRoom.get(accountId);
    if (!code) return;
    this.accountToCustomRoom.delete(accountId);
    const room = this.customRooms.get(code);
    if (!room) return;
    room.members = room.members.filter((m) => m.accountId !== accountId);
    if (room.members.length === 0) {
      this.customRooms.delete(code);
    } else {
      if (room.leaderId === accountId) {
        const nextConnected = room.members.find((m) => this.accountToSocket.has(m.accountId));
        room.leaderId = (nextConnected ?? room.members[0]).accountId;
      }
      this.broadcastCustomRoom(room);
    }
    this.emitToAccount(accountId, { type: 'custom_room_state', room: null });
    this.broadcastPublicRoomList();
    this.notifyFriendsPresence(accountId);
  }

  private handleCustomRoomLeave(socketId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    this.removeAccountFromCustomRoom(actor);
  }

  private handleCustomRoomSwitchTeam(socketId: string, team: TeamId): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const code = this.accountToCustomRoom.get(actor);
    const room = code ? this.customRooms.get(code) : undefined;
    if (!room || room.status !== 'lobby') {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Takım değişikliği şu an yapılamaz.' });
      return;
    }
    const targetCount = room.members.filter((m) => m.team === team).length;
    const member = room.members.find((m) => m.accountId === actor);
    if (!member || member.team === team) return;
    if (targetCount >= room.teamSize) {
      this.emitToSocket(socketId, { type: 'error', code: 'room_full', message: 'Seçilen takım dolu.' });
      return;
    }
    member.team = team;
    this.broadcastCustomRoom(room);
  }

  private handleCustomRoomSetReady(socketId: string, ready: boolean): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const code = this.accountToCustomRoom.get(actor);
    const room = code ? this.customRooms.get(code) : undefined;
    if (!room || room.status !== 'lobby') return;
    const member = room.members.find((m) => m.accountId === actor);
    if (!member) return;
    member.ready = ready;
    this.broadcastCustomRoom(room);
  }

  private handleCustomRoomKick(socketId: string, targetAccountId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const code = this.accountToCustomRoom.get(actor);
    const room = code ? this.customRooms.get(code) : undefined;
    if (!room || room.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Oyuncu çıkarma yetkisi yalnızca oda liderine aittir.' });
      return;
    }
    if (targetAccountId === actor || !room.members.some((m) => m.accountId === targetAccountId)) return;
    this.removeAccountFromCustomRoom(targetAccountId);
    this.emitToAccount(targetAccountId, { type: 'lobby_notice', kind: 'info', message: 'Özel odadan çıkarıldınız.' });
  }

  private handleCustomRoomUpdateSettings(
    socketId: string,
    msg: Extract<ClientMessage, { type: 'custom_room_update_settings' }>,
  ): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const code = this.accountToCustomRoom.get(actor);
    const room = code ? this.customRooms.get(code) : undefined;
    if (!room || room.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Oda ayarlarını yalnızca lider değiştirebilir.' });
      return;
    }
    if (room.status !== 'lobby') {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Maç başladıktan sonra ayarlar değiştirilemez.' });
      return;
    }
    if (msg.roomName) room.roomName = msg.roomName;
    if (msg.mode) room.mode = msg.mode;
    if (msg.roundsToWin !== undefined) room.roundsToWin = msg.roundsToWin;
    if (msg.visibility) room.visibility = msg.visibility;
    if (msg.password === '') room.passwordHash = null;
    else if (msg.password) room.passwordHash = hashRoomPassword(msg.password);
    if (msg.teamSize !== undefined) {
      const maxForMode = ONLINE_MODE_RULES[room.mode].teamSize;
      const capped = Math.max(1, Math.min(maxForMode, msg.teamSize));
      if (room.members.length <= capped * 2) room.teamSize = capped;
    }
    this.broadcastCustomRoom(room);
    this.broadcastPublicRoomList();
  }

  private handleCustomRoomStart(socketId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    const code = this.accountToCustomRoom.get(actor);
    const room = code ? this.customRooms.get(code) : undefined;
    if (!room || room.leaderId !== actor) {
      this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Maçı yalnızca oda lideri başlatabilir.' });
      return;
    }
    if (room.status !== 'lobby') return;

    const red = room.members.filter((m) => m.team === 'gunes');
    const blue = room.members.filter((m) => m.team === 'ay');
    if (red.length === 0 || blue.length === 0) {
      this.emitToSocket(socketId, {
        type: 'error',
        code: 'action_rejected',
        message: 'Maçı başlatmak için her iki takımda en az 1 oyuncu olmalıdır.',
      });
      return;
    }
    const notReady = room.members.find((m) => m.accountId !== room.leaderId && !m.ready);
    if (notReady) {
      this.emitToSocket(socketId, {
        type: 'error',
        code: 'action_rejected',
        message: 'Tüm oyuncular hazır olmadan maç başlatılamaz.',
      });
      return;
    }
    const disconnected = room.members.find((m) => !this.accountToSocket.has(m.accountId));
    if (disconnected) {
      this.emitToSocket(socketId, {
        type: 'error',
        code: 'action_rejected',
        message: 'Bağlantısı kesilmiş oyuncu varken maç başlatılamaz.',
      });
      return;
    }

    const matchRoom = this.createLiveMatchRoom(room.roomCode, room.roundsToWin, room.roomCode);
    if (!matchRoom) {
      this.emitToSocket(socketId, { type: 'error', code: 'server_busy', message: 'Maç sunucusu kapasite dolu.' });
      return;
    }

    room.status = 'in_match';
    room.activeMatchRoomId = matchRoom.roomId;
    this.broadcastCustomRoom(room);
    this.broadcastPublicRoomList();

    for (const m of room.members) {
      const sid = this.accountToSocket.get(m.accountId);
      const acc = this.social.getAccount(m.accountId);
      if (!sid || !acc) continue;
      this.emitToSocket(sid, {
        type: 'match_found',
        roomId: matchRoom.roomId,
        matchId: matchRoom.matchId,
        mode: room.mode,
        source: 'custom_room',
      });
      this.addAccountToLiveMatch(matchRoom, sid, acc.accountId, acc.name, m.team);
    }
    this.resetRoomForNewRound(matchRoom, true);
    this.broadcastSnapshot(matchRoom);
  }

  private broadcastPublicRoomList(): void {
    const rooms = this.buildPublicRoomList();
    for (const sid of this.accountToSocket.values()) {
      this.emitToSocket(sid, { type: 'room_list', rooms });
    }
  }

  // ---------- Stage 8 Real Matchmaking Queue ----------

  private handleMatchmakingJoin(
    socketId: string,
    mode: OnlineLobbyMode,
    region: OnlineRegion,
  ): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    if (this.socketToPlayer.has(socketId)) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Maçtayken eşleştirme başlatılamaz.' });
      return;
    }
    if (this.accountToCustomRoom.has(actor)) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Önce özel odadan ayrılın.' });
      return;
    }
    if (this.findQueueTicketByAccount(actor)) {
      this.emitToSocket(socketId, { type: 'error', code: 'duplicate', message: 'Zaten eşleştirme kuyruğundasınız.' });
      return;
    }

    const partyId = this.accountToParty.get(actor) ?? null;
    let memberIds = [actor];
    if (partyId) {
      const party = this.parties.get(partyId)!;
      if (party.leaderId !== actor) {
        this.emitToSocket(socketId, { type: 'error', code: 'forbidden', message: 'Takımı yalnızca lider eşleştirmeye sokabilir.' });
        return;
      }
      const maxSize = ONLINE_MODE_RULES[mode].teamSize;
      if (party.members.length > maxSize) {
        this.emitToSocket(socketId, { type: 'error', code: 'party_full', message: 'Takım boyutu bu mod için fazla büyük.' });
        return;
      }
      const unready = party.members.find((m) => m.accountId !== actor && !m.ready);
      if (unready) {
        this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Tüm takım üyeleri hazır olmalıdır.' });
        return;
      }
      const offline = party.members.find((m) => !this.accountToSocket.has(m.accountId));
      if (offline) {
        this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Çevrim dışı takım üyesi var.' });
        return;
      }
      memberIds = party.members.map((m) => m.accountId);
    }

    const ticket: QueueTicket = {
      ticketId: `QT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      mode,
      region,
      partyId,
      memberAccountIds: memberIds,
      joinedAtMs: this.now(),
    };
    this.queueTickets.push(ticket);
    for (const id of memberIds) {
      this.pushMatchmakingState(id, mode);
      this.notifyFriendsPresence(id);
    }
    this.broadcastQueueCounts();
    this.tryAssembleMatches(mode);
  }

  private removeAccountFromQueue(accountId: string): void {
    const idx = this.queueTickets.findIndex((q) => q.memberAccountIds.includes(accountId));
    if (idx === -1) return;
    const [removed] = this.queueTickets.splice(idx, 1);
    for (const id of removed.memberAccountIds) {
      this.pushMatchmakingState(id, removed.mode);
      this.notifyFriendsPresence(id);
    }
    this.broadcastQueueCounts();
  }

  private handleMatchmakingCancel(socketId: string): void {
    const actor = this.requireAuth(socketId);
    if (!actor) return;
    this.removeAccountFromQueue(actor);
  }

  private tryAssembleMatches(mode: OnlineLobbyMode): void {
    const rule = ONLINE_MODE_RULES[mode];
    const candidates = this.queueTickets.filter((q) => q.mode === mode);
    if (candidates.length === 0) return;

    // Simple greedy team balancer (preserves party cohesion, respects region compatibility)
    const redTickets: QueueTicket[] = [];
    const blueTickets: QueueTicket[] = [];
    let redCount = 0;
    let blueCount = 0;

    for (const t of candidates) {
      const size = t.memberAccountIds.length;
      if (redCount <= blueCount && redCount + size <= rule.teamSize) {
        redTickets.push(t);
        redCount += size;
      } else if (blueCount + size <= rule.teamSize) {
        blueTickets.push(t);
        blueCount += size;
      } else if (redCount + size <= rule.teamSize) {
        redTickets.push(t);
        redCount += size;
      }
      if (redCount === rule.teamSize && blueCount === rule.teamSize) break;
    }

    if (redCount !== rule.teamSize || blueCount !== rule.teamSize) {
      return;
    }

    const chosen = [...redTickets, ...blueTickets];
    // Verify every single participant still holds a live socket before committing match
    for (const t of chosen) {
      for (const accId of t.memberAccountIds) {
        if (!this.accountToSocket.has(accId)) {
          this.removeAccountFromQueue(accId);
          return;
        }
      }
    }

    const roomId = `MM-${generateShortCode(5)}`;
    const matchRoom = this.createLiveMatchRoom(roomId, rule.defaultRoundsToWin);
    if (!matchRoom) return;

    // Remove matched tickets from queue
    for (const t of chosen) {
      const i = this.queueTickets.indexOf(t);
      if (i >= 0) this.queueTickets.splice(i, 1);
    }

    const assignTeam = (tickets: QueueTicket[], team: TeamId) => {
      for (const t of tickets) {
        for (const accId of t.memberAccountIds) {
          const sid = this.accountToSocket.get(accId);
          const acc = this.social.getAccount(accId);
          if (!sid || !acc) continue;
          this.pushMatchmakingState(accId, mode);
          this.emitToSocket(sid, {
            type: 'match_found',
            roomId: matchRoom.roomId,
            matchId: matchRoom.matchId,
            mode,
            source: 'matchmaking',
          });
          this.addAccountToLiveMatch(matchRoom, sid, accId, acc.name, team);
        }
      }
    };

    assignTeam(redTickets, 'gunes');
    assignTeam(blueTickets, 'ay');
    this.resetRoomForNewRound(matchRoom, true);
    this.broadcastSnapshot(matchRoom);
    this.broadcastQueueCounts();
  }

  // ---------- Stage 7 Live Combat Rooms ----------

  private createLiveMatchRoom(
    roomId: string,
    roundsToWin = this.roundsToWin,
    sourceCustomRoomCode?: string,
  ): ServerRoom | null {
    if (this.rooms.has(roomId)) return this.rooms.get(roomId)!;
    if (this.rooms.size >= this.maxRooms) return null;

    const room: ServerRoom = {
      roomId,
      matchId: `M-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      players: new Map(),
      damageSystem: new DamageSystem(),
      roundPhase: 'warmup',
      roundNumber: 1,
      roundTimerSec: this.roundDurationSec,
      roundsToWin,
      scores: { gunes: 0, ay: 0 },
      winnerTeam: null,
      lastRoundReason: 'Oyuncular bekleniyor',
      phaseEndsAtMs: null,
      shotCounter: 1,
      createdAtMs: this.now(),
      matchStatsRecorded: false,
      sourceCustomRoomCode,
    };
    this.rooms.set(roomId, room);
    return room;
  }

  private getOrCreateRoom(roomId: string): ServerRoom | null {
    return this.rooms.get(roomId) ?? this.createLiveMatchRoom(roomId, this.roundsToWin);
  }

  private addAccountToLiveMatch(
    room: ServerRoom,
    socketId: string,
    accountId: string | undefined,
    playerName: string,
    team: TeamId,
  ): ServerPlayer {
    const slotIndex = this.getNextSlotIndex(room, team);
    const spawn = ONLINE_SPAWN_POINTS[team][slotIndex] ?? ONLINE_SPAWN_POINTS[team][0];
    const playerId = accountId ?? `P-${crypto.randomBytes(4).toString('hex')}`;
    const sessionToken = crypto.randomBytes(16).toString('hex');
    const t = this.now();

    const player: ServerPlayer = {
      id: playerId,
      accountId,
      sessionToken,
      name: playerName,
      team,
      socketId,
      connected: true,
      disconnectedAtMs: null,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      crouching: false,
      lastMoveSeq: 0,
      lastMoveAtMs: t,
      weapons: createInitialWeapons(),
      activeWeapon: 'mpt76k',
      lastFireAtMs: 0,
      reloadEndsAtMs: null,
      switchEndsAtMs: null,
      kills: 0,
      deaths: 0,
      score: 0,
      headshots: 0,
      damageDealt: 0,
      slotIndex,
    };

    room.players.set(playerId, player);
    room.damageSystem.registerEntity({
      id: playerId,
      name: playerName,
      team,
      hp: 100,
      maxHp: 100,
      armor: 50,
      hasHelmet: false,
      alive: true,
      isDummy: false,
      isPlayer: true,
    });
    this.socketToPlayer.set(socketId, { roomId: room.roomId, playerId });

    this.emitToSocket(socketId, {
      type: 'room_joined',
      playerId,
      sessionToken,
      roomId: room.roomId,
      matchId: room.matchId,
      reconnected: false,
      snapshot: this.buildSnapshot(room),
    });

    if (accountId) this.notifyFriendsPresence(accountId);
    return player;
  }

  private chooseBalancedTeam(room: ServerRoom, preferred?: TeamId): TeamId {
    let red = 0;
    let blue = 0;
    for (const p of room.players.values()) {
      if (p.team === 'gunes') red += 1;
      else blue += 1;
    }
    if (preferred === 'gunes' && red < ONLINE_MAX_TEAM_SIZE) return 'gunes';
    if (preferred === 'ay' && blue < ONLINE_MAX_TEAM_SIZE) return 'ay';
    if (red <= blue && red < ONLINE_MAX_TEAM_SIZE) return 'gunes';
    return blue < ONLINE_MAX_TEAM_SIZE ? 'ay' : 'gunes';
  }

  private getNextSlotIndex(room: ServerRoom, team: TeamId): number {
    const used = new Set<number>();
    for (const p of room.players.values()) {
      if (p.team === team) used.add(p.slotIndex);
    }
    for (let i = 0; i < ONLINE_SPAWN_POINTS[team].length; i++) {
      if (!used.has(i)) return i;
    }
    return 0;
  }

  private handleJoinRoom(
    socketId: string,
    roomId: string,
    playerName: string,
    preferredTeam?: TeamId,
    reconnectToken?: string,
  ): void {
    const prevLink = this.socketToPlayer.get(socketId);
    if (prevLink) this.handleMatchLeaveOnly(socketId);

    const room = this.getOrCreateRoom(roomId);
    if (!room) {
      this.emitToSocket(socketId, { type: 'error', code: 'server_busy', message: 'Sunucu oda kapasitesine ulaştı.' });
      return;
    }

    const t = this.now();
    if (reconnectToken) {
      const match = Array.from(room.players.values()).find((p) => p.sessionToken === reconnectToken);
      if (match) {
        if (match.disconnectedAtMs !== null && t - match.disconnectedAtMs > this.reconnectGraceMs) {
          this.removePlayerPermanently(room, match.id);
          this.emitToSocket(socketId, { type: 'error', code: 'session_expired', message: 'Oturum süresi doldu, yeniden katılın.' });
          return;
        }
        if (match.socketId && match.socketId !== socketId) {
          this.socketToPlayer.delete(match.socketId);
        }
        match.socketId = socketId;
        match.connected = true;
        match.disconnectedAtMs = null;
        match.name = playerName;
        this.socketToPlayer.set(socketId, { roomId, playerId: match.id });

        this.emitToSocket(socketId, {
          type: 'room_joined',
          playerId: match.id,
          sessionToken: match.sessionToken,
          roomId: room.roomId,
          matchId: room.matchId,
          reconnected: true,
          snapshot: this.buildSnapshot(room),
        });
        this.broadcastSnapshot(room);
        return;
      }
      this.emitToSocket(socketId, { type: 'error', code: 'session_expired', message: 'Oturum bulunamadı veya süresi doldu.' });
      return;
    }

    if (room.players.size >= this.maxPlayersPerRoom) {
      this.emitToSocket(socketId, { type: 'error', code: 'room_full', message: 'Bu oda dolu.' });
      return;
    }

    const team = this.chooseBalancedTeam(room, preferredTeam);
    const accountId = this.socketToAccount.get(socketId);
    this.addAccountToLiveMatch(room, socketId, accountId, playerName, team);
    this.maybeStartRound(room);
    this.broadcastSnapshot(room);
  }

  private getBoundPlayer(socketId: string): { room: ServerRoom; player: ServerPlayer } | null {
    const link = this.socketToPlayer.get(socketId);
    if (!link) {
      this.emitToSocket(socketId, { type: 'error', code: 'not_in_room', message: 'Önce bir odaya katılmalısınız.' });
      return null;
    }
    const room = this.rooms.get(link.roomId);
    const player = room?.players.get(link.playerId);
    if (!room || !player) {
      this.socketToPlayer.delete(socketId);
      return null;
    }
    return { room, player };
  }

  private handleInputState(
    socketId: string,
    msg: Extract<ClientMessage, { type: 'input_state' }>,
  ): void {
    const bound = this.getBoundPlayer(socketId);
    if (!bound) return;
    const { player } = bound;
    const entity = bound.room.damageSystem.getEntity(player.id);
    if (!entity || !entity.alive) return;
    if (msg.seq <= player.lastMoveSeq) return;

    const t = this.now();
    const dtSec = Math.max(0.02, Math.min(0.6, (t - player.lastMoveAtMs) / 1000));
    const clampedX = Math.max(ONLINE_MAP_BOUNDS.minX, Math.min(ONLINE_MAP_BOUNDS.maxX, msg.x));
    const clampedY = Math.max(ONLINE_MAP_BOUNDS.minY, Math.min(ONLINE_MAP_BOUNDS.maxY, msg.y));
    const clampedZ = Math.max(ONLINE_MAP_BOUNDS.minZ, Math.min(ONLINE_MAP_BOUNDS.maxZ, msg.z));

    const horizDist = Math.hypot(clampedX - player.x, clampedZ - player.z);
    const maxAllowedDist = Math.min(MAX_BURST_DISTANCE_M, MAX_MOVE_SPEED_MPS * MOVE_SPEED_TOLERANCE * dtSec);
    if (horizDist > maxAllowedDist) {
      this.emitToSocket(socketId, {
        type: 'state_correction',
        x: player.x,
        y: player.y,
        z: player.z,
        reason: 'Hız sınırı aşıldı',
      });
      player.lastMoveSeq = msg.seq;
      player.lastMoveAtMs = t;
      return;
    }

    player.x = clampedX;
    player.y = clampedY;
    player.z = clampedZ;
    player.yaw = msg.yaw;
    player.pitch = Math.max(-1.48, Math.min(1.48, msg.pitch));
    player.crouching = msg.crouching;
    player.lastMoveSeq = msg.seq;
    player.lastMoveAtMs = t;
  }

  private resolvePendingWeaponTimers(player: ServerPlayer, t: number): void {
    if (player.reloadEndsAtMs !== null && t >= player.reloadEndsAtMs) {
      player.reloadEndsAtMs = null;
      const slot = player.weapons[player.activeWeapon];
      const def = getWeaponDefinition(player.activeWeapon);
      const needed = Math.max(0, def.magazineSize - slot.magAmmo);
      const moved = Math.min(needed, slot.reserveAmmo);
      slot.magAmmo += moved;
      slot.reserveAmmo -= moved;
      if (player.socketId) {
        this.broadcastToRoom(this.socketToRoom(player.socketId), {
          type: 'reload_event',
          playerId: player.id,
          weaponId: player.activeWeapon,
          started: false,
          magAmmo: slot.magAmmo,
          reserveAmmo: slot.reserveAmmo,
        });
      }
    }
    if (player.switchEndsAtMs !== null && t >= player.switchEndsAtMs) {
      player.switchEndsAtMs = null;
    }
  }

  private socketToRoom(socketId: string): ServerRoom | null {
    const link = this.socketToPlayer.get(socketId);
    return link ? this.rooms.get(link.roomId) ?? null : null;
  }

  private handleReload(socketId: string): void {
    const bound = this.getBoundPlayer(socketId);
    if (!bound) return;
    const { room, player } = bound;
    const entity = room.damageSystem.getEntity(player.id);
    if (!entity?.alive) return;

    const t = this.now();
    this.resolvePendingWeaponTimers(player, t);
    if (player.reloadEndsAtMs !== null || player.switchEndsAtMs !== null) return;

    const slot = player.weapons[player.activeWeapon];
    const def = getWeaponDefinition(player.activeWeapon);
    if (slot.magAmmo >= def.magazineSize || slot.reserveAmmo <= 0) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Şarjör dolu veya yedek mermi yok.' });
      return;
    }

    player.reloadEndsAtMs = t + Math.round(def.reloadTimeSec * 1000);
    this.broadcastToRoom(room, {
      type: 'reload_event',
      playerId: player.id,
      weaponId: player.activeWeapon,
      started: true,
      magAmmo: slot.magAmmo,
      reserveAmmo: slot.reserveAmmo,
      durationSec: def.reloadTimeSec,
    });
  }

  private handleSwitchWeapon(socketId: string, weaponId: WeaponId): void {
    const bound = this.getBoundPlayer(socketId);
    if (!bound) return;
    const { room, player } = bound;
    const entity = room.damageSystem.getEntity(player.id);
    if (!entity?.alive) return;

    const t = this.now();
    this.resolvePendingWeaponTimers(player, t);
    if (player.activeWeapon === weaponId) return;

    const def = getWeaponDefinition(weaponId);
    player.activeWeapon = weaponId;
    player.reloadEndsAtMs = null;
    player.switchEndsAtMs = t + Math.round(def.equipTimeSec * 1000);

    const slot = player.weapons[weaponId];
    this.broadcastToRoom(room, {
      type: 'switch_event',
      playerId: player.id,
      weaponId,
      magAmmo: slot.magAmmo,
      reserveAmmo: slot.reserveAmmo,
    });
  }

  private handleFire(socketId: string, msg: Extract<ClientMessage, { type: 'fire' }>): void {
    const bound = this.getBoundPlayer(socketId);
    if (!bound) return;
    const { room, player } = bound;
    const entity = room.damageSystem.getEntity(player.id);
    if (!entity?.alive) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Elendin; ateş edemezsin.' });
      return;
    }
    if (room.roundPhase === 'round_end' || room.roundPhase === 'match_end') return;

    const t = this.now();
    this.resolvePendingWeaponTimers(player, t);
    if (player.reloadEndsAtMs !== null || player.switchEndsAtMs !== null) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Silah hazır değil.' });
      return;
    }

    const def = getWeaponDefinition(player.activeWeapon);
    const minIntervalMs = (60_000 / def.fireRateRpm) * 0.85;
    if (t - player.lastFireAtMs < minIntervalMs) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Atış hızı sınırı aşıldı.' });
      return;
    }

    const slot = player.weapons[player.activeWeapon];
    if (slot.magAmmo <= 0) {
      this.emitToSocket(socketId, { type: 'error', code: 'action_rejected', message: 'Şarjör boş.' });
      return;
    }

    slot.magAmmo -= 1;
    player.lastFireAtMs = t;

    const eyeY = player.y + (player.crouching ? 1.06 : 1.66);
    const ox = player.x;
    const oy = eyeY;
    const oz = player.z;
    const dx = msg.dirX;
    const dy = msg.dirY;
    const dz = msg.dirZ;

    let closestWorldDist = def.range;
    for (const box of SERVER_WORLD_BLOCKERS) {
      const d = rayIntersectsAABB(ox, oy, oz, dx, dy, dz, box, closestWorldDist);
      if (d !== null && d < closestWorldDist) closestWorldDist = d;
    }

    let hitPlayer: ServerPlayer | null = null;
    let hitZone: HitZone = 'torso';
    let bestDist = closestWorldDist;

    for (const other of room.players.values()) {
      if (other.id === player.id || other.team === player.team) continue;
      const otherEntity = room.damageSystem.getEntity(other.id);
      if (!otherEntity?.alive) continue;

      const crouchOff = other.crouching ? -0.55 : 0;
      const headDist = raySphereDistance(ox, oy, oz, dx, dy, dz, other.x, other.y + 1.56 + crouchOff, other.z, 0.24, bestDist);
      if (headDist !== null && headDist < bestDist) {
        bestDist = headDist;
        hitPlayer = other;
        hitZone = 'head';
        continue;
      }
      const torsoDist = raySphereDistance(ox, oy, oz, dx, dy, dz, other.x, other.y + 1.05 + crouchOff * 0.55, other.z, 0.38, bestDist);
      if (torsoDist !== null && torsoDist < bestDist) {
        bestDist = torsoDist;
        hitPlayer = other;
        hitZone = 'torso';
        continue;
      }
      const legDist = raySphereDistance(ox, oy, oz, dx, dy, dz, other.x, other.y + 0.45, other.z, 0.32, bestDist);
      if (legDist !== null && legDist < bestDist) {
        bestDist = legDist;
        hitPlayer = other;
        hitZone = 'limb';
      }
    }

    const serverShotId = room.shotCounter++;
    const toX = ox + dx * bestDist;
    const toY = oy + dy * bestDist;
    const toZ = oz + dz * bestDist;

    let damageApplied: number | undefined;
    let killed = false;

    if (hitPlayer) {
      const dmgEvent = room.damageSystem.applyDamage({
        shotId: serverShotId,
        attackerId: player.id,
        attackerName: player.name,
        attackerTeam: player.team,
        targetId: hitPlayer.id,
        weaponName: def.name,
        baseDamage: def.damage,
        hitZone,
      });

      if (dmgEvent) {
        damageApplied = dmgEvent.damageApplied;
        killed = dmgEvent.killed;
        player.damageDealt += dmgEvent.damageApplied;
        if (hitZone === 'head') player.headshots += 1;
        if (killed) {
          player.kills += 1;
          player.score += hitZone === 'head' ? 150 : 100;
          hitPlayer.deaths += 1;
        }
        this.broadcastToRoom(room, {
          type: 'damage_event',
          shotId: serverShotId,
          attackerId: dmgEvent.attackerId,
          attackerName: dmgEvent.attackerName,
          attackerTeam: dmgEvent.attackerTeam,
          targetId: dmgEvent.targetId,
          targetName: dmgEvent.targetName,
          targetTeam: dmgEvent.targetTeam,
          weaponId: def.id,
          weaponName: dmgEvent.weaponName,
          damageApplied: dmgEvent.damageApplied,
          hitZone: dmgEvent.hitZone,
          killed: dmgEvent.killed,
        });
        if (killed) this.checkRoundWinCondition(room);
      }
    }

    this.broadcastToRoom(room, {
      type: 'fire_event',
      shotId: serverShotId,
      shooterId: player.id,
      shooterName: player.name,
      shooterTeam: player.team,
      weaponId: def.id,
      fromX: ox,
      fromY: oy - 0.14,
      fromZ: oz,
      toX,
      toY,
      toZ,
      hitTargetId: hitPlayer?.id,
      hitZone: hitPlayer ? hitZone : undefined,
      damageApplied,
      killed,
      magAmmo: slot.magAmmo,
    });
  }

  private getTeamCounts(room: ServerRoom): {
    total: Record<TeamId, number>;
    alive: Record<TeamId, number>;
  } {
    const total: Record<TeamId, number> = { gunes: 0, ay: 0 };
    const alive: Record<TeamId, number> = { gunes: 0, ay: 0 };
    for (const p of room.players.values()) {
      total[p.team] += 1;
      if (room.damageSystem.getEntity(p.id)?.alive) alive[p.team] += 1;
    }
    return { total, alive };
  }

  private maybeStartRound(room: ServerRoom): void {
    const { total } = this.getTeamCounts(room);
    if (room.roundPhase === 'warmup' && total.gunes >= 1 && total.ay >= 1) {
      this.resetRoomForNewRound(room, true);
    }
  }

  private resetRoomForNewRound(room: ServerRoom, isFirstLive = false): void {
    room.roundPhase = 'live';
    room.roundTimerSec = this.roundDurationSec;
    room.winnerTeam = null;
    room.phaseEndsAtMs = null;
    room.matchStatsRecorded = false;
    room.lastRoundReason = isFirstLive ? 'Maç başladı!' : `Raund ${room.roundNumber} başladı!`;
    room.damageSystem.clearShotHistory();

    for (const p of room.players.values()) {
      const sp = ONLINE_SPAWN_POINTS[p.team][p.slotIndex] ?? ONLINE_SPAWN_POINTS[p.team][0];
      p.x = sp.x;
      p.y = sp.y;
      p.z = sp.z;
      p.yaw = sp.yaw;
      p.pitch = 0;
      p.crouching = false;
      p.reloadEndsAtMs = null;
      p.switchEndsAtMs = null;
      p.weapons = createInitialWeapons();
      p.activeWeapon = 'mpt76k';
      room.damageSystem.resetEntity(p.id, 100, 50, false);
    }

    this.broadcastToRoom(room, {
      type: 'round_event',
      phase: room.roundPhase,
      roundNumber: room.roundNumber,
      scores: { ...room.scores },
      winnerTeam: null,
      reason: room.lastRoundReason,
    });
  }

  private checkRoundWinCondition(room: ServerRoom): void {
    if (room.roundPhase !== 'live') return;
    const { total, alive } = this.getTeamCounts(room);
    if (total.gunes === 0 || total.ay === 0) return;

    let winner: RoundWinner | null = null;
    let reason = '';
    if (alive.gunes === 0 && alive.ay === 0) {
      winner = 'draw';
      reason = 'Berabere!';
    } else if (alive.gunes === 0) {
      winner = 'ay';
      reason = 'Mavi Takım raundu kazandı!';
    } else if (alive.ay === 0) {
      winner = 'gunes';
      reason = 'Kırmızı Takım raundu kazandı!';
    }
    if (winner) this.concludeRound(room, winner, reason);
  }

  private concludeRound(room: ServerRoom, winner: RoundWinner, reason: string): void {
    room.winnerTeam = winner;
    room.lastRoundReason = reason;
    if (winner === 'gunes' || winner === 'ay') room.scores[winner] += 1;

    if (room.scores.gunes >= room.roundsToWin || room.scores.ay >= room.roundsToWin) {
      room.roundPhase = 'match_end';
      room.phaseEndsAtMs = this.now() + 8000;
      const matchWinner: TeamId = room.scores.gunes > room.scores.ay ? 'gunes' : 'ay';
      room.lastRoundReason =
        matchWinner === 'gunes' ? 'Kırmızı Takım maçı kazandı!' : 'Mavi Takım maçı kazandı!';

      // Record real XP / win / kill outcomes to SocialStore once per match
      if (!room.matchStatsRecorded) {
        room.matchStatsRecorded = true;
        for (const p of room.players.values()) {
          if (p.accountId) {
            this.social.recordMatchOutcome(p.accountId, p.kills, p.deaths, p.team === matchWinner);
            this.pushSocialState(p.accountId);
          }
        }
      }
    } else {
      room.roundPhase = 'round_end';
      room.phaseEndsAtMs = this.now() + Math.round(this.roundEndDelaySec * 1000);
    }

    this.broadcastToRoom(room, {
      type: 'round_event',
      phase: room.roundPhase,
      roundNumber: room.roundNumber,
      scores: { ...room.scores },
      winnerTeam: winner,
      reason: room.lastRoundReason,
    });
  }

  private handleMatchLeaveOnly(socketId: string): void {
    const link = this.socketToPlayer.get(socketId);
    if (!link) return;
    this.socketToPlayer.delete(socketId);
    const room = this.rooms.get(link.roomId);
    const player = room?.players.get(link.playerId);
    if (!room || !player) return;

    this.removePlayerPermanently(room, player.id);
    this.broadcastToRoom(room, {
      type: 'player_left',
      playerId: player.id,
      playerName: player.name,
      permanent: true,
    });
    this.broadcastSnapshot(room);
    if (player.accountId) this.notifyFriendsPresence(player.accountId);
  }

  handleSocketDisconnect(socketId: string, intentionalLeave = false): void {
    this.socketRates.delete(socketId);

    // 1) Handle match socket disconnect
    const link = this.socketToPlayer.get(socketId);
    if (link) {
      this.socketToPlayer.delete(socketId);
      const room = this.rooms.get(link.roomId);
      const player = room?.players.get(link.playerId);
      if (room && player) {
        if (intentionalLeave) {
          this.removePlayerPermanently(room, player.id);
          this.broadcastToRoom(room, {
            type: 'player_left',
            playerId: player.id,
            playerName: player.name,
            permanent: true,
          });
        } else {
          player.socketId = null;
          player.connected = false;
          player.disconnectedAtMs = this.now();
          this.broadcastToRoom(room, {
            type: 'player_left',
            playerId: player.id,
            playerName: player.name,
            permanent: false,
          });
        }
        this.broadcastSnapshot(room);
      }
    }

    // 2) Handle Stage 8 account presence, queue removal, party/room updates
    const accountId = this.socketToAccount.get(socketId);
    if (accountId) {
      this.socketToAccount.delete(socketId);
      if (this.accountToSocket.get(accountId) === socketId) {
        this.accountToSocket.delete(accountId);
      }
      // Immediately drop disconnected player from matchmaking queue
      this.removeAccountFromQueue(accountId);
      // Clean party / custom room status cleanly
      if (intentionalLeave) {
        this.removeAccountFromParty(accountId);
        this.removeAccountFromCustomRoom(accountId);
      } else {
        const partyId = this.accountToParty.get(accountId);
        if (partyId && this.parties.has(partyId)) {
          const p = this.parties.get(partyId)!;
          const m = p.members.find((x) => x.accountId === accountId);
          if (m) m.ready = false;
          this.broadcastParty(p);
        }
        const crCode = this.accountToCustomRoom.get(accountId);
        if (crCode && this.customRooms.has(crCode)) {
          const cr = this.customRooms.get(crCode)!;
          const cm = cr.members.find((x) => x.accountId === accountId);
          if (cm) cm.ready = false;
          this.broadcastCustomRoom(cr);
        }
      }
      this.notifyFriendsPresence(accountId);
    }
  }

  private removePlayerPermanently(room: ServerRoom, playerId: string): void {
    room.players.delete(playerId);
    room.damageSystem.unregisterEntity(playerId);
    if (room.players.size === 0) {
      this.rooms.delete(room.roomId);
      if (room.sourceCustomRoomCode) {
        const cr = this.customRooms.get(room.sourceCustomRoomCode);
        if (cr) {
          cr.status = 'lobby';
          cr.activeMatchRoomId = null;
          this.broadcastCustomRoom(cr);
          this.broadcastPublicRoomList();
        }
      }
      return;
    }
    const { total } = this.getTeamCounts(room);
    if (total.gunes === 0 || total.ay === 0) {
      room.roundPhase = 'warmup';
      room.lastRoundReason = 'Rakip takım bekleniyor';
      room.phaseEndsAtMs = null;
    }
  }

  tick(dtSec: number): void {
    const t = this.now();

    // Expire stale party invites
    for (const [id, inv] of Array.from(this.partyInvites.entries())) {
      if (t >= inv.expiresAtMs) {
        this.partyInvites.delete(id);
        const party = this.parties.get(inv.partyId);
        if (party) this.broadcastParty(party);
        this.pushPartyState(inv.toId);
      }
    }

    // Update matchmaking wait timers once per second
    this.queueBroadcastAccum += dtSec;
    if (this.queueBroadcastAccum >= 1.0 && this.queueTickets.length > 0) {
      this.queueBroadcastAccum = 0;
      this.broadcastQueueCounts();
    }

    for (const room of Array.from(this.rooms.values())) {
      for (const p of Array.from(room.players.values())) {
        this.resolvePendingWeaponTimers(p, t);
        if (!p.connected && p.disconnectedAtMs !== null && t - p.disconnectedAtMs > this.reconnectGraceMs) {
          this.removePlayerPermanently(room, p.id);
          if (!this.rooms.has(room.roomId)) break;
          this.broadcastToRoom(room, {
            type: 'player_left',
            playerId: p.id,
            playerName: p.name,
            permanent: true,
          });
        }
      }
      if (!this.rooms.has(room.roomId)) continue;

      if (room.roundPhase === 'live') {
        room.roundTimerSec = Math.max(0, room.roundTimerSec - dtSec);
        if (room.roundTimerSec <= 0) this.concludeRound(room, 'draw', 'Süre doldu!');
      } else if (room.roundPhase === 'round_end' && room.phaseEndsAtMs !== null && t >= room.phaseEndsAtMs) {
        room.roundNumber += 1;
        this.resetRoomForNewRound(room);
      } else if (room.roundPhase === 'match_end' && room.phaseEndsAtMs !== null && t >= room.phaseEndsAtMs) {
        if (room.sourceCustomRoomCode) {
          const cr = this.customRooms.get(room.sourceCustomRoomCode);
          if (cr) {
            cr.status = 'lobby';
            cr.activeMatchRoomId = null;
            for (const cm of cr.members) cm.ready = cm.accountId === cr.leaderId;
            this.broadcastCustomRoom(cr);
            this.broadcastPublicRoomList();
          }
        }
        room.roundNumber = 1;
        room.scores = { gunes: 0, ay: 0 };
        for (const p of room.players.values()) {
          p.kills = 0;
          p.deaths = 0;
          p.score = 0;
          p.headshots = 0;
          p.damageDealt = 0;
        }
        const { total } = this.getTeamCounts(room);
        if (total.gunes >= 1 && total.ay >= 1) this.resetRoomForNewRound(room, true);
        else {
          room.roundPhase = 'warmup';
          room.lastRoundReason = 'Oyuncular bekleniyor';
          room.phaseEndsAtMs = null;
        }
      }
      this.broadcastSnapshot(room);
    }
  }

  private buildSnapshot(room: ServerRoom): OnlineRoomSnapshot {
    const players: OnlinePlayerState[] = [];
    for (const p of room.players.values()) {
      const entity = room.damageSystem.getEntity(p.id);
      const slot = p.weapons[p.activeWeapon];
      players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        yaw: Math.round(p.yaw * 1000) / 1000,
        pitch: Math.round(p.pitch * 1000) / 1000,
        crouching: p.crouching,
        hp: entity?.hp ?? 0,
        maxHp: entity?.maxHp ?? 100,
        armor: entity?.armor ?? 0,
        hasHelmet: Boolean(entity?.hasHelmet),
        alive: Boolean(entity?.alive),
        weaponId: p.activeWeapon,
        magAmmo: slot.magAmmo,
        reserveAmmo: slot.reserveAmmo,
        reloading: p.reloadEndsAtMs !== null,
        kills: p.kills,
        deaths: p.deaths,
        score: p.score,
        headshots: p.headshots,
        damageDealt: p.damageDealt,
        connected: p.connected,
      });
    }

    return {
      roomId: room.roomId,
      matchId: room.matchId,
      roundPhase: room.roundPhase,
      roundNumber: room.roundNumber,
      roundTimerSec: Math.round(room.roundTimerSec * 10) / 10,
      maxRoundsToWin: room.roundsToWin,
      scores: { ...room.scores },
      winnerTeam: room.winnerTeam,
      lastRoundReason: room.lastRoundReason,
      players,
      serverTimeMs: this.now(),
    };
  }

  private broadcastToRoom(room: ServerRoom | null, msg: ServerMessage): void {
    if (!room) return;
    for (const p of room.players.values()) {
      if (p.socketId && p.connected) this.emitToSocket(p.socketId, msg);
    }
  }

  private broadcastSnapshot(room: ServerRoom): void {
    this.broadcastToRoom(room, { type: 'state_snapshot', snapshot: this.buildSnapshot(room) });
  }
}
