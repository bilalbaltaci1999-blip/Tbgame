import * as THREE from 'three';
import { getBotDifficultyProfile, BotDifficultyProfile } from './BotDifficultyConfig';
import { DamageSystem } from './DamageSystem';
import { BuiltMap, resolveSafeSpawnPoint } from './MapBuilder';
import { ProceduralMaterials } from './ProceduralMaterials';
import {
  BotAIState,
  BotDifficulty,
  CoverPoint,
  getOppositeTeam,
  HitZone,
  SquadCommandId,
  TeamId,
  WeaponId,
} from './types';
import { getWeaponDefinition } from './WeaponDefinition';

export interface TargetHitMeta {
  entityId: string;
  hitZone: HitZone;
  isDummy: boolean;
}

export interface BotStateSnapshot {
  id: string;
  name: string;
  team: TeamId;
  state: BotAIState;
  alive: boolean;
  magAmmo: number;
  reserveAmmo: number;
  reloading: boolean;
  hasTarget: boolean;
  hasLastKnown: boolean;
  x: number;
  z: number;
  yaw: number;
}

interface DummyActor {
  id: string;
  name: string;
  group: THREE.Group;
  platePivot: THREE.Group;
  hitboxMeshes: THREE.Object3D[];
  alive: boolean;
  respawnTimer: number;
  basePos: THREE.Vector3;
  yaw: number;
}

interface BotActor {
  id: string;
  name: string;
  team: TeamId;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  hitboxMeshes: THREE.Object3D[];
  position: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  alive: boolean;

  // Tactical AI state machine
  state: BotAIState;
  stateTimer: number;
  assignedCommand: SquadCommandId;
  flankIndex: number;
  waypointIndex: number;
  prevWaypointIndex: number;
  defendAnchor: THREE.Vector3;
  advanceAnchor: THREE.Vector3;
  coverPoint: CoverPoint | null;

  // Perception & memory (fair — no wallhacks)
  perceptionTimer: number;
  visibleTargetId: string | null;
  visibleTargetPos: THREE.Vector3;
  visibleTargetDist: number;
  hasVisibleTarget: boolean;
  lastKnownEnemyPos: THREE.Vector3;
  hasLastKnown: boolean;
  memoryTimer: number;
  lastIntelShareTime: number;

  // Combat & weapon realism (uses real WeaponDefinition values)
  weaponId: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
  reloading: boolean;
  reloadTimer: number;
  reactionTimer: number;
  fireCooldown: number;
  burstShotsLeft: number;
  burstPauseTimer: number;
  shotRecoilKick: number;

  // Movement, stuck recovery & animation
  walkPhase: number;
  strafeSign: number;
  strafeTimer: number;
  stuckTimer: number;
  stuckSidestepTimer: number;
  stuckSidestepSign: number;
  lastProgressPos: THREE.Vector3;
  hitFlinch: number;
  idleScanAngle: number;
  idleScanTimer: number;
}

// Reusable scratch vectors (zero per-frame GC allocations)
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _sepVec = new THREE.Vector3();
const _moveVec = new THREE.Vector3();
const _bestTargetPos = new THREE.Vector3();
const _losRay = new THREE.Raycaster();

const RED_NAMES = ['Kaya', 'Demir', 'Arslan', 'Yıldırım', 'Kartal'];
const BLUE_NAMES = ['Bozkurt', 'Aydın', 'Şahin', 'Çelik', 'Kurt'];

export function getTeamRosterPreview(playerTeam: TeamId, botsPerTeam: number): Record<TeamId, Array<{ id: string; name: string; isPlayer: boolean; isBot: boolean }>> {
  const clamped = Math.max(2, Math.min(4, Math.round(botsPerTeam)));
  const maxTotalPerTeam = clamped + 1; // 3, 4, or 5
  const build = (team: TeamId) => {
    const names = team === 'gunes' ? RED_NAMES : BLUE_NAMES;
    const list: Array<{ id: string; name: string; isPlayer: boolean; isBot: boolean }> = [];
    if (team === playerTeam) {
      list.push({ id: 'player', name: 'Sen', isPlayer: true, isBot: false });
    }
    let idx = 0;
    while (list.length < maxTotalPerTeam) {
      list.push({
        id: `bot_${team}_${idx}`,
        name: names[idx] ?? `${team === 'gunes' ? 'Kırmızı' : 'Mavi'}-${idx + 1}`,
        isPlayer: false,
        isBot: true,
      });
      idx += 1;
    }
    return list;
  };
  return {
    gunes: build('gunes'),
    ay: build('ay'),
  };
}

const COMMAND_CALLOUTS: Record<SquadCommandId, string> = {
  follow: 'Takım: Anlaşıldı, seni takip ediyoruz.',
  defend: 'Takım: Bölge savunmaya alındı.',
  advance: 'Takım: Hedef noktaya ilerleniyor.',
  hold: 'Takım: Mevcut mevzide bekleniyor.',
  investigate: 'Takım: Son düşman konumu araştırılıyor.',
};

const BASE_BOT_HP = 100;
const BASE_BOT_ARMOR = 50;
const MEMORY_DURATION_SEC = 6.0;
const CLOSE_AWARENESS_RADIUS = 3.2;
const CROUCH_VISION_FACTOR = 0.82;
const SEPARATION_RADIUS = 1.65;
const PLAYER_CLEARANCE_RADIUS = 2.15;
const STUCK_CHECK_INTERVAL = 1.05;
const STUCK_MIN_DISTANCE = 0.25;

/**
 * Manages both:
 * 1) Reactive steel firing-range target dummies (Training mode)
 * 2) Composite 3D tactical AI bots with fair perception, real weapon reload,
 *    cover usage, team intel sharing, difficulty scaling, and squad commands.
 */
export class BotManager {
  readonly root = new THREE.Group();
  private dummies: DummyActor[] = [];
  private bots: BotActor[] = [];
  private allHitboxes: THREE.Object3D[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  private readonly damageSystem: DamageSystem;
  private readonly map: BuiltMap;
  private readonly mats: ProceduralMaterials;
  private readonly primaryWeapon = getWeaponDefinition('mpt76k');

  private difficulty: BotDifficulty = 'medium';
  private profile: BotDifficultyProfile = getBotDifficultyProfile('medium');
  private botsPerTeam = 4; // allied bots (player + 4 = 5v5)
  private playerTeam: TeamId = 'gunes';
  private sideSwapped = false;
  private activeSquadCommand: SquadCommandId = 'advance';
  private hasActiveSquadCommand = false;
  private simTime = 0;
  private lastIntelCalloutTime = -10;
  private squadCalloutCallback: ((text: string) => void) | null = null;

  // Shared operator materials (Kırmızı Takım vs Mavi Takım tactical accents)
  private readonly gunesVestMat: THREE.MeshStandardMaterial;
  private readonly gunesAccentMat: THREE.MeshStandardMaterial;
  private readonly ayVestMat: THREE.MeshStandardMaterial;
  private readonly ayAccentMat: THREE.MeshStandardMaterial;
  private readonly uniformDarkMat: THREE.MeshStandardMaterial;
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly visorMat: THREE.MeshStandardMaterial;

  constructor(damageSystem: DamageSystem, map: BuiltMap, mats: ProceduralMaterials) {
    this.damageSystem = damageSystem;
    this.map = map;
    this.mats = mats;

    this.gunesVestMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#4d3d3c', roughness: 0.78, metalness: 0.08 }));
    this.gunesAccentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#dc4a3a', roughness: 0.44, metalness: 0.2 }));
    this.ayVestMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#33404f', roughness: 0.74, metalness: 0.12 }));
    this.ayAccentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#3b8eea', roughness: 0.42, metalness: 0.22 }));
    this.uniformDarkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#272b30', roughness: 0.86, metalness: 0.04 }));
    this.skinMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#c49d7a', roughness: 0.72, metalness: 0.0 }));
    this.visorMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1b222a', roughness: 0.16, metalness: 0.85 }));
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  setDifficulty(difficulty: BotDifficulty): void {
    this.difficulty = difficulty;
    this.profile = getBotDifficultyProfile(difficulty);
  }

  getDifficulty(): BotDifficulty {
    return this.difficulty;
  }

  getBotsPerTeam(): number {
    return this.botsPerTeam;
  }

  getActiveSquadCommand(): SquadCommandId {
    return this.hasActiveSquadCommand ? this.activeSquadCommand : 'advance';
  }

  setSquadCalloutListener(cb: ((text: string) => void) | null): void {
    this.squadCalloutCallback = cb;
  }

  getBotStates(): BotStateSnapshot[] {
    return this.bots.map((b) => ({
      id: b.id,
      name: b.name,
      team: b.team,
      state: b.state,
      alive: b.alive,
      magAmmo: b.magAmmo,
      reserveAmmo: b.reserveAmmo,
      reloading: b.reloading,
      hasTarget: b.hasVisibleTarget,
      hasLastKnown: b.hasLastKnown,
      x: b.position.x,
      z: b.position.z,
      yaw: b.yaw,
    }));
  }

  setupTrainingTargets(): void {
    this.clearAll();
    this.hasActiveSquadCommand = false;
    this.map.rangeTargetPositions.forEach((pos, idx) => {
      const id = `dummy_${idx + 1}`;
      const name = `Hedef ${idx + 1}`;
      this.damageSystem.registerEntity({
        id,
        name,
        team: 'ay',
        hp: 100,
        maxHp: 100,
        armor: 0,
        alive: true,
        isDummy: true,
        isPlayer: false,
      });

      const dummy = this.buildTargetDummy(id, name, pos.x, pos.y, pos.z, pos.yaw);
      this.dummies.push(dummy);
      this.root.add(dummy.group);
      this.allHitboxes.push(...dummy.hitboxMeshes);
    });
  }

  getPlayerTeam(): TeamId {
    return this.playerTeam;
  }

  setSideSwapped(swapped: boolean): void {
    this.sideSwapped = swapped;
  }

  getSpawnBankForTeam(team: TeamId): 'gunes' | 'ay' {
    return this.sideSwapped ? getOppositeTeam(team) : team;
  }

  getBotRoster(): Array<{ id: string; name: string; team: TeamId }> {
    return this.bots.map((b) => ({ id: b.id, name: b.name, team: b.team }));
  }

  setBotWeapon(botId: string, weaponId: WeaponId): void {
    for (const b of this.bots) {
      if (b.id !== botId) continue;
      if (b.weaponId !== weaponId) {
        const wDef = getWeaponDefinition(weaponId);
        b.weaponId = weaponId;
        b.magAmmo = wDef.magazineSize;
        b.reserveAmmo = Math.min(wDef.startingReserveAmmo, wDef.reserveAmmoMax);
        b.reloading = false;
        b.reloadTimer = 0;
      }
      return;
    }
  }

  setBotArmor(botId: string, armor: number): void {
    const e = this.damageSystem.getEntity(botId);
    if (e) {
      this.damageSystem.resetEntity(botId, e.hp, Math.max(0, Math.min(100, armor)), Boolean(e.hasHelmet));
    }
  }

  setBotHelmet(botId: string, hasHelmet: boolean): void {
    this.damageSystem.setHelmet(botId, hasHelmet);
  }

  refillBotAmmo(botId: string): void {
    for (const b of this.bots) {
      if (b.id !== botId) continue;
      const wDef = getWeaponDefinition(b.weaponId);
      b.reserveAmmo = wDef.reserveAmmoMax;
      return;
    }
  }

  getBotNeedsAmmo(botId: string): boolean {
    for (const b of this.bots) {
      if (b.id !== botId) continue;
      const wDef = getWeaponDefinition(b.weaponId);
      return b.reserveAmmo < wDef.reserveAmmoMax;
    }
    return false;
  }

  setupTactical5v5Bots(
    botsPerTeam = this.botsPerTeam,
    difficulty = this.difficulty,
    playerTeam: TeamId = this.playerTeam,
    sideSwapped = false,
  ): void {
    this.clearAll();
    this.setDifficulty(difficulty);
    this.botsPerTeam = Math.max(2, Math.min(4, Math.round(botsPerTeam)));
    this.playerTeam = playerTeam;
    this.sideSwapped = sideSwapped;
    this.hasActiveSquadCommand = false;
    this.activeSquadCommand = 'advance';
    this.simTime = 0;

    const preview = getTeamRosterPreview(this.playerTeam, this.botsPerTeam);
    const wpLen = Math.max(1, this.map.waypoints.length);

    (['gunes', 'ay'] as TeamId[]).forEach((team) => {
      const bank = this.getSpawnBankForTeam(team);
      const botMembers = preview[team].filter((m) => m.isBot);
      const startSpawnIdx = team === this.playerTeam ? 1 : 0; // player uses spawn 0 of their side

      botMembers.forEach((member, idx) => {
        const sp = resolveSafeSpawnPoint(this.map, bank, startSpawnIdx + idx);
        const exitOptions = bank === 'gunes'
          ? [1, 2, 1, 2]
          : [17, 18, 17, 18];
        const wpIdx = Math.max(0, Math.min(wpLen - 1, exitOptions[idx % exitOptions.length] ?? 0));
        this.spawnBot(member.id, member.name, team, sp.x, sp.y, sp.z, sp.yaw, wpIdx, idx);
      });
    });
  }

  /**
   * Issues a squad order to all living allied (Güneş) bots.
   * Bots currently locked in active combat finish reacting sensibly before switching.
   */
  issueSquadCommand(
    cmd: SquadCommandId,
    playerPos: THREE.Vector3,
    playerForward?: THREE.Vector3,
    calloutCb?: (text: string) => void,
  ): void {
    this.activeSquadCommand = cmd;
    this.hasActiveSquadCommand = true;

    // Compute a sensible forward advance anchor (~15m ahead of player, clamped inside map bounds)
    const advX = playerForward
      ? THREE.MathUtils.clamp(playerPos.x + playerForward.x * 16, this.map.bounds.minX + 3, this.map.bounds.maxX - 3)
      : 0;
    const advZ = playerForward
      ? THREE.MathUtils.clamp(playerPos.z + playerForward.z * 16, this.map.bounds.minZ + 3, this.map.bounds.maxZ - 3)
      : -4;

    // Find best known enemy location for 'investigate'
    let sharedThreatX = advX;
    let sharedThreatZ = advZ;
    let hasThreat = false;
    for (const b of this.bots) {
      if (b.alive && b.team === this.playerTeam && (b.hasVisibleTarget || b.hasLastKnown)) {
        const src = b.hasVisibleTarget ? b.visibleTargetPos : b.lastKnownEnemyPos;
        sharedThreatX = src.x;
        sharedThreatZ = src.z;
        hasThreat = true;
        break;
      }
    }

    for (const b of this.bots) {
      if (!b.alive || b.team !== this.playerTeam) continue;
      b.assignedCommand = cmd;
      b.coverPoint = null;

      if (cmd === 'follow') {
        b.state = b.hasVisibleTarget ? 'engage' : b.reloading ? 'reload' : 'follow_player';
      } else if (cmd === 'defend') {
        const angle = (b.flankIndex / Math.max(1, this.botsPerTeam)) * Math.PI * 2;
        b.defendAnchor.set(
          THREE.MathUtils.clamp(playerPos.x + Math.cos(angle) * 3.8, this.map.bounds.minX + 2.5, this.map.bounds.maxX - 2.5),
          playerPos.y,
          THREE.MathUtils.clamp(playerPos.z + Math.sin(angle) * 3.8, this.map.bounds.minZ + 2.5, this.map.bounds.maxZ - 2.5),
        );
        b.state = b.hasVisibleTarget ? 'engage' : b.reloading ? 'reload' : 'defend_zone';
      } else if (cmd === 'advance') {
        const lateral = (b.flankIndex - (this.botsPerTeam - 1) * 0.5) * 3.4;
        b.advanceAnchor.set(
          THREE.MathUtils.clamp(advX + lateral, this.map.bounds.minX + 3, this.map.bounds.maxX - 3),
          0,
          THREE.MathUtils.clamp(advZ, this.map.bounds.minZ + 3, this.map.bounds.maxZ - 3),
        );
        b.state = b.hasVisibleTarget ? 'engage' : b.reloading ? 'reload' : 'advance';
      } else if (cmd === 'hold') {
        b.defendAnchor.copy(b.position);
        b.state = b.hasVisibleTarget ? 'engage' : b.reloading ? 'reload' : 'hold';
      } else if (cmd === 'investigate') {
        b.lastKnownEnemyPos.set(sharedThreatX, 0, sharedThreatZ);
        b.hasLastKnown = true;
        b.memoryTimer = hasThreat ? MEMORY_DURATION_SEC + 2.5 : 5.0;
        b.state = b.hasVisibleTarget ? 'engage' : b.reloading ? 'reload' : 'investigate';
      }
      b.stateTimer = 0;
    }

    const msg = COMMAND_CALLOUTS[cmd];
    if (calloutCb) calloutCb(msg);
    else this.squadCalloutCallback?.(msg);
  }

  /**
   * Broadcasts an acoustic cue (gunshot or sprint footsteps).
   * Only enemy bots within hearing range react — no wallhack coordinates when silent.
   */
  notifySoundEvent(pos: THREE.Vector3, emitterTeam: TeamId, baseRadius: number): void {
    const hearRange = baseRadius * this.profile.soundHearRange;
    const hearRangeSq = hearRange * hearRange;

    for (const b of this.bots) {
      if (!b.alive || b.team === emitterTeam) continue;
      if (b.hasVisibleTarget || b.state === 'engage' || b.state === 'retreat') continue;

      const dx = pos.x - b.position.x;
      const dz = pos.z - b.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > hearRangeSq) continue;

      // Update last known sound position
      b.lastKnownEnemyPos.set(pos.x, pos.y, pos.z);
      b.hasLastKnown = true;
      b.memoryTimer = 5.2;

      if (b.state !== 'reload' && b.state !== 'take_cover') {
        b.state = 'investigate';
        b.stateTimer = 0;
      }
    }
  }

  /**
   * Triggers visual flinch and tactical survival check when a bot takes damage.
   * Does not reveal exact hidden attacker coordinates through walls.
   */
  onEntityDamaged(entityId: string): void {
    for (const b of this.bots) {
      if (b.id !== entityId || !b.alive) continue;
      b.hitFlinch = 1.0;

      const entity = this.damageSystem.getEntity(b.id);
      const hp = entity?.hp ?? BASE_BOT_HP;
      if (!b.hasVisibleTarget && hp <= this.profile.retreatHpThreshold) {
        const cover = this.findBestCoverPoint(b, b.hasLastKnown ? b.lastKnownEnemyPos : null);
        if (cover) {
          b.coverPoint = cover;
          b.state = 'retreat';
          b.stateTimer = 0;
        }
      } else if (!b.hasVisibleTarget && b.state === 'idle') {
        b.idleScanTimer = 0.05;
      }
      return;
    }
  }

  private spawnBot(
    id: string,
    name: string,
    team: TeamId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    waypointIdx: number,
    flankIndex: number,
  ): void {
    this.damageSystem.registerEntity({
      id,
      name,
      team,
      hp: BASE_BOT_HP,
      maxHp: BASE_BOT_HP,
      armor: BASE_BOT_ARMOR,
      alive: true,
      isDummy: false,
      isPlayer: false,
    });

    const bot = this.buildBotActor(id, name, team, x, y, z, yaw, waypointIdx, flankIndex);
    this.bots.push(bot);
    this.root.add(bot.group);
    this.allHitboxes.push(...bot.hitboxMeshes);
  }

  private buildTargetDummy(id: string, name: string, x: number, y: number, z: number, yaw: number): DummyActor {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = yaw;

    // Grounded contact shadow
    const shadow = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.1, 0.7)), this.mats.contactShadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    group.add(shadow);

    // Steel base stand
    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.9, 0.08, 0.56)), this.mats.targetFrame);
    base.position.y = 0.04;
    base.castShadow = true;
    group.add(base);

    // Hinge pivot at base so the steel silhouette snaps flat when destroyed
    const platePivot = new THREE.Group();
    platePivot.position.y = 0.08;
    group.add(platePivot);

    const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 8)), this.mats.targetFrame);
    pole.position.y = 0.42;
    platePivot.add(pole);

    // Torso steel silhouette
    const torso = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 0.78, 0.07)), this.mats.targetSteel);
    torso.position.y = 1.1;
    torso.castShadow = true;
    torso.userData.hitMeta = { entityId: id, hitZone: 'torso', isDummy: true } as TargetHitMeta;
    platePivot.add(torso);

    // Center bullseye plate
    const bull = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 14)), this.mats.targetBullseye);
    bull.rotation.x = Math.PI / 2;
    bull.position.set(0, 1.14, 0.01);
    bull.userData.hitMeta = { entityId: id, hitZone: 'torso', isDummy: true } as TargetHitMeta;
    platePivot.add(bull);

    // Head steel disc
    const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.3, 0.07)), this.mats.targetBullseye);
    head.position.y = 1.66;
    head.castShadow = true;
    head.userData.hitMeta = { entityId: id, hitZone: 'head', isDummy: true } as TargetHitMeta;
    platePivot.add(head);

    return {
      id,
      name,
      group,
      platePivot,
      hitboxMeshes: [torso, bull, head],
      alive: true,
      respawnTimer: 0,
      basePos: new THREE.Vector3(x, y, z),
      yaw,
    };
  }

  private buildBotActor(
    id: string,
    name: string,
    team: TeamId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    waypointIdx: number,
    flankIndex: number,
  ): BotActor {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = yaw;

    // Grounded soft contact shadow
    const shadow = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.05, 1.05)), this.mats.contactShadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    group.add(shadow);

    const bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    const vestMat = team === 'gunes' ? this.gunesVestMat : this.ayVestMat;
    const accentMat = team === 'gunes' ? this.gunesAccentMat : this.ayAccentMat;

    // 1-2. Legs (hitbox = limb)
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.2, 0.78, 0.22));
    const legL = new THREE.Mesh(legGeo, this.uniformDarkMat);
    legL.position.set(-0.14, 0.39, 0);
    legL.castShadow = true;
    legL.userData.hitMeta = { entityId: id, hitZone: 'limb', isDummy: false } as TargetHitMeta;

    const legR = new THREE.Mesh(legGeo, this.uniformDarkMat);
    legR.position.set(0.14, 0.39, 0);
    legR.castShadow = true;
    legR.userData.hitMeta = { entityId: id, hitZone: 'limb', isDummy: false } as TargetHitMeta;

    // 3. Tactical plate carrier torso (hitbox = torso)
    const torso = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, 0.64, 0.28)), vestMat);
    torso.position.set(0, 1.08, 0);
    torso.castShadow = true;
    torso.userData.hitMeta = { entityId: id, hitZone: 'torso', isDummy: false } as TargetHitMeta;

    // 4. Team shoulder identification strip
    const band = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.52, 0.1, 0.3)), accentMat);
    band.position.set(0, 1.24, 0);
    bodyGroup.add(band);

    // 5-6. Arms
    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.52, 0.16));
    const armL = new THREE.Mesh(armGeo, this.uniformDarkMat);
    armL.position.set(-0.31, 1.06, -0.06);
    armL.rotation.x = 0.55;
    armL.userData.hitMeta = { entityId: id, hitZone: 'limb', isDummy: false } as TargetHitMeta;

    const armR = new THREE.Mesh(armGeo, this.uniformDarkMat);
    armR.position.set(0.31, 1.06, -0.08);
    armR.rotation.x = 0.72;
    armR.userData.hitMeta = { entityId: id, hitZone: 'limb', isDummy: false } as TargetHitMeta;

    // 7. Held tactical rifle silhouette
    const rifle = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.08, 0.68)), this.mats.weaponGunmetal);
    rifle.position.set(0.24, 1.12, -0.36);

    // 8. Head & Ballistic helmet (hitbox = head)
    const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.26, 0.28, 0.26)), this.skinMat);
    head.position.set(0, 1.56, 0);
    head.castShadow = true;
    head.userData.hitMeta = { entityId: id, hitZone: 'head', isDummy: false } as TargetHitMeta;

    const helmet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.31, 0.16, 0.31)), vestMat);
    helmet.position.set(0, 1.66, 0);
    helmet.userData.hitMeta = { entityId: id, hitZone: 'head', isDummy: false } as TargetHitMeta;

    const visor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.25, 0.08, 0.06)), this.visorMat);
    visor.position.set(0, 1.57, -0.13);

    const teamPatch = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.04, 0.04)), accentMat);
    teamPatch.position.set(0, 1.72, -0.15);

    bodyGroup.add(legL, legR, torso, armL, armR, rifle, head, helmet, visor, teamPatch);

    return {
      id,
      name,
      team,
      group,
      bodyGroup,
      legL,
      legR,
      hitboxMeshes: [legL, legR, torso, armL, armR, head, helmet],
      position: new THREE.Vector3(x, y, z),
      yaw,
      targetYaw: yaw,
      alive: true,

      state: 'patrol',
      stateTimer: 0,
      assignedCommand: 'advance',
      flankIndex,
      waypointIndex: Math.max(0, Math.min(this.map.waypoints.length - 1, waypointIdx)),
      prevWaypointIndex: -1,
      defendAnchor: new THREE.Vector3(x, y, z),
      advanceAnchor: new THREE.Vector3(0, 0, team === 'gunes' ? -4 : 4),
      coverPoint: null,

      // Stagger perception checks so bots don't all raycast on the same frame
      perceptionTimer: (flankIndex * 0.047) % Math.max(0.08, this.profile.perceptionIntervalSec),
      visibleTargetId: null,
      visibleTargetPos: new THREE.Vector3(),
      visibleTargetDist: 999,
      hasVisibleTarget: false,
      lastKnownEnemyPos: new THREE.Vector3(),
      hasLastKnown: false,
      memoryTimer: 0,
      lastIntelShareTime: -10,

      weaponId: 'mpt76k',
      magAmmo: this.primaryWeapon.magazineSize,
      reserveAmmo: Math.min(this.primaryWeapon.startingReserveAmmo, this.primaryWeapon.reserveAmmoMax),
      reloading: false,
      reloadTimer: 0,
      reactionTimer: this.profile.reactionTimeSec,
      fireCooldown: 0.15,
      burstShotsLeft: 0,
      burstPauseTimer: 0,
      shotRecoilKick: 0,

      walkPhase: Math.random() * Math.PI * 2,
      strafeSign: flankIndex % 2 === 0 ? 1 : -1,
      strafeTimer: 1.4 + Math.random() * 1.6,
      stuckTimer: 0,
      stuckSidestepTimer: 0,
      stuckSidestepSign: 1,
      lastProgressPos: new THREE.Vector3(x, y, z),
      hitFlinch: 0,
      idleScanAngle: yaw,
      idleScanTimer: 1.5,
    };
  }

  getHitboxes(): THREE.Object3D[] {
    return this.allHitboxes;
  }

  getTargetsSummary(): { down: number; total: number } {
    if (this.dummies.length === 0) return { down: 0, total: 0 };
    let down = 0;
    for (const d of this.dummies) if (!d.alive) down++;
    return { down, total: this.dummies.length };
  }

  getAliveCounts(playerAlive: boolean, playerTeam: TeamId): Record<TeamId, number> {
    const counts: Record<TeamId, number> = { gunes: 0, ay: 0 };
    if (playerAlive) counts[playerTeam] += 1;
    for (const b of this.bots) {
      if (b.alive) counts[b.team] += 1;
    }
    return counts;
  }

  getRadarBlips(): Array<{ id: string; x: number; z: number; team: TeamId; isDummy: boolean }> {
    const out: Array<{ id: string; x: number; z: number; team: TeamId; isDummy: boolean }> = [];
    for (const d of this.dummies) {
      if (!d.alive) continue;
      out.push({ id: d.id, x: d.basePos.x, z: d.basePos.z, team: 'ay', isDummy: true });
    }
    for (const b of this.bots) {
      if (!b.alive) continue;
      out.push({ id: b.id, x: b.position.x, z: b.position.z, team: b.team, isDummy: false });
    }
    return out;
  }

  onEntityDied(entityId: string): void {
    for (const d of this.dummies) {
      if (d.id === entityId && d.alive) {
        d.alive = false;
        d.respawnTimer = 4.0;
        return;
      }
    }
    for (const b of this.bots) {
      if (b.id === entityId && b.alive) {
        b.alive = false;
        b.state = 'dead';
        b.hasVisibleTarget = false;
        b.visibleTargetId = null;
        b.reloading = false;
        return;
      }
    }
  }

  resetForRound(getHasHelmet?: (botId: string) => boolean): void {
    for (const d of this.dummies) {
      d.alive = true;
      d.respawnTimer = 0;
      d.platePivot.rotation.x = 0;
      this.damageSystem.resetEntity(d.id, 100, 0, false);
    }

    this.hasActiveSquadCommand = false;
    this.activeSquadCommand = 'advance';

    let gunesIdx = this.playerTeam === 'gunes' ? 1 : 0;
    let ayIdx = this.playerTeam === 'ay' ? 1 : 0;
    const wpLen = Math.max(1, this.map.waypoints.length);

    for (const b of this.bots) {
      const bank = this.getSpawnBankForTeam(b.team);
      const slot = b.team === 'gunes' ? gunesIdx++ : ayIdx++;
      const sp = resolveSafeSpawnPoint(this.map, bank, slot);

      b.alive = true;
      b.state = 'patrol';
      b.stateTimer = 0;
      b.assignedCommand = 'advance';
      b.position.set(sp.x, sp.y, sp.z);
      b.lastProgressPos.copy(b.position);
      b.defendAnchor.copy(b.position);
      b.coverPoint = null;
      b.yaw = sp.yaw;
      b.targetYaw = sp.yaw;

      b.hasVisibleTarget = false;
      b.visibleTargetId = null;
      b.hasLastKnown = false;
      b.memoryTimer = 0;
      b.perceptionTimer = (b.flankIndex * 0.047) % Math.max(0.08, this.profile.perceptionIntervalSec);

      const wDef = getWeaponDefinition(b.weaponId);
      b.magAmmo = wDef.magazineSize;
      b.reserveAmmo = Math.min(wDef.startingReserveAmmo, wDef.reserveAmmoMax);
      b.reloading = false;
      b.reloadTimer = 0;
      b.reactionTimer = this.profile.reactionTimeSec;
      b.fireCooldown = 0.25;
      b.burstShotsLeft = 0;
      b.burstPauseTimer = 0;
      b.shotRecoilKick = 0;
      b.hitFlinch = 0;
      b.stuckTimer = 0;
      b.stuckSidestepTimer = 0;

      const exitOptions = bank === 'gunes' ? [1, 2, 1, 2] : [17, 18, 17, 18];
      b.waypointIndex = Math.max(0, Math.min(wpLen - 1, exitOptions[b.flankIndex % exitOptions.length] ?? 0));
      b.prevWaypointIndex = -1;

      b.group.position.copy(b.position);
      b.group.rotation.y = b.yaw;
      b.bodyGroup.rotation.set(0, 0, 0);
      b.bodyGroup.position.set(0, 0, 0);
      b.legL.rotation.x = 0;
      b.legR.rotation.x = 0;

      const keepHelmet = getHasHelmet ? getHasHelmet(b.id) : Boolean(this.damageSystem.getEntity(b.id)?.hasHelmet);
      this.damageSystem.resetEntity(b.id, BASE_BOT_HP, BASE_BOT_ARMOR, keepHelmet);
    }
  }

  update(
    dt: number,
    canCombatAct: boolean,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    playerTeam: TeamId,
    nextShotId: () => number,
    onBotShotSound: (origin: THREE.Vector3) => void,
    onBotTracer: (from: THREE.Vector3, to: THREE.Vector3) => void,
    playerCrouching = false,
  ): void {
    this.simTime += dt;

    // 1. Reactive steel target dummies (auto-reset after 4s in training)
    for (const d of this.dummies) {
      const targetRot = d.alive ? 0 : -Math.PI * 0.48;
      d.platePivot.rotation.x = THREE.MathUtils.damp(d.platePivot.rotation.x, targetRot, 12, dt);
      if (!d.alive) {
        d.respawnTimer -= dt;
        if (d.respawnTimer <= 0) {
          d.alive = true;
          this.damageSystem.resetEntity(d.id, 100, 0);
        }
      }
    }

    // 2. Tactical AI bots
    const halfFovCos = Math.cos(THREE.MathUtils.degToRad(this.profile.fovDeg * 0.5));

    for (const b of this.bots) {
      if (!b.alive) {
        b.state = 'dead';
        b.bodyGroup.rotation.x = THREE.MathUtils.damp(b.bodyGroup.rotation.x, -Math.PI * 0.48, 8, dt);
        b.bodyGroup.position.y = THREE.MathUtils.damp(b.bodyGroup.position.y, 0.14, 8, dt);
        b.legL.rotation.x = THREE.MathUtils.damp(b.legL.rotation.x, 0, 8, dt);
        b.legR.rotation.x = THREE.MathUtils.damp(b.legR.rotation.x, 0, 8, dt);
        continue;
      }

      if (!canCombatAct) {
        b.legL.rotation.x = THREE.MathUtils.damp(b.legL.rotation.x, 0, 10, dt);
        b.legR.rotation.x = THREE.MathUtils.damp(b.legR.rotation.x, 0, 10, dt);
        continue;
      }

      b.stateTimer += dt;
      b.fireCooldown = Math.max(0, b.fireCooldown - dt);
      b.burstPauseTimer = Math.max(0, b.burstPauseTimer - dt);
      b.shotRecoilKick = THREE.MathUtils.damp(b.shotRecoilKick, 0, 14, dt);
      b.hitFlinch = THREE.MathUtils.damp(b.hitFlinch, 0, 11, dt);
      b.stuckSidestepTimer = Math.max(0, b.stuckSidestepTimer - dt);

      b.strafeTimer -= dt;
      if (b.strafeTimer <= 0) {
        b.strafeSign *= -1;
        b.strafeTimer = 1.2 + Math.random() * 1.6;
      }

      // Tick reload timer (bots strictly consume finite reserveAmmo when reloading)
      if (b.reloading) {
        b.reloadTimer -= dt;
        if (b.reloadTimer <= 0) {
          b.reloading = false;
          const wDef = getWeaponDefinition(b.weaponId);
          const needed = Math.max(0, wDef.magazineSize - b.magAmmo);
          const transferred = Math.min(needed, b.reserveAmmo);
          b.magAmmo += transferred;
          b.reserveAmmo -= transferred;
          b.burstShotsLeft = 0;
          b.burstPauseTimer = 0.08;
        }
      }

      // Decay short-term enemy location memory
      if (b.hasLastKnown && !b.hasVisibleTarget) {
        b.memoryTimer -= dt;
        if (b.memoryTimer <= 0) {
          b.hasLastKnown = false;
        }
      }

      // Throttled fair perception check (vision range + FOV cone + wall raycast)
      b.perceptionTimer -= dt;
      if (b.perceptionTimer <= 0) {
        b.perceptionTimer = this.profile.perceptionIntervalSec * (0.9 + Math.random() * 0.2);
        this.updatePerception(b, playerPos, playerAlive, playerTeam, playerCrouching, halfFovCos);
      }

      // Choose single active state (no conflicting states)
      const moved = this.updateBotStateAndAction(
        b,
        dt,
        playerPos,
        playerAlive,
        playerTeam,
        nextShotId,
        onBotShotSound,
        onBotTracer,
      );

      // Update stuck detection while moving
      if (moved) {
        b.stuckTimer += dt;
        if (b.stuckTimer >= STUCK_CHECK_INTERVAL) {
          const disp = Math.hypot(b.position.x - b.lastProgressPos.x, b.position.z - b.lastProgressPos.z);
          if (disp < STUCK_MIN_DISTANCE) {
            b.stuckSidestepTimer = 0.65;
            b.stuckSidestepSign = Math.random() > 0.5 ? 1 : -1;
            b.coverPoint = null;
            if (b.state === 'patrol' && this.map.waypoints.length > 1) {
              this.advanceWaypoint(b, true);
            }
          }
          b.lastProgressPos.copy(b.position);
          b.stuckTimer = 0;
        }
      } else {
        b.stuckTimer = 0;
        b.lastProgressPos.copy(b.position);
      }

      // Smooth yaw rotation
      let diff = b.targetYaw - b.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnRate = b.hasVisibleTarget ? 9.5 : 6.2;
      b.yaw += diff * Math.min(1, dt * turnRate);

      // Procedural leg swing, hit flinch, reload tilt, and recoil pitch
      const legSwing = moved ? Math.sin(b.walkPhase) * 0.45 : 0;
      b.legL.rotation.x = THREE.MathUtils.damp(b.legL.rotation.x, legSwing, 12, dt);
      b.legR.rotation.x = THREE.MathUtils.damp(b.legR.rotation.x, -legSwing, 12, dt);

      const reloadTilt = b.reloading ? 0.24 : 0;
      const bodyPitch = reloadTilt - b.shotRecoilKick * 0.08 - b.hitFlinch * 0.16;
      const bodyRoll = b.hitFlinch * 0.08 * b.strafeSign;
      b.bodyGroup.rotation.x = THREE.MathUtils.damp(b.bodyGroup.rotation.x, bodyPitch, 14, dt);
      b.bodyGroup.rotation.z = THREE.MathUtils.damp(b.bodyGroup.rotation.z, bodyRoll, 14, dt);

      b.group.position.copy(b.position);
      b.group.rotation.y = b.yaw;
    }
  }

  private updatePerception(
    b: BotActor,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    playerTeam: TeamId,
    playerCrouching: boolean,
    halfFovCos: number,
  ): void {
    const hadTarget = b.hasVisibleTarget;
    let bestTargetId: string | null = null;
    let bestDist = this.profile.visionRange;
    let found = false;

    const fwdX = -Math.sin(b.yaw);
    const fwdZ = -Math.cos(b.yaw);
    _tmpVecA.set(b.position.x, b.position.y + 1.48, b.position.z);

    // Check player if hostile
    if (playerAlive && playerTeam !== b.team) {
      const effectiveRange = playerCrouching
        ? this.profile.visionRange * CROUCH_VISION_FACTOR
        : this.profile.visionRange;
      _tmpVecB.set(playerPos.x, playerPos.y + (playerCrouching ? 0.98 : 1.28), playerPos.z);
      const dist = _tmpVecA.distanceTo(_tmpVecB);
      if (dist < Math.min(bestDist, effectiveRange)) {
        const horizLen = Math.hypot(_tmpVecB.x - _tmpVecA.x, _tmpVecB.z - _tmpVecA.z) || 1;
        const dot = ((_tmpVecB.x - _tmpVecA.x) * fwdX + (_tmpVecB.z - _tmpVecA.z) * fwdZ) / horizLen;
        const inFov = dot >= halfFovCos || dist <= CLOSE_AWARENESS_RADIUS;
        if (inFov && this.hasLineOfSight(_tmpVecA, _tmpVecB, dist)) {
          bestDist = dist;
          bestTargetId = 'player';
          found = true;
          _bestTargetPos.copy(_tmpVecB);
        }
      }
    }

    // Check hostile bots
    for (const other of this.bots) {
      if (!other.alive || other.team === b.team) continue;
      _tmpVecB.set(other.position.x, other.position.y + 1.22, other.position.z);
      const dist = _tmpVecA.distanceTo(_tmpVecB);
      if (dist >= bestDist) continue;
      const horizLen = Math.hypot(_tmpVecB.x - _tmpVecA.x, _tmpVecB.z - _tmpVecA.z) || 1;
      const dot = ((_tmpVecB.x - _tmpVecA.x) * fwdX + (_tmpVecB.z - _tmpVecA.z) * fwdZ) / horizLen;
      const inFov = dot >= halfFovCos || dist <= CLOSE_AWARENESS_RADIUS;
      if (inFov && this.hasLineOfSight(_tmpVecA, _tmpVecB, dist)) {
        bestDist = dist;
        bestTargetId = other.id;
        found = true;
        _bestTargetPos.copy(_tmpVecB);
      }
    }

    if (found && bestTargetId) {
      b.hasVisibleTarget = true;
      b.visibleTargetId = bestTargetId;
      b.visibleTargetPos.copy(_bestTargetPos);
      b.visibleTargetDist = bestDist;
      b.lastKnownEnemyPos.copy(_bestTargetPos);
      b.hasLastKnown = true;
      b.memoryTimer = MEMORY_DURATION_SEC;

      if (!hadTarget) {
        // Human-like reaction delay before first shot
        b.reactionTimer = this.profile.reactionTimeSec * (0.85 + Math.random() * 0.3);
        b.burstShotsLeft = 0;
        // Share limited intel with nearby same-team bots
        this.shareIntelWithAllies(b, _bestTargetPos);
      }
    } else {
      b.hasVisibleTarget = false;
      b.visibleTargetId = null;
    }
  }

  private shareIntelWithAllies(spotter: BotActor, enemyPos: THREE.Vector3): void {
    if (this.simTime - spotter.lastIntelShareTime < 2.2) return;
    spotter.lastIntelShareTime = this.simTime;
    const shareR2 = this.profile.intelShareRadius * this.profile.intelShareRadius;

    let alertedAny = false;
    for (const ally of this.bots) {
      if (!ally.alive || ally.id === spotter.id || ally.team !== spotter.team) continue;
      if (ally.hasVisibleTarget) continue;
      const dx = ally.position.x - spotter.position.x;
      const dz = ally.position.z - spotter.position.z;
      if (dx * dx + dz * dz <= shareR2) {
        ally.lastKnownEnemyPos.copy(enemyPos);
        ally.hasLastKnown = true;
        ally.memoryTimer = 5.0;
        alertedAny = true;
        if (ally.state === 'patrol' || ally.state === 'idle') {
          ally.state = 'investigate';
          ally.stateTimer = 0;
        }
      }
    }

    if (alertedAny && spotter.team === this.playerTeam && this.simTime - this.lastIntelCalloutTime > 6.5) {
      this.lastIntelCalloutTime = this.simTime;
      this.squadCalloutCallback?.(`${spotter.name}: Düşman görüldü!`);
    }
  }

  private updateBotStateAndAction(
    b: BotActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    playerTeam: TeamId,
    nextShotId: () => number,
    onBotShotSound: (origin: THREE.Vector3) => void,
    onBotTracer: (from: THREE.Vector3, to: THREE.Vector3) => void,
  ): boolean {
    const entity = this.damageSystem.getEntity(b.id);
    const hp = entity?.hp ?? BASE_BOT_HP;
    const isAlly = b.team === playerTeam;

    // 1. Reloading takes priority over firing; move to cover if threatened
    if (b.reloading) {
      b.state = 'reload';
      if (!b.coverPoint) {
        b.coverPoint = this.findBestCoverPoint(b, b.hasLastKnown ? b.lastKnownEnemyPos : null);
      }
      if (b.coverPoint) {
        return this.steerToward(b, b.coverPoint.x, b.coverPoint.z, this.profile.moveSpeed * 0.95, dt, playerPos, playerAlive, isAlly);
      }
      return false;
    }

    // 2. Empty magazine triggers real reload only if finite reserveAmmo remains
    if (b.magAmmo <= 0) {
      if (b.reserveAmmo > 0) {
        this.startReload(b);
        return false;
      }
      // Out of all ammo — seek cover rather than firing or reloading infinitely
      if (!b.coverPoint) {
        b.coverPoint = this.findBestCoverPoint(b, b.hasLastKnown ? b.lastKnownEnemyPos : null);
      }
      if (b.coverPoint) {
        b.state = 'take_cover';
        const distToCover = Math.hypot(b.coverPoint.x - b.position.x, b.coverPoint.z - b.position.z);
        if (distToCover > 1.2) {
          return this.steerToward(b, b.coverPoint.x, b.coverPoint.z, this.profile.moveSpeed * 0.9, dt, playerPos, playerAlive, isAlly);
        }
      }
      return this.performIdleScan(b, dt);
    }

    // 3. Low HP retreat/cover decision
    if (b.hasVisibleTarget && hp <= this.profile.retreatHpThreshold && Math.random() < this.profile.coverChance * dt * 2.2) {
      const cover = this.findBestCoverPoint(b, b.visibleTargetPos);
      if (cover) {
        b.coverPoint = cover;
        b.state = 'retreat';
        b.stateTimer = 0;
      }
    }

    // If retreating to cover, finish reaching cover before re-engaging (unless enemy is right on top of bot)
    if (b.state === 'retreat' && b.coverPoint) {
      const distToCover = Math.hypot(b.coverPoint.x - b.position.x, b.coverPoint.z - b.position.z);
      if (distToCover > 1.2 && b.stateTimer < 3.6 && (!b.hasVisibleTarget || b.visibleTargetDist > 6.5)) {
        if (b.hasVisibleTarget) {
          b.targetYaw = Math.atan2(-(b.visibleTargetPos.x - b.position.x), -(b.visibleTargetPos.z - b.position.z));
        }
        return this.steerToward(b, b.coverPoint.x, b.coverPoint.z, this.profile.moveSpeed * 1.05, dt, playerPos, playerAlive, isAlly);
      }
      b.coverPoint = null;
      if (b.magAmmo < 10 && b.reserveAmmo > 0) {
        this.startReload(b);
        return false;
      }
    }

    // 4. Active visible enemy combat
    if (b.hasVisibleTarget && b.visibleTargetId) {
      b.state = 'engage';
      const dx = b.visibleTargetPos.x - b.position.x;
      const dz = b.visibleTargetPos.z - b.position.z;
      b.targetYaw = Math.atan2(-dx, -dz);

      // Tactical strafing at mid/long range while engaging
      let moved = false;
      if (b.visibleTargetDist > 8.5) {
        const sx = Math.cos(b.yaw) * b.strafeSign * this.profile.strafeSpeed;
        const sz = -Math.sin(b.yaw) * b.strafeSign * this.profile.strafeSpeed;
        this.moveWithSteering(b, sx * dt, sz * dt, playerPos, playerAlive, isAlly);
        b.walkPhase += dt * 5.8;
        moved = true;
      }

      // Reaction delay before opening fire
      if (b.reactionTimer > 0) {
        b.reactionTimer -= dt;
        return moved;
      }

      // Burst firing discipline
      if (b.burstPauseTimer <= 0 && b.fireCooldown <= 0) {
        if (b.burstShotsLeft <= 0) {
          const span = Math.max(0, this.profile.burstLengthMax - this.profile.burstLengthMin);
          b.burstShotsLeft = this.profile.burstLengthMin + Math.floor(Math.random() * (span + 1));
        }

        this.fireBotShot(b, nextShotId, onBotShotSound, onBotTracer);
        b.burstShotsLeft -= 1;
        b.fireCooldown = 0.115; // realistic ~520-600 RPM burst cadence
        if (b.burstShotsLeft <= 0) {
          b.burstPauseTimer = this.profile.burstPauseSec * (0.85 + Math.random() * 0.35);
        }
      }
      return moved;
    }

    // 5. Partial mag reload safely when out of combat (only with reserve ammo)
    if (b.magAmmo <= 8 && !b.hasVisibleTarget && b.reserveAmmo > 0) {
      this.startReload(b);
      return false;
    }

    // 6. Allied squad command overrides (when player issued an active command)
    if (isAlly && this.hasActiveSquadCommand) {
      const cmd = b.assignedCommand;
      if (cmd === 'follow' && playerAlive) {
        b.state = 'follow_player';
        const angle = (b.flankIndex * 1.1 - 1.1) + Math.PI * 0.85;
        const offX = Math.sin(angle) * 3.1;
        const offZ = Math.cos(angle) * 3.1;
        const tx = THREE.MathUtils.clamp(playerPos.x + offX, this.map.bounds.minX + 2, this.map.bounds.maxX - 2);
        const tz = THREE.MathUtils.clamp(playerPos.z + offZ, this.map.bounds.minZ + 2, this.map.bounds.maxZ - 2);
        const dist = Math.hypot(tx - b.position.x, tz - b.position.z);
        if (dist > 1.8) {
          return this.steerToward(b, tx, tz, this.profile.moveSpeed * 1.05, dt, playerPos, playerAlive, true);
        }
        return this.performIdleScan(b, dt);
      }

      if (cmd === 'defend') {
        b.state = 'defend_zone';
        const dist = Math.hypot(b.defendAnchor.x - b.position.x, b.defendAnchor.z - b.position.z);
        if (dist > 1.4) {
          return this.steerToward(b, b.defendAnchor.x, b.defendAnchor.z, this.profile.moveSpeed, dt, playerPos, playerAlive, true);
        }
        return this.performIdleScan(b, dt);
      }

      if (cmd === 'hold') {
        b.state = 'hold';
        const dist = Math.hypot(b.defendAnchor.x - b.position.x, b.defendAnchor.z - b.position.z);
        if (dist > 1.2) {
          return this.steerToward(b, b.defendAnchor.x, b.defendAnchor.z, this.profile.moveSpeed * 0.85, dt, playerPos, playerAlive, true);
        }
        return this.performIdleScan(b, dt);
      }

      if (cmd === 'advance') {
        b.state = 'advance';
        const dist = Math.hypot(b.advanceAnchor.x - b.position.x, b.advanceAnchor.z - b.position.z);
        if (dist > 2.2) {
          return this.steerToward(b, b.advanceAnchor.x, b.advanceAnchor.z, this.profile.moveSpeed, dt, playerPos, playerAlive, true);
        }
        // Reached target — take local cover/scan
        return this.performIdleScan(b, dt);
      }
    }

    // 7. Investigate last known enemy / sound position
    if (b.hasLastKnown) {
      b.state = 'investigate';
      const dist = Math.hypot(b.lastKnownEnemyPos.x - b.position.x, b.lastKnownEnemyPos.z - b.position.z);
      if (dist > 2.2) {
        return this.steerToward(b, b.lastKnownEnemyPos.x, b.lastKnownEnemyPos.z, this.profile.moveSpeed * 0.94, dt, playerPos, playerAlive, isAlly);
      }
      // Arrived at last known point — sweep angles before resuming patrol
      b.memoryTimer -= dt * 1.6;
      return this.performIdleScan(b, dt);
    }

    // 8. Cover hold briefly when hurt and not seeing an enemy
    if (b.state === 'take_cover' && b.coverPoint && b.stateTimer < 2.2) {
      const dist = Math.hypot(b.coverPoint.x - b.position.x, b.coverPoint.z - b.position.z);
      if (dist > 1.1) {
        return this.steerToward(b, b.coverPoint.x, b.coverPoint.z, this.profile.moveSpeed * 0.95, dt, playerPos, playerAlive, isAlly);
      }
      return this.performIdleScan(b, dt);
    }

    // 9. Default tactical waypoint patrol
    if (this.map.waypoints.length === 0) {
      b.state = 'idle';
      return this.performIdleScan(b, dt);
    }

    b.state = 'patrol';
    const wp = this.map.waypoints[b.waypointIndex];
    const dist = Math.hypot(wp.x - b.position.x, wp.z - b.position.z);
    if (dist < 1.9) {
      this.advanceWaypoint(b, false);
      if (Math.random() < 0.22) {
        b.state = 'idle';
        b.idleScanTimer = 1.0;
      }
      return false;
    }

    return this.steerToward(b, wp.x, wp.z, this.profile.moveSpeed, dt, playerPos, playerAlive, isAlly);
  }

  private advanceWaypoint(b: BotActor, forceAlt: boolean): void {
    const links = this.map.waypointLinks?.[b.waypointIndex];
    if (links && links.length > 0) {
      const nonBack = links.filter((id) => id !== b.prevWaypointIndex);
      const candidates = nonBack.length > 0 ? nonBack : links;
      // Pick neighbor preferring forward exploration toward enemy side while keeping variety
      let chosen = candidates[Math.floor(Math.random() * candidates.length)];
      if (!forceAlt && candidates.length > 1 && Math.random() < 0.55) {
        const curBank = this.getSpawnBankForTeam(b.team);
        const dir = curBank === 'gunes' ? -1 : 1; // gunes moves -Z, ay moves +Z
        candidates.sort((a, c) => (this.map.waypoints[a].z - this.map.waypoints[c].z) * dir);
        chosen = candidates[0];
      }
      b.prevWaypointIndex = b.waypointIndex;
      b.waypointIndex = chosen;
      return;
    }
    const step = b.team === 'gunes' ? 1 : this.map.waypoints.length - 1;
    b.prevWaypointIndex = b.waypointIndex;
    b.waypointIndex = (b.waypointIndex + step) % this.map.waypoints.length;
  }

  private startReload(b: BotActor): void {
    const wDef = getWeaponDefinition(b.weaponId);
    if (b.reloading || b.reserveAmmo <= 0 || b.magAmmo >= wDef.magazineSize) return;
    b.reloading = true;
    b.reloadTimer = wDef.reloadTimeSec;
    b.state = 'reload';
    b.stateTimer = 0;
    b.burstShotsLeft = 0;
    if (Math.random() < this.profile.coverChance) {
      b.coverPoint = this.findBestCoverPoint(b, b.hasLastKnown ? b.lastKnownEnemyPos : null);
    }
  }

  private fireBotShot(
    b: BotActor,
    nextShotId: () => number,
    onBotShotSound: (origin: THREE.Vector3) => void,
    onBotTracer: (from: THREE.Vector3, to: THREE.Vector3) => void,
  ): void {
    if (!b.visibleTargetId || b.magAmmo <= 0 || b.reloading) return;
    const wDef = getWeaponDefinition(b.weaponId);
    b.magAmmo -= 1;
    b.shotRecoilKick = 1.0;

    _tmpVecA.set(b.position.x, b.position.y + 1.38, b.position.z);
    onBotShotSound(_tmpVecA);
    onBotTracer(_tmpVecA, b.visibleTargetPos);

    // Difficulty-scaled accuracy with range falloff (never wallhack/instant kill)
    const rawChance = this.profile.baseAccuracy - b.visibleTargetDist * this.profile.accuracyFalloffPerMeter;
    const hitChance = THREE.MathUtils.clamp(rawChance, this.profile.minAccuracy, this.profile.maxAccuracy);

    if (Math.random() < hitChance) {
      const r = Math.random();
      const zone: HitZone = r < this.profile.headshotChance
        ? 'head'
        : r < this.profile.headshotChance + 0.68
          ? 'torso'
          : 'limb';

      this.damageSystem.applyDamage({
        shotId: nextShotId(),
        attackerId: b.id,
        attackerName: b.name,
        attackerTeam: b.team,
        targetId: b.visibleTargetId,
        weaponName: wDef.name,
        baseDamage: b.weaponId === 'mpt76k' ? 16 : 13,
        hitZone: zone,
      });
    }
  }

  private findBestCoverPoint(b: BotActor, threatPos: THREE.Vector3 | null): CoverPoint | null {
    const covers = this.map.coverPoints;
    if (!covers || covers.length === 0) return null;

    let best: CoverPoint | null = null;
    let bestScore = -Infinity;

    for (const c of covers) {
      const dist = Math.hypot(c.x - b.position.x, c.z - b.position.z);
      if (dist > 18) continue;

      let score = -dist * 0.65;
      if (threatPos) {
        const tx = threatPos.x - c.x;
        const tz = threatPos.z - c.z;
        const tLen = Math.hypot(tx, tz) || 1;
        // Prefer cover points whose solid obstacle lies between the bot and the threat
        const align = (tx / tLen) * c.shieldDirX + (tz / tLen) * c.shieldDirZ;
        score += align * 8.5;
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  private performIdleScan(b: BotActor, dt: number): boolean {
    b.idleScanTimer -= dt;
    if (b.idleScanTimer <= 0) {
      b.idleScanTimer = 1.4 + Math.random() * 1.1;
      b.idleScanAngle = b.yaw + (Math.random() - 0.5) * 1.35;
    }
    b.targetYaw = b.idleScanAngle;
    return false;
  }

  private steerToward(
    b: BotActor,
    tx: number,
    tz: number,
    speed: number,
    dt: number,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    isAlly: boolean,
  ): boolean {
    let dx = tx - b.position.x;
    let dz = tz - b.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return false;

    dx /= dist;
    dz /= dist;

    // Temporary lateral sidestep when stuck recovery triggers
    if (b.stuckSidestepTimer > 0) {
      const sideX = -dz * b.stuckSidestepSign;
      const sideZ = dx * b.stuckSidestepSign;
      dx = dx * 0.25 + sideX * 0.95;
      dz = dz * 0.25 + sideZ * 0.95;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
    }

    _moveVec.set(dx * speed, 0, dz * speed);
    b.targetYaw = Math.atan2(-dx, -dz);
    this.moveWithSteering(b, _moveVec.x * dt, _moveVec.z * dt, playerPos, playerAlive, isAlly);
    b.walkPhase += dt * (5.2 + speed * 0.65);
    return true;
  }

  private moveWithSteering(
    b: BotActor,
    stepX: number,
    stepZ: number,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    isAlly: boolean,
  ): void {
    // Soft separation from other living bots (prevents clumping)
    _sepVec.set(0, 0, 0);
    for (const other of this.bots) {
      if (!other.alive || other.id === b.id) continue;
      const dx = b.position.x - other.position.x;
      const dz = b.position.z - other.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.0001 && d2 < SEPARATION_RADIUS * SEPARATION_RADIUS) {
        const d = Math.sqrt(d2);
        const push = (SEPARATION_RADIUS - d) / SEPARATION_RADIUS;
        _sepVec.x += (dx / d) * push * 0.06;
        _sepVec.z += (dz / d) * push * 0.06;
      }
    }

    // Keep allies from standing inside or blocking the player's crosshair/movement
    if (isAlly && playerAlive) {
      const pdx = b.position.x - playerPos.x;
      const pdz = b.position.z - playerPos.z;
      const pd2 = pdx * pdx + pdz * pdz;
      if (pd2 > 0.0001 && pd2 < PLAYER_CLEARANCE_RADIUS * PLAYER_CLEARANCE_RADIUS) {
        const pd = Math.sqrt(pd2);
        const push = (PLAYER_CLEARANCE_RADIUS - pd) / PLAYER_CLEARANCE_RADIUS;
        _sepVec.x += (pdx / pd) * push * 0.1;
        _sepVec.z += (pdz / pd) * push * 0.1;
      }
    }

    this.moveBotWithCollision(b, stepX + _sepVec.x, stepZ + _sepVec.z);
  }

  private moveBotWithCollision(b: BotActor, stepX: number, stepZ: number): void {
    const r = 0.44;
    const nextX = THREE.MathUtils.clamp(b.position.x + stepX, this.map.bounds.minX + r, this.map.bounds.maxX - r);
    if (!this.collidesAny(nextX, b.position.z, b.position.y, r)) {
      b.position.x = nextX;
    }
    const nextZ = THREE.MathUtils.clamp(b.position.z + stepZ, this.map.bounds.minZ + r, this.map.bounds.maxZ - r);
    if (!this.collidesAny(b.position.x, nextZ, b.position.y, r)) {
      b.position.z = nextZ;
    }
  }

  private collidesAny(x: number, z: number, y: number, r: number): boolean {
    const footY = y + 0.35;
    const headY = y + 1.75;
    for (const c of this.map.colliders) {
      if (c.isClimbableRamp) continue;
      if (headY <= c.minY || footY >= c.maxY) continue;
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) {
        return true;
      }
    }
    return false;
  }

  private hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3, dist: number): boolean {
    if (dist <= 0.25) return true;
    _tmpDir.subVectors(to, from).normalize();
    _losRay.set(from, _tmpDir);
    _losRay.near = 0.1;
    _losRay.far = Math.max(0.2, dist - 0.15);
    const hits = _losRay.intersectObjects(this.map.bulletMeshes, false);
    return hits.length === 0;
  }

  clearAll(): void {
    for (const d of this.dummies) {
      this.root.remove(d.group);
      this.damageSystem.unregisterEntity(d.id);
    }
    for (const b of this.bots) {
      this.root.remove(b.group);
      this.damageSystem.unregisterEntity(b.id);
    }
    this.dummies.length = 0;
    this.bots.length = 0;
    this.allHitboxes.length = 0;
  }

  dispose(): void {
    this.clearAll();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
