export type TeamId = 'gunes' | 'ay';

export const TEAM_DISPLAY: Record<TeamId, { name: string; shortName: string; colorHex: string }> = {
  gunes: { name: 'Kırmızı Takım', shortName: 'KIRMIZI', colorHex: '#dc4a3a' },
  ay: { name: 'Mavi Takım', shortName: 'MAVİ', colorHex: '#3b8eea' },
};

export function getTeamDisplayName(team: TeamId): string {
  return TEAM_DISPLAY[team].name;
}

export function getOppositeTeam(team: TeamId): TeamId {
  return team === 'gunes' ? 'ay' : 'gunes';
}

export type GameMode = 'training' | 'tactical5v5' | 'online';

export type AppScreen = 'menu' | 'team_select' | 'online_lobby' | 'playing' | 'paused';

export type RoundPhase =
  | 'warmup'
  | 'freeze'
  | 'buy'
  | 'live'
  | 'round_end'
  | 'side_swap'
  | 'match_end';

export type RoundWinner = TeamId | 'draw';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type FireMode = 'auto' | 'semi';

export type WeaponId = 'mpt76k' | 'k9';

export type ShopItemId = 'mpt76k' | 'k9' | 'armor' | 'helmet' | 'ammo';

export type ShopCategory = 'all' | 'rifles' | 'pistols' | 'armor' | 'ammo';

export type WeaponState =
  | 'ready'
  | 'firing'
  | 'reloading'
  | 'switching'
  | 'ads'
  | 'disabled';

export type HitZone = 'head' | 'torso' | 'limb';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type BotAIState =
  | 'idle'
  | 'patrol'
  | 'investigate'
  | 'advance'
  | 'take_cover'
  | 'engage'
  | 'reload'
  | 'retreat'
  | 'follow_player'
  | 'defend_zone'
  | 'hold'
  | 'dead';

export type SquadCommandId = 'follow' | 'defend' | 'advance' | 'hold' | 'investigate';

export interface CoverPoint {
  id: string;
  x: number;
  y: number;
  z: number;
  shieldDirX: number; // Direction pointing toward the cover obstacle
  shieldDirZ: number;
  sector: 'A' | 'B' | 'mid';
}

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  category: 'rifle' | 'pistol';
  supportedModes: FireMode[];
  defaultMode: FireMode;
  fireRateRpm: number; // Rounds per minute
  magazineSize: number;
  startingReserveAmmo: number;
  reserveAmmoMax: number;
  reloadTimeSec: number;
  equipTimeSec: number;
  damage: number;
  range: number;
  adsFov: number;
  adsSpreadMultiplier: number;
  adsRecoilMultiplier: number;
  baseSpreadDeg: number;
  walkSpreadDeg: number;
  sprintSpreadDeg: number;
  airSpreadDeg: number;
  crouchSpreadMultiplier: number;
  maxSpreadDeg: number;
  firstShotRecoilMultiplier: number;
  maxRecoilPitchDeg: number;
  maxRecoilYawDeg: number;
  recoilPitchPattern: number[]; // Deterministic degrees per shot index
  recoilYawPattern: number[];   // Deterministic degrees per shot index
  recoilRecoveryRate: number;
  muzzleCheckOffset: number;    // Meters forward to guard close-wall shooting
  viewKickBack: number;
  viewKickUp: number;
  penetrates: boolean;
}

export interface WeaponRuntimeState {
  id: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
  fireMode: FireMode;
}

export interface AABBCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isClimbableRamp?: boolean;
  rampAxis?: 'x' | 'z';
  rampDir?: 1 | -1; // +1 means height increases as axis increases
  blocksBullets?: boolean;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  team: TeamId;
}

export interface GameSettings {
  sensitivity: number;       // 0.25 to 3.0
  touchSensitivity: number;  // 0.4 to 3.0
  masterVolume: number;      // 0 to 1
  muted: boolean;
  graphicsQuality: GraphicsQuality;
  motionEffects: number;     // 0 (off) to 1 (full)
  showTouchControls: 'auto' | 'always' | 'off';
  autoSprintLock: boolean;
  botDifficulty: BotDifficulty;
  botsPerTeam: number;       // 2 (3v3), 3 (4v4), or 4 (5v5 with player)
  roundsToWin: number;       // 3, 5, or 7
  enableSideSwap: boolean;   // Halftime side swap
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerTeam: TeamId;
  victimName: string;
  victimTeam: TeamId;
  weaponName: string;
  headshot: boolean;
  friendlyFire: boolean;
  roundNumber: number;
  timestamp: number;
}

export interface DamageEvent {
  shotId: number;
  attackerId: string;
  attackerName: string;
  attackerTeam: TeamId;
  targetId: string;
  targetName: string;
  targetTeam: TeamId;
  weaponName: string;
  damageApplied: number;
  hitZone: HitZone;
  killed: boolean;
  friendlyFire?: boolean;
}

export interface RadarBlip {
  id: string;
  x: number;
  z: number;
  team: TeamId;
  isPlayer: boolean;
  isDummy: boolean;
  yaw?: number;
}

export interface ScoreboardEntry {
  id: string;
  name: string;
  team: TeamId;
  isPlayer: boolean;
  isBot: boolean;
  alive: boolean;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damageDealt: number;
  score: number;
  money: number;
}

export interface ShopFeedback {
  ok: boolean;
  message: string;
  seq: number;
}

export interface RosterMemberPreview {
  id: string;
  name: string;
  isPlayer: boolean;
  isBot: boolean;
}

export interface MatchSummary {
  winnerTeam: RoundWinner;
  scores: Record<TeamId, number>;
  playerTeam: TeamId;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damageDealt: number;
  accuracyPct: number;
  mvp: ScoreboardEntry | null;
  scoreboard: ScoreboardEntry[];
  roundsPlayed: number;
}

export interface HudSnapshot {
  screen: AppScreen;
  mode: GameMode;
  roundPhase: RoundPhase;
  roundNumber: number;
  roundTimerSec: number;
  maxRoundsToWin: number;
  scores: Record<TeamId, number>;
  aliveCounts: Record<TeamId, number>;
  winnerTeam: RoundWinner | null;
  lastRoundReason: string;
  playerTeam: TeamId;
  defendingTeam: TeamId;
  sideSwapped: boolean;
  enableSideSwap: boolean;
  canBuy: boolean;
  playerMoney: number;
  ownedWeapons: WeaponId[];
  shopFeedback: ShopFeedback | null;
  player: {
    hp: number;
    maxHp: number;
    armor: number;
    hasHelmet: boolean;
    alive: boolean;
    team: TeamId;
    crouching: boolean;
    sprinting: boolean;
    grounded: boolean;
    speed: number;
    adsProgress: number;
    spreadDeg: number;
    kills: number;
    deaths: number;
    assists: number;
    hits: number;
    headshots: number;
    shotsFired: number;
    x: number;
    z: number;
    yaw: number;
  };
  weapon: {
    id: WeaponId;
    name: string;
    category: 'rifle' | 'pistol';
    state: WeaponState;
    magAmmo: number;
    magazineSize: number;
    reserveAmmo: number;
    fireMode: FireMode;
    reloading: boolean;
    reloadProgress: number;
    switching: boolean;
    inspecting: boolean;
    muzzleBlocked: boolean;
  };
  targetsDown: number;
  targetsTotal: number;
  hitMarker: {
    type: 'none' | 'normal' | 'headshot' | 'kill';
    seq: number;
  };
  damageFlash: number; // 0..1
  killFeed: KillFeedEntry[];
  pointerLocked: boolean;
  isTouchDevice: boolean;
  fpsEstimate: number;
  radarBlips: RadarBlip[];
  lowAmmo: boolean;
  statusBanner: string;
  contextLost: boolean;
  botDifficulty: BotDifficulty;
  botsPerTeam: number;
  activeSquadCommand: SquadCommandId;
  squadCallout: string;
  scoreboard: ScoreboardEntry[];
  matchSummary: MatchSummary | null;
  online?: {
    connectionState: string;
    connectionLabel: string;
    connectionDetail: string;
    roomId: string;
    matchId: string | null;
    rttMs: number | null;
    playerCount: number;
  };
}

export interface TouchInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1 (forward positive)
  sprintLock: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  firing: boolean;
  ads: boolean;
  crouching: boolean;
  jumpRequested: boolean;
  reloadRequested: boolean;
  switchWeaponRequested: boolean;
  fireModeToggleRequested: boolean;
  inspectRequested: boolean;
}

export interface EntityHealthState {
  id: string;
  name: string;
  team: TeamId;
  hp: number;
  maxHp: number;
  armor: number;
  hasHelmet?: boolean;
  alive: boolean;
  isDummy: boolean;
  isPlayer: boolean;
}
