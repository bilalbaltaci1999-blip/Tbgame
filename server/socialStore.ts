import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BlockedEntry,
  FriendEntry,
  FriendRequestEntry,
  PresenceStatus,
  PublicPlayerProfile,
  SocialStateSnapshot,
} from '../src/game/online/protocol';

interface StoredAccount {
  accountId: string;
  resumeTokenHash: string; // Stored hashed — never written plaintext to disk
  name: string;
  level: number;
  xp: number;
  kills: number;
  deaths: number;
  matchesPlayed: number;
  wins: number;
  friends: string[];
  blocked: string[];
}

interface StoredFriendRequest {
  requestId: string;
  fromId: string;
  toId: string;
  createdAtMs: number;
}

interface PersistedShape {
  accounts: StoredAccount[];
  requests: StoredFriendRequest[];
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function xpRequiredForLevel(level: number): number {
  return 200 + (Math.max(1, level) - 1) * 120;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashRoomPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyRoomPassword(password: string | undefined, storedHash: string | null): boolean {
  if (!storedHash) return true;
  if (!password) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function generateShortCode(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

/**
 * Authoritative server-side social & identity store:
 * - Issues unique `TB-XXXXXX` player IDs and CSPRNG resume tokens (hashed at rest).
 * - Enforces friendship symmetry, duplicate prevention, self-request rejection, and block privacy.
 * - Supports optional atomic JSON persistence when `dataFilePath` is configured via env var.
 */
export class SocialStore {
  private readonly accounts = new Map<string, StoredAccount>();
  private readonly requests = new Map<string, StoredFriendRequest>();
  private readonly dataFilePath: string | null;

  constructor(dataFilePath?: string | null) {
    if (dataFilePath && dataFilePath.trim().length > 0) {
      const resolved = path.resolve(dataFilePath.trim());
      const cwd = path.resolve(process.cwd());
      // Keep persistence strictly within working directory when relative/configured safely
      this.dataFilePath = resolved.startsWith(cwd + path.sep) || resolved === path.resolve(dataFilePath.trim())
        ? resolved
        : null;
      if (this.dataFilePath) this.loadFromDisk();
    } else {
      this.dataFilePath = null;
    }
  }

  private loadFromDisk(): void {
    if (!this.dataFilePath || !fs.existsSync(this.dataFilePath)) return;
    try {
      const raw = fs.readFileSync(this.dataFilePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedShape;
      if (Array.isArray(parsed.accounts)) {
        for (const acc of parsed.accounts) {
          if (acc && typeof acc.accountId === 'string') {
            this.accounts.set(acc.accountId, acc);
          }
        }
      }
      if (Array.isArray(parsed.requests)) {
        for (const req of parsed.requests) {
          if (req && typeof req.requestId === 'string') {
            this.requests.set(req.requestId, req);
          }
        }
      }
    } catch {
      // Ignore corrupt optional snapshot file cleanly
    }
  }

  private saveToDisk(): void {
    if (!this.dataFilePath) return;
    try {
      const dir = path.dirname(this.dataFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedShape = {
        accounts: Array.from(this.accounts.values()),
        requests: Array.from(this.requests.values()),
      };
      const tmp = `${this.dataFilePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, this.dataFilePath);
    } catch {
      // Non-fatal in read-only containers
    }
  }

  private generateUniqueAccountId(): string {
    for (let i = 0; i < 30; i++) {
      const candidate = `TB-${generateShortCode(6)}`;
      if (!this.accounts.has(candidate)) return candidate;
    }
    return `TB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  }

  authenticateOrCreate(
    playerName: string,
    resumeToken?: string,
  ): { account: StoredAccount; resumeToken: string; resumed: boolean } {
    if (resumeToken) {
      const tokenHash = hashToken(resumeToken);
      for (const acc of this.accounts.values()) {
        if (acc.resumeTokenHash === tokenHash) {
          acc.name = playerName;
          this.saveToDisk();
          return { account: acc, resumeToken, resumed: true };
        }
      }
    }

    const accountId = this.generateUniqueAccountId();
    const newToken = crypto.randomBytes(16).toString('hex');
    const account: StoredAccount = {
      accountId,
      resumeTokenHash: hashToken(newToken),
      name: playerName,
      level: 1,
      xp: 0,
      kills: 0,
      deaths: 0,
      matchesPlayed: 0,
      wins: 0,
      friends: [],
      blocked: [],
    };
    this.accounts.set(accountId, account);
    this.saveToDisk();
    return { account, resumeToken: newToken, resumed: false };
  }

  getAccount(accountId: string): StoredAccount | undefined {
    return this.accounts.get(accountId);
  }

  recordMatchOutcome(
    accountId: string,
    deltaKills: number,
    deltaDeaths: number,
    won: boolean,
  ): void {
    const acc = this.accounts.get(accountId);
    if (!acc) return;
    acc.kills += Math.max(0, deltaKills);
    acc.deaths += Math.max(0, deltaDeaths);
    acc.matchesPlayed += 1;
    if (won) acc.wins += 1;
    const earnedXp = 40 + deltaKills * 25 + (won ? 80 : 20);
    acc.xp += earnedXp;
    while (acc.xp >= xpRequiredForLevel(acc.level)) {
      acc.xp -= xpRequiredForLevel(acc.level);
      acc.level += 1;
    }
    this.saveToDisk();
  }

  toPublicProfile(
    targetId: string,
    viewerId: string,
    getStatus: (id: string) => PresenceStatus,
  ): PublicPlayerProfile | null {
    const acc = this.accounts.get(targetId);
    if (!acc) return null;
    const viewer = this.accounts.get(viewerId);
    const isFriend = viewer ? viewer.friends.includes(targetId) : false;
    const isBlocked = viewer ? viewer.blocked.includes(targetId) : false;
    let pendingOutgoing = false;
    let pendingIncoming = false;
    if (viewerId !== targetId) {
      for (const req of this.requests.values()) {
        if (req.fromId === viewerId && req.toId === targetId) pendingOutgoing = true;
        if (req.fromId === targetId && req.toId === viewerId) pendingIncoming = true;
      }
    }
    return {
      accountId: acc.accountId,
      name: acc.name,
      level: acc.level,
      xp: acc.xp,
      xpToNext: xpRequiredForLevel(acc.level),
      status: getStatus(acc.accountId),
      kills: acc.kills,
      deaths: acc.deaths,
      matchesPlayed: acc.matchesPlayed,
      wins: acc.wins,
      isFriend,
      isBlocked,
      pendingOutgoing,
      pendingIncoming,
    };
  }

  searchPlayers(
    query: string,
    viewerId: string,
    getStatus: (id: string) => PresenceStatus,
  ): PublicPlayerProfile[] {
    const needle = query.trim().toLowerCase();
    const out: PublicPlayerProfile[] = [];
    for (const acc of this.accounts.values()) {
      if (acc.accountId === viewerId) continue;
      if (acc.blocked.includes(viewerId)) continue; // Privacy: blocked users cannot search blocker
      if (
        acc.accountId.toLowerCase().includes(needle) ||
        acc.name.toLowerCase().includes(needle)
      ) {
        const p = this.toPublicProfile(acc.accountId, viewerId, getStatus);
        if (p) out.push(p);
        if (out.length >= 15) break;
      }
    }
    return out;
  }

  isBlockedEitherWay(a: string, b: string): boolean {
    const accA = this.accounts.get(a);
    const accB = this.accounts.get(b);
    return Boolean(accA?.blocked.includes(b) || accB?.blocked.includes(a));
  }

  sendFriendRequest(
    fromId: string,
    toId: string,
    nowMs: number,
  ): { ok: true; request: StoredFriendRequest } | { ok: false; code: 'not_found' | 'action_rejected' | 'duplicate' | 'blocked'; message: string } {
    if (fromId === toId) {
      return { ok: false, code: 'action_rejected', message: 'Kendinize arkadaşlık isteği gönderemezsiniz.' };
    }
    const from = this.accounts.get(fromId);
    const to = this.accounts.get(toId);
    if (!from || !to) {
      return { ok: false, code: 'not_found', message: 'Oyuncu bulunamadı.' };
    }
    if (this.isBlockedEitherWay(fromId, toId)) {
      return { ok: false, code: 'blocked', message: 'Engelleme nedeniyle istek gönderilemiyor.' };
    }
    if (from.friends.includes(toId)) {
      return { ok: false, code: 'duplicate', message: 'Bu oyuncu zaten arkadaş listenizde.' };
    }
    for (const req of this.requests.values()) {
      if (
        (req.fromId === fromId && req.toId === toId) ||
        (req.fromId === toId && req.toId === fromId)
      ) {
        return { ok: false, code: 'duplicate', message: 'Zaten bekleyen bir arkadaşlık isteği var.' };
      }
    }
    const request: StoredFriendRequest = {
      requestId: `FR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      fromId,
      toId,
      createdAtMs: nowMs,
    };
    this.requests.set(request.requestId, request);
    this.saveToDisk();
    return { ok: true, request };
  }

  respondFriendRequest(
    actorId: string,
    requestId: string,
    accept: boolean,
  ): { ok: true; fromId: string; toId: string } | { ok: false; code: 'not_found' | 'forbidden'; message: string } {
    const req = this.requests.get(requestId);
    if (!req) {
      return { ok: false, code: 'not_found', message: 'Arkadaşlık isteği bulunamadı.' };
    }
    if (req.toId !== actorId) {
      return { ok: false, code: 'forbidden', message: 'Bu isteğe yalnızca alıcı yanıt verebilir.' };
    }
    this.requests.delete(requestId);
    if (accept) {
      const from = this.accounts.get(req.fromId);
      const to = this.accounts.get(req.toId);
      if (from && to && !this.isBlockedEitherWay(req.fromId, req.toId)) {
        if (!from.friends.includes(to.accountId)) from.friends.push(to.accountId);
        if (!to.friends.includes(from.accountId)) to.friends.push(from.accountId);
      }
    }
    this.saveToDisk();
    return { ok: true, fromId: req.fromId, toId: req.toId };
  }

  removeFriend(actorId: string, targetId: string): boolean {
    const actor = this.accounts.get(actorId);
    const target = this.accounts.get(targetId);
    if (!actor || !target) return false;
    const prevLen = actor.friends.length;
    actor.friends = actor.friends.filter((id) => id !== targetId);
    target.friends = target.friends.filter((id) => id !== actorId);
    if (actor.friends.length !== prevLen) {
      this.saveToDisk();
      return true;
    }
    return false;
  }

  blockPlayer(actorId: string, targetId: string): { ok: boolean; message: string } {
    if (actorId === targetId) return { ok: false, message: 'Kendinizi engelleyemezsiniz.' };
    const actor = this.accounts.get(actorId);
    const target = this.accounts.get(targetId);
    if (!actor || !target) return { ok: false, message: 'Oyuncu bulunamadı.' };
    if (!actor.blocked.includes(targetId)) actor.blocked.push(targetId);
    // Also remove friendship & pending requests cleanly
    actor.friends = actor.friends.filter((id) => id !== targetId);
    target.friends = target.friends.filter((id) => id !== actorId);
    for (const [reqId, req] of Array.from(this.requests.entries())) {
      if (
        (req.fromId === actorId && req.toId === targetId) ||
        (req.fromId === targetId && req.toId === actorId)
      ) {
        this.requests.delete(reqId);
      }
    }
    this.saveToDisk();
    return { ok: true, message: `${target.name} engellendi.` };
  }

  unblockPlayer(actorId: string, targetId: string): boolean {
    const actor = this.accounts.get(actorId);
    if (!actor) return false;
    const next = actor.blocked.filter((id) => id !== targetId);
    if (next.length !== actor.blocked.length) {
      actor.blocked = next;
      this.saveToDisk();
      return true;
    }
    return false;
  }

  getFriendIds(accountId: string): string[] {
    return [...(this.accounts.get(accountId)?.friends ?? [])];
  }

  buildSocialSnapshot(
    accountId: string,
    getStatus: (id: string) => PresenceStatus,
  ): SocialStateSnapshot | null {
    const acc = this.accounts.get(accountId);
    if (!acc) return null;
    const self = this.toPublicProfile(accountId, accountId, getStatus);
    if (!self) return null;

    const friends: FriendEntry[] = [];
    for (const fId of acc.friends) {
      const f = this.accounts.get(fId);
      if (f) {
        friends.push({
          accountId: f.accountId,
          name: f.name,
          level: f.level,
          status: getStatus(f.accountId),
        });
      }
    }
    friends.sort((a, b) => {
      const aOnline = a.status !== 'offline' ? 0 : 1;
      const bOnline = b.status !== 'offline' ? 0 : 1;
      return aOnline - bOnline || a.name.localeCompare(b.name, 'tr');
    });

    const incomingRequests: FriendRequestEntry[] = [];
    const outgoingRequests: FriendRequestEntry[] = [];
    for (const req of this.requests.values()) {
      const from = this.accounts.get(req.fromId);
      const to = this.accounts.get(req.toId);
      if (!from || !to) continue;
      const entry: FriendRequestEntry = {
        requestId: req.requestId,
        fromId: req.fromId,
        fromName: from.name,
        fromLevel: from.level,
        toId: req.toId,
        toName: to.name,
        createdAtMs: req.createdAtMs,
      };
      if (req.toId === accountId) incomingRequests.push(entry);
      else if (req.fromId === accountId) outgoingRequests.push(entry);
    }

    const blocked: BlockedEntry[] = [];
    for (const bId of acc.blocked) {
      const b = this.accounts.get(bId);
      if (b) blocked.push({ accountId: b.accountId, name: b.name });
    }

    return { self, friends, incomingRequests, outgoingRequests, blocked };
  }
}
