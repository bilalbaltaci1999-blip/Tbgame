import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioManager } from './AudioManager';
import { BotManager } from './BotManager';
import { DamageSystem } from './DamageSystem';
import { HitDetection } from './HitDetection';
import { BuiltMap, buildKiyiDeposuMap, RadarRect, resolveSafeSpawnPoint } from './MapBuilder';
import { MatchEconomy } from './MatchEconomy';
import { MatchStats } from './MatchStats';
import { PlayerController } from './PlayerController';
import { ProceduralMaterials } from './ProceduralMaterials';
import { RoundManager } from './RoundManager';
import { SettingsManager } from './SettingsManager';
import { OnlineClient } from './online/OnlineClient';
import {
  CONNECTION_STATUS_LABELS,
  ConnectionState,
  CustomRoomState,
  CustomRoomSummary,
  MatchmakingState,
  OnlineLobbyMode,
  OnlinePlayerState,
  OnlineRegion,
  OnlineRoomSnapshot,
  PartyInviteEntry,
  PartyState,
  PublicPlayerProfile,
  RoomVisibility,
  SocialStateSnapshot,
} from './online/protocol';
import { RemotePlayerManager } from './online/RemotePlayerManager';
import {
  AppScreen,
  DamageEvent,
  GameMode,
  GameSettings,
  GraphicsQuality,
  HudSnapshot,
  KillFeedEntry,
  MatchSummary,
  RoundPhase,
  RoundWinner,
  ScoreboardEntry,
  ShopFeedback,
  ShopItemId,
  SquadCommandId,
  TeamId,
  TouchInputState,
  WeaponId,
} from './types';
import { WeaponController } from './WeaponController';
import { WeaponViewModel } from './WeaponViewModel';

interface TracerSlot {
  line: THREE.Line;
  positions: Float32Array;
  mat: THREE.LineBasicMaterial;
  life: number;
  maxLife: number;
}

interface SparkSlot {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface SmokeSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
}

const _vMuzzle = new THREE.Vector3();
const _vForward = new THREE.Vector3();

/**
 * Orchestrates the Turkish BATTLEGROUNDS Three.js/WebGL runtime:
 * - Delegates weapon state, ammo, recoil, and spread to WeaponController
 * - Delegates raycasting, wall blocking, and muzzle obstruction to HitDetection
 * - Pools tracers, sparks, and muzzle/impact smoke (zero per-frame GC allocations)
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly settingsManager: SettingsManager;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly mats: ProceduralMaterials;
  private readonly map: BuiltMap;
  private readonly weaponView: WeaponViewModel;
  private readonly audio = new AudioManager();
  private readonly damageSystem = new DamageSystem();
  private readonly economy = new MatchEconomy();
  private readonly stats = new MatchStats();
  private readonly hitDetection = new HitDetection();
  private readonly weaponController: WeaponController;
  private readonly player = new PlayerController();
  private readonly botManager: BotManager;
  private readonly roundManager: RoundManager;

  // Bounded object pools (zero per-frame allocations)
  private tracerPool: TracerSlot[] = [];
  private sparkPool: SparkSlot[] = [];
  private smokePool: SmokeSlot[] = [];
  private sparkGeo: THREE.BoxGeometry;
  private sparkMat: THREE.MeshBasicMaterial;
  private smokeGeo: THREE.SphereGeometry;

  // Runtime state
  private screen: AppScreen = 'menu';
  private mode: GameMode = 'training';
  private playerTeam: TeamId = 'gunes';
  private overlayOpen = false;
  private pointerLocked = false;
  private contextLost = false;
  private isTouchDevice = false;
  private disposed = false;
  private frameId = 0;
  private lastTime = performance.now();
  private elapsedTime = 0;
  private menuOrbitAngle = 0;
  private hudEmitAccum = 0;
  private fpsAccumTime = 0;
  private fpsFrames = 0;
  private fpsEstimate = 60;
  private shotSeq = 1;
  private mouseFireHeld = false;

  // Combat stats
  private kills = 0;
  private deaths = 0;
  private hits = 0;
  private headshots = 0;
  private shotsFired = 0;
  private damageFlash = 0;
  private hitMarkerType: 'none' | 'normal' | 'headshot' | 'kill' = 'none';
  private hitMarkerSeq = 0;
  private killFeed: KillFeedEntry[] = [];
  private killFeedSeq = 1;
  private statusBanner = '';
  private statusBannerTimer = 0;
  private squadCallout = '';
  private squadCalloutTimer = 0;
  private shopFeedback: ShopFeedback | null = null;
  private shopFeedbackSeq = 1;
  private shopFeedbackTimer = 0;
  private matchSummary: MatchSummary | null = null;

  // Real online multiplayer state (isolated from offline modes)
  private readonly onlineClient: OnlineClient;
  private readonly remotePlayers = new RemotePlayerManager();
  private onlineConnState: ConnectionState = 'idle';
  private onlineConnLabel = CONNECTION_STATUS_LABELS.idle;
  private onlineConnDetail = '';
  private onlineRttMs: number | null = null;
  private onlineAccountId: string | null = null;
  private onlineSocial: SocialStateSnapshot | null = null;
  private onlineSearchResults: PublicPlayerProfile[] = [];
  private onlineViewedProfile: PublicPlayerProfile | null = null;
  private onlineParty: PartyState | null = null;
  private onlinePendingPartyInvites: PartyInviteEntry[] = [];
  private onlineRoomList: CustomRoomSummary[] = [];
  private onlineActiveCustomRoom: CustomRoomState | null = null;
  private onlineMatchmaking: MatchmakingState = {
    active: false,
    mode: 'duel1v1',
    region: 'ANY',
    waitSec: 0,
    queueSize: 0,
    requiredPlayers: 2,
    partyId: null,
    statusText: '',
  };
  private onlineNotice: { id: number; kind: 'info' | 'success' | 'error'; message: string } | null = null;
  private onlineNoticeSeq = 1;
  private onlineAutoEnterMatch = false;
  private onlineSnapshot: OnlineRoomSnapshot | null = null;
  private onlinePlayerId: string | null = null;
  private onlineRoomId = '';
  private onlineMatchId: string | null = null;
  private onlineLastWeaponId: WeaponId = 'mpt76k';
  private onlineShotDir = new THREE.Vector3();
  private onlineRemoteFrom = new THREE.Vector3();
  private onlineRemoteTo = new THREE.Vector3();

  // Shared touch input bridge
  readonly touchInput: TouchInputState = {
    moveX: 0,
    moveY: 0,
    sprintLock: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    firing: false,
    ads: false,
    crouching: false,
    jumpRequested: false,
    reloadRequested: false,
    switchWeaponRequested: false,
    fireModeToggleRequested: false,
    inspectRequested: false,
  };

  private settings: GameSettings;
  private unsubscribeSettings: () => void;

  // Bound DOM listeners for deterministic cleanup
  private onResizeBound: () => void;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onMouseDownBound: (e: MouseEvent) => void;
  private onMouseUpBound: (e: MouseEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;
  private onPointerLockChangeBound: () => void;
  private onVisibilityChangeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    settingsManager: SettingsManager,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.container = container;
    this.settingsManager = settingsManager;
    this.onHudUpdate = onHudUpdate;
    this.settings = settingsManager.get();
    this.weaponController = new WeaponController(this.audio);

    this.isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));

    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // Coastal Anatolian daylight atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#87a9c2');
    this.scene.fog = new THREE.FogExp2('#9fb7c9', 0.0095);

    this.camera = new THREE.PerspectiveCamera(
      72,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.06,
      260,
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Studio reflection environment for crisp weapon/container steel
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 3-point warm/cool daylight rig
    const hemi = new THREE.HemisphereLight('#b9d6ef', '#8f7d65', 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#fff1d4', 2.15);
    this.sunLight.position.set(28, 38, 22);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.camera.left = -36;
    this.sunLight.shadow.camera.right = 36;
    this.sunLight.shadow.camera.top = 34;
    this.sunLight.shadow.camera.bottom = -34;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);

    const rimLight = new THREE.DirectionalLight('#9ec3e6', 0.65);
    rimLight.position.set(-26, 18, -28);
    this.scene.add(rimLight);

    // Procedural materials, map, and weapon viewmodel
    this.mats = new ProceduralMaterials(this.renderer);
    this.map = buildKiyiDeposuMap(this.mats);
    this.scene.add(this.map.group);

    this.weaponView = new WeaponViewModel(this.mats);
    this.camera.add(this.weaponView.root);
    this.weaponView.root.visible = false;

    // Pooled VFX geometries
    this.sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: '#ffd06b' });
    this.smokeGeo = new THREE.SphereGeometry(0.08, 6, 6);
    this.initPools();

    // Register player entity in centralized DamageSystem
    this.damageSystem.registerEntity({
      id: 'player',
      name: 'Sen',
      team: 'gunes',
      hp: 100,
      maxHp: 100,
      armor: 50,
      alive: true,
      isDummy: false,
      isPlayer: true,
    });

    this.botManager = new BotManager(this.damageSystem, this.map, this.mats);
    this.botManager.setDifficulty(this.settings.botDifficulty);
    this.botManager.setSquadCalloutListener((text) => {
      this.squadCallout = text;
      this.squadCalloutTimer = 2.8;
    });
    this.scene.add(this.botManager.root);
    this.scene.add(this.remotePlayers.root);

    this.onlineClient = new OnlineClient({
      onStatusChange: (state, label, detail) => {
        this.onlineConnState = state;
        this.onlineConnLabel = label;
        this.onlineConnDetail = detail ?? '';
        if (this.mode === 'online' && this.screen === 'playing' && state !== 'connected') {
          this.statusBanner = detail ? `${label} · ${detail}` : label;
          this.statusBannerTimer = 2.5;
        }
        this.emitHud();
      },
      onRttUpdate: (rttMs) => {
        this.onlineRttMs = rttMs;
        this.emitHud();
      },
      onAuthOk: (info) => {
        this.onlineAccountId = info.accountId;
        this.onlineConnDetail = info.resumed ? 'Oturum geri yüklendi' : '';
        this.onlineClient.requestRoomList();
        this.emitHud();
      },
      onSocialState: (social) => {
        this.onlineSocial = social;
        this.emitHud();
      },
      onSearchResults: (_query, results) => {
        this.onlineSearchResults = results;
        this.emitHud();
      },
      onProfileData: (profile) => {
        this.onlineViewedProfile = profile;
        this.emitHud();
      },
      onPartyState: (party, pendingInvites) => {
        this.onlineParty = party;
        this.onlinePendingPartyInvites = pendingInvites;
        this.emitHud();
      },
      onPartyInviteReceived: (invite) => {
        if (!this.onlinePendingPartyInvites.some((i) => i.inviteId === invite.inviteId)) {
          this.onlinePendingPartyInvites = [...this.onlinePendingPartyInvites, invite];
        }
        this.setOnlineNotice('info', `${invite.fromName} seni takıma davet etti.`);
        this.emitHud();
      },
      onRoomList: (rooms) => {
        this.onlineRoomList = rooms;
        this.emitHud();
      },
      onCustomRoomState: (room) => {
        this.onlineActiveCustomRoom = room;
        this.emitHud();
      },
      onMatchmakingState: (matchmaking) => {
        this.onlineMatchmaking = matchmaking;
        this.emitHud();
      },
      onMatchFound: (ev) => {
        this.onlineRoomId = ev.roomId;
        this.onlineMatchId = ev.matchId;
        this.onlineAutoEnterMatch = true;
        this.setOnlineNotice('success', 'Maç bulundu! Harita hazırlanıyor...');
        this.emitHud();
      },
      onLobbyNotice: (kind, message) => {
        this.setOnlineNotice(kind, message);
        this.emitHud();
      },
      onJoined: (info) => {
        this.onlinePlayerId = info.playerId;
        this.onlineRoomId = info.roomId;
        this.onlineMatchId = info.matchId;
        this.applyOnlineSnapshot(info.snapshot, true);
        if (this.onlineAutoEnterMatch && this.screen === 'online_lobby') {
          this.onlineAutoEnterMatch = false;
          this.enterOnlineMatch();
          return;
        }
        this.emitHud();
      },
      onSnapshot: (snapshot) => {
        this.applyOnlineSnapshot(snapshot, false);
      },
      onCorrection: (x, y, z, reason) => {
        if (this.mode === 'online') {
          this.player.position.set(x, y, z);
          this.player.velocity.set(0, 0, 0);
          this.statusBanner = reason;
          this.statusBannerTimer = 1.6;
        }
      },
      onFireEvent: (ev) => {
        if (this.mode !== 'online') return;
        this.onlineRemoteFrom.set(ev.fromX, ev.fromY, ev.fromZ);
        this.onlineRemoteTo.set(ev.toX, ev.toY, ev.toZ);
        if (ev.shooterId === this.onlinePlayerId) {
          this.weaponController.inventory.syncFromServer(ev.weaponId, ev.magAmmo, this.weaponController.inventory.getSlot(ev.weaponId).reserveAmmo);
          if (ev.hitTargetId) {
            const kind = ev.killed ? 'kill' : ev.hitZone === 'head' ? 'headshot' : 'normal';
            this.hits += 1;
            if (ev.hitZone === 'head') this.headshots += 1;
            this.hitMarkerType = kind;
            this.hitMarkerSeq += 1;
            this.audio.playHitMarker(kind);
            this.spawnImpactSparks(this.onlineRemoteTo, 5);
          }
        } else {
          this.spawnTracer(this.onlineRemoteFrom, this.onlineRemoteTo);
          const dist = this.onlineRemoteFrom.distanceTo(this.player.position);
          const att = THREE.MathUtils.clamp(1 - dist / 48, 0.08, 0.72);
          this.audio.playShot(ev.weaponId, att);
          if (ev.hitTargetId) {
            this.spawnImpactSparks(this.onlineRemoteTo, 4);
          }
        }
      },
      onReloadEvent: (ev) => {
        if (this.mode !== 'online' || ev.playerId !== this.onlinePlayerId) return;
        this.weaponController.inventory.syncFromServer(ev.weaponId, ev.magAmmo, ev.reserveAmmo);
        this.emitHud();
      },
      onSwitchEvent: (ev) => {
        if (this.mode !== 'online' || ev.playerId !== this.onlinePlayerId) return;
        this.weaponController.inventory.syncFromServer(ev.weaponId, ev.magAmmo, ev.reserveAmmo);
        this.emitHud();
      },
      onDamageEvent: (ev) => {
        if (this.mode !== 'online') return;
        if (ev.targetId === this.onlinePlayerId) {
          this.damageFlash = Math.min(1, this.damageFlash + 0.55);
        }
        if (ev.killed) {
          this.killFeed.unshift({
            id: this.killFeedSeq++,
            killerName: ev.attackerName,
            killerTeam: ev.attackerTeam,
            victimName: ev.targetName,
            victimTeam: ev.targetTeam,
            weaponName: ev.weaponName,
            headshot: ev.hitZone === 'head',
            friendlyFire: false,
            roundNumber: this.onlineSnapshot?.roundNumber ?? 1,
            timestamp: this.elapsedTime,
          });
          if (this.killFeed.length > 5) this.killFeed.pop();
          this.emitHud();
        }
      },
      onRoundEvent: (ev) => {
        if (this.mode !== 'online') return;
        this.statusBanner = ev.reason;
        this.statusBannerTimer = ev.phase === 'live' ? 1.8 : 3.0;
        if (ev.phase === 'live') {
          this.audio.playRoundCue('start');
        } else if (ev.phase === 'round_end' && ev.winnerTeam && ev.winnerTeam !== 'draw') {
          this.audio.playRoundCue(ev.winnerTeam === this.playerTeam ? 'win' : 'lose');
        } else if (ev.phase === 'match_end' && ev.winnerTeam && ev.winnerTeam !== 'draw') {
          this.audio.playRoundCue(ev.winnerTeam === this.playerTeam ? 'match_win' : 'match_lose');
        }
        this.emitHud();
      },
      onError: (_code, message) => {
        this.onlineConnDetail = message;
        if (this.screen === 'online_lobby') {
          this.setOnlineNotice('error', message);
        } else if (this.mode === 'online' && this.screen === 'playing') {
          this.statusBanner = message;
          this.statusBannerTimer = 2.2;
        }
        this.emitHud();
      },
    });

    this.roundManager = new RoundManager(
      {
        onPhaseChange: (phase: RoundPhase, _roundNo: number, reason: string) => {
          this.statusBanner = reason;
          this.statusBannerTimer = phase === 'live' ? 1.8 : 2.8;
          if (phase === 'live') {
            this.audio.playRoundCue('start');
          } else if (phase === 'side_swap') {
            this.audio.playRoundCue('side_swap');
          } else if (phase === 'match_end') {
            this.clearAllInputs();
            this.weaponController.cancelTransientActions();
            try {
              if (document.pointerLockElement) document.exitPointerLock?.();
            } catch {
              // Ignore in restricted environments
            }
            const winner = this.roundManager.winnerTeam ?? 'draw';
            if (!this.matchSummary) {
              this.matchSummary = this.stats.buildMatchSummary(
                winner,
                this.roundManager.scores,
                this.playerTeam,
                this.shotsFired,
                this.hits,
                this.roundManager.roundNumber,
                (id) => this.economy.getMoney(id),
              );
            }
            this.audio.playRoundCue(winner === this.playerTeam ? 'match_win' : 'match_lose');
          }
          this.emitHud();
        },
        onRoundEnd: (roundNumber: number, winner: RoundWinner) => {
          if (this.mode === 'tactical5v5') {
            this.economy.awardRoundEnd(roundNumber, winner);
            this.audio.playRoundCue(
              winner === 'draw' ? 'score' : winner === this.playerTeam ? 'win' : 'lose',
            );
          }
        },
        onSideSwap: () => {
          this.botManager.setSideSwapped(true);
        },
        onRoundResetEntities: () => {
          this.stats.startRound();
          this.resetPlayerAndWeapons();
          this.botManager.resetForRound((id) => this.economy.hasHelmet(id));
          if (this.mode === 'tactical5v5') {
            this.runBotEconomyBuys();
          }
          this.damageSystem.clearShotHistory();
        },
        onScoreChanged: () => this.emitHud(),
      },
      {
        roundsToWin: this.settings.roundsToWin,
        enableSideSwap: this.settings.enableSideSwap,
      },
    );

    this.damageSystem.onDamage((ev: DamageEvent) => {
      if (this.mode === 'tactical5v5' && !ev.friendlyFire) {
        this.stats.recordDamage(ev.attackerId, ev.targetId, ev.damageApplied);
      }
      if (ev.attackerId === 'player' && ev.targetId !== 'player') {
        this.hits += 1;
        if (ev.hitZone === 'head') this.headshots += 1;
        const kind = ev.killed ? 'kill' : ev.hitZone === 'head' ? 'headshot' : 'normal';
        this.hitMarkerType = kind;
        this.hitMarkerSeq += 1;
        this.audio.playHitMarker(kind);
      }
      if (ev.targetId === 'player') {
        this.damageFlash = Math.min(1, this.damageFlash + 0.55);
      } else if (!ev.killed) {
        this.botManager.onEntityDamaged(ev.targetId);
      }
    });

    this.damageSystem.onDeath((target, ev) => {
      const isTactical = this.mode === 'tactical5v5' && !target.isDummy;
      if (isTactical) {
        const recorded = this.stats.recordKill(ev.attackerId, target.id, ev.hitZone === 'head');
        if (!recorded) return;
        this.economy.onParticipantDied(target.id);
        if (!ev.friendlyFire && ev.attackerId !== target.id) {
          this.economy.awardKill(ev.attackerId, ev.hitZone === 'head');
        }
      }

      if (ev.attackerId === 'player' && !target.isPlayer) {
        this.kills += 1;
      }
      if (target.isPlayer) {
        this.deaths += 1;
        this.mouseFireHeld = false;
        this.touchInput.firing = false;
        this.touchInput.ads = false;
        this.weaponController.cancelTransientActions();
      } else {
        this.botManager.onEntityDied(target.id);
      }
      this.killFeed.unshift({
        id: this.killFeedSeq++,
        killerName: ev.attackerName,
        killerTeam: ev.attackerTeam,
        victimName: ev.targetName,
        victimTeam: ev.targetTeam,
        weaponName: ev.weaponName,
        headshot: ev.hitZone === 'head',
        friendlyFire: Boolean(ev.friendlyFire),
        roundNumber: this.roundManager.roundNumber,
        timestamp: this.elapsedTime,
      });
      if (this.killFeed.length > 5) this.killFeed.pop();
    });

    // Populate background courtyard scene with reactive range targets on startup
    this.botManager.setupTrainingTargets();

    // Wire keyboard actions directly to WeaponController (+ server notify in online mode)
    this.player.onReload = () => {
      const ok = this.weaponController.requestReload(this.canPlayerCombatAct());
      if (ok && this.mode === 'online') this.onlineClient.sendReload();
    };
    this.player.onSwitchWeapon = (slot) => {
      const ok = this.weaponController.requestSwitch(this.canPlayerCombatAct(), slot);
      if (ok && this.mode === 'online') {
        const nextId = this.weaponController.inventory.activeId;
        if (nextId !== this.onlineLastWeaponId) {
          this.onlineLastWeaponId = nextId;
          this.onlineClient.sendSwitchWeapon(nextId);
        }
      }
    };
    this.player.onToggleFireMode = () => {
      this.weaponController.toggleFireMode();
      this.emitHud();
    };
    this.player.onInspect = () => this.weaponController.requestInspect(this.canPlayerCombatAct());
    this.player.onPauseToggle = () => {
      if (this.screen === 'playing') this.pause();
      else if (this.screen === 'paused') this.resume();
    };

    // Sync settings
    this.applyQuality(this.settings.graphicsQuality);
    this.audio.setVolume(this.settings.masterVolume, this.settings.muted);
    this.unsubscribeSettings = this.settingsManager.subscribe((next) => {
      this.settings = next;
      this.applyQuality(next.graphicsQuality);
      this.audio.setVolume(next.masterVolume, next.muted);
      this.botManager.setDifficulty(next.botDifficulty);
      this.emitHud();
    });

    // Bind events
    this.onResizeBound = () => this.handleResize();
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onMouseDownBound = (e) => this.handleMouseDown(e);
    this.onMouseUpBound = (e) => this.handleMouseUp(e);
    this.onContextMenuBound = (e) => e.preventDefault();
    this.onPointerLockChangeBound = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
      if (!this.pointerLocked && this.screen === 'playing') {
        this.mouseFireHeld = false;
        this.weaponController.releaseTrigger();
      }
      this.emitHud();
    };
    this.onVisibilityChangeBound = () => {
      if (document.hidden) this.clearAllInputs();
    };
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.emitHud();
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.emitHud();
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.emitHud();
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private initPools(): void {
    for (let i = 0; i < 10; i++) {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({ color: '#ffdf88', transparent: true, opacity: 0.85 });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this.tracerPool.push({ line, positions, mat, life: 0, maxLife: 0.08 });
    }
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparkPool.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.22 });
    }
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#d4d0c8',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.smokePool.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, maxLife: 0.36, startScale: 1 });
    }
  }

  private canPlayerCombatAct(): boolean {
    if (this.screen !== 'playing' || this.overlayOpen) return false;
    if (this.mode === 'online') {
      const local = this.getOnlineLocalPlayer();
      const phase = this.onlineSnapshot?.roundPhase ?? 'warmup';
      return !!local?.alive && (phase === 'warmup' || phase === 'live');
    }
    const p = this.damageSystem.getEntity('player');
    return !!p?.alive && this.roundManager.canCombatAct();
  }

  private getOnlineLocalPlayer(): OnlinePlayerState | undefined {
    if (!this.onlineSnapshot || !this.onlinePlayerId) return undefined;
    return this.onlineSnapshot.players.find((p) => p.id === this.onlinePlayerId);
  }

  private applyOnlineSnapshot(snapshot: OnlineRoomSnapshot, forceSpawn: boolean): void {
    const prevPhase = this.onlineSnapshot?.roundPhase;
    const prevRound = this.onlineSnapshot?.roundNumber;
    this.onlineSnapshot = snapshot;
    this.remotePlayers.applySnapshot(snapshot.players, this.onlinePlayerId);

    const local = this.getOnlineLocalPlayer();
    if (!local) return;

    this.playerTeam = local.team;
    this.kills = local.kills;
    this.deaths = local.deaths;
    this.headshots = local.headshots;

    const roundReset =
      forceSpawn ||
      (prevPhase !== undefined && prevPhase !== 'live' && snapshot.roundPhase === 'live') ||
      (prevRound !== undefined && prevRound !== snapshot.roundNumber);

    if (roundReset) {
      this.player.spawnAt(local.x, local.y, local.z, local.yaw);
      this.weaponController.resetAll(['mpt76k', 'k9']);
      this.weaponView.setActiveWeapon(local.weaponId);
      this.onlineLastWeaponId = local.weaponId;
      this.damageFlash = 0;
    }

    // Reconcile server ammo gently (never override active local fire prediction unless empty/round reset)
    if (roundReset || !this.weaponController.reloadingOrSwitching()) {
      this.weaponController.inventory.syncFromServer(local.weaponId, local.magAmmo, local.reserveAmmo);
    }

    this.damageSystem.registerEntity({
      id: 'player',
      name: local.name,
      team: local.team,
      hp: local.hp,
      maxHp: local.maxHp,
      armor: local.armor,
      hasHelmet: local.hasHelmet,
      alive: local.alive,
      isDummy: false,
      isPlayer: true,
    });
  }

  private applyQuality(quality: GraphicsQuality): void {
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      return;
    }
    if (quality === 'low') {
      this.renderer.setPixelRatio(1.0);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      (this.scene.fog as THREE.FogExp2).density = 0.013;
    } else if (quality === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      (this.scene.fog as THREE.FogExp2).density = 0.0095;
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      (this.scene.fog as THREE.FogExp2).density = 0.008;
    }
  }

  openTeamSelect(): void {
    this.audio.unlock();
    this.clearAllInputs();
    this.weaponController.cancelTransientActions();
    this.player.detachListeners();
    this.weaponView.root.visible = false;
    this.screen = 'team_select';
    this.overlayOpen = false;
    this.emitHud();
  }

  openOnlineLobby(): void {
    this.audio.unlock();
    this.clearAllInputs();
    this.weaponController.cancelTransientActions();
    this.player.detachListeners();
    this.weaponView.root.visible = false;
    this.screen = 'online_lobby';
    this.overlayOpen = false;
    this.emitHud();
  }

  private setOnlineNotice(kind: 'info' | 'success' | 'error', message: string): void {
    this.onlineNotice = { id: this.onlineNoticeSeq++, kind, message };
  }

  dismissOnlineNotice(): void {
    this.onlineNotice = null;
    this.emitHud();
  }

  closeOnlineProfile(): void {
    this.onlineViewedProfile = null;
    this.emitHud();
  }

  private resetOnlineLobbyState(): void {
    this.onlineAccountId = null;
    this.onlineSocial = null;
    this.onlineSearchResults = [];
    this.onlineViewedProfile = null;
    this.onlineParty = null;
    this.onlinePendingPartyInvites = [];
    this.onlineRoomList = [];
    this.onlineActiveCustomRoom = null;
    this.onlineMatchmaking = {
      active: false,
      mode: 'duel1v1',
      region: 'ANY',
      waitSec: 0,
      queueSize: 0,
      requiredPlayers: 2,
      partyId: null,
      statusText: '',
    };
    this.onlineNotice = null;
    this.onlineAutoEnterMatch = false;
    this.onlineSnapshot = null;
    this.onlinePlayerId = null;
    this.onlineRoomId = '';
    this.onlineMatchId = null;
  }

  connectOnlineLobby(serverUrl: string, playerName: string): void {
    this.onlineConnDetail = '';
    this.onlineNotice = null;
    this.onlineClient.connectLobby(serverUrl, playerName);
    this.emitHud();
  }

  connectOnline(params: { serverUrl: string; roomId: string; playerName: string; preferredTeam: TeamId }): void {
    this.onlineRoomId = params.roomId.trim().toUpperCase();
    this.onlineConnDetail = '';
    this.onlineClient.connectAndJoin(params);
    this.emitHud();
  }

  disconnectOnline(): void {
    this.onlineClient.disconnect(true);
    this.resetOnlineLobbyState();
    this.remotePlayers.clear();
    if (this.mode === 'online' && (this.screen === 'playing' || this.screen === 'paused')) {
      this.returnToMenu();
      return;
    }
    this.emitHud();
  }

  // Stage 8 online lobby action forwarders
  onlineSearchPlayers(query: string): void {
    this.onlineClient.searchPlayers(query);
  }

  onlineViewProfile(accountId: string): void {
    this.onlineClient.getProfile(accountId);
  }

  onlineSendFriendRequest(accountId: string): void {
    this.onlineClient.sendFriendRequest(accountId);
  }

  onlineRespondFriendRequest(requestId: string, accept: boolean): void {
    this.onlineClient.respondFriendRequest(requestId, accept);
  }

  onlineRemoveFriend(accountId: string): void {
    this.onlineClient.removeFriend(accountId);
  }

  onlineBlockPlayer(accountId: string): void {
    this.onlineClient.blockPlayer(accountId);
  }

  onlineUnblockPlayer(accountId: string): void {
    this.onlineClient.unblockPlayer(accountId);
  }

  onlineCreateParty(mode: OnlineLobbyMode): void {
    this.onlineClient.createParty(mode);
  }

  onlineSendPartyInvite(accountId: string): void {
    this.onlineClient.sendPartyInvite(accountId);
  }

  onlineRespondPartyInvite(inviteId: string, accept: boolean): void {
    this.onlineClient.respondPartyInvite(inviteId, accept);
  }

  onlineCancelPartyInvite(inviteId: string): void {
    this.onlineClient.cancelPartyInvite(inviteId);
  }

  onlineLeaveParty(): void {
    this.onlineClient.leaveParty();
  }

  onlineKickPartyMember(accountId: string): void {
    this.onlineClient.kickPartyMember(accountId);
  }

  onlineTransferPartyLeader(accountId: string): void {
    this.onlineClient.transferPartyLeader(accountId);
  }

  onlineSetPartyReady(ready: boolean): void {
    this.onlineClient.setPartyReady(ready);
  }

  onlineSetPartyMode(mode: OnlineLobbyMode): void {
    this.onlineClient.setPartyMode(mode);
  }

  onlineRefreshRoomList(): void {
    this.onlineClient.requestRoomList();
  }

  onlineCreateCustomRoom(params: {
    roomName: string;
    password?: string;
    mode: OnlineLobbyMode;
    teamSize: number;
    roundsToWin: number;
    visibility: RoomVisibility;
  }): void {
    this.onlineClient.createCustomRoom(params);
  }

  onlineJoinCustomRoom(roomCode: string, password?: string): void {
    this.onlineClient.joinCustomRoom(roomCode, password);
  }

  onlineLeaveCustomRoom(): void {
    this.onlineClient.leaveCustomRoom();
  }

  onlineSwitchCustomRoomTeam(team: TeamId): void {
    this.onlineClient.switchCustomRoomTeam(team);
  }

  onlineSetCustomRoomReady(ready: boolean): void {
    this.onlineClient.setCustomRoomReady(ready);
  }

  onlineKickCustomRoomMember(accountId: string): void {
    this.onlineClient.kickCustomRoomMember(accountId);
  }

  onlineStartCustomRoom(): void {
    this.onlineClient.startCustomRoom();
  }

  onlineJoinMatchmaking(mode: OnlineLobbyMode, region: OnlineRegion): void {
    this.onlineClient.joinMatchmaking(mode, region);
  }

  onlineCancelMatchmaking(): void {
    this.onlineClient.cancelMatchmaking();
  }

  enterOnlineMatch(): void {
    if (!this.onlineClient.isJoined() || !this.onlineSnapshot) return;
    this.audio.unlock();
    this.mode = 'online';
    this.screen = 'playing';
    this.overlayOpen = false;
    this.kills = 0;
    this.deaths = 0;
    this.hits = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.killFeed.length = 0;
    this.damageFlash = 0;
    this.matchSummary = null;
    this.weaponView.root.visible = true;

    // Clear offline bots/dummies completely when entering a real online room
    this.botManager.root.visible = false;
    this.remotePlayers.root.visible = true;

    const local = this.getOnlineLocalPlayer();
    if (local) {
      this.playerTeam = local.team;
      this.player.spawnAt(local.x, local.y, local.z, local.yaw);
      this.weaponController.resetAll(['mpt76k', 'k9']);
      this.weaponView.setActiveWeapon(local.weaponId);
      this.onlineLastWeaponId = local.weaponId;
    }

    this.player.attachListeners();
    if (!this.isTouchDevice) this.requestPointerLock();
    this.emitHud();
  }

  getOnlineLobbyData() {
    return {
      connectionState: this.onlineConnState,
      connectionLabel: this.onlineConnLabel,
      connectionDetail: this.onlineConnDetail,
      rttMs: this.onlineRttMs,
      accountId: this.onlineAccountId,
      roomId: this.onlineRoomId,
      matchId: this.onlineMatchId,
      players: this.onlineSnapshot?.players ?? [],
      localPlayerId: this.onlinePlayerId,
      social: this.onlineSocial,
      searchResults: this.onlineSearchResults,
      viewedProfile: this.onlineViewedProfile,
      party: this.onlineParty,
      pendingPartyInvites: this.onlinePendingPartyInvites,
      roomList: this.onlineRoomList,
      activeCustomRoom: this.onlineActiveCustomRoom,
      matchmaking: this.onlineMatchmaking,
      notice: this.onlineNotice,
    };
  }

  setPlayerTeam(team: TeamId): void {
    if (this.screen === 'playing' || this.screen === 'paused') return;
    this.playerTeam = team;
    this.emitHud();
  }

  setOverlayOpen(open: boolean): void {
    this.overlayOpen = open;
    if (open) {
      this.clearAllInputs();
      this.weaponController.cancelTransientActions();
      try {
        if (document.pointerLockElement) document.exitPointerLock?.();
      } catch {
        // Safe no-op in sandboxed iframes
      }
    } else if (this.screen === 'playing' && !this.isTouchDevice && this.roundManager.phase !== 'match_end') {
      this.requestPointerLock();
    }
    this.emitHud();
  }

  skipBuyPhase(): void {
    if (this.mode !== 'tactical5v5') return;
    this.roundManager.skipBuyPhase();
    this.emitHud();
  }

  purchaseItem(itemId: ShopItemId): void {
    if (this.mode !== 'tactical5v5' || this.screen !== 'playing') {
      this.setShopFeedback(false, 'Market yalnızca aktif maçta kullanılabilir.');
      return;
    }
    const pEntity = this.damageSystem.getEntity('player');
    const result = this.economy.purchase('player', itemId, this.roundManager.canBuy(), {
      currentArmor: pEntity?.armor ?? 0,
      hasHelmet: Boolean(pEntity?.hasHelmet),
      needsAmmo: this.weaponController.inventory.needsAmmoRefill(),
    });
    if (!result.ok) {
      this.audio.playRoundCue('buy_fail');
      this.setShopFeedback(false, result.reason);
      this.emitHud();
      return;
    }

    if (itemId === 'mpt76k' || itemId === 'k9') {
      this.weaponController.grantWeapon(itemId);
      this.weaponView.setActiveWeapon(itemId);
    } else if (itemId === 'ammo') {
      this.weaponController.inventory.refillAllAmmo();
    } else if (itemId === 'armor' && pEntity) {
      this.damageSystem.resetEntity('player', pEntity.hp, 100, Boolean(pEntity.hasHelmet));
    } else if (itemId === 'helmet') {
      this.damageSystem.setHelmet('player', true);
    }

    this.audio.playRoundCue('buy_ok');
    this.setShopFeedback(true, result.reason);
    this.emitHud();
  }

  private setShopFeedback(ok: boolean, message: string): void {
    this.shopFeedback = { ok, message, seq: this.shopFeedbackSeq++ };
    this.shopFeedbackTimer = 2.6;
  }

  private runBotEconomyBuys(): void {
    const roster = this.botManager.getBotRoster();
    for (const bot of roster) {
      const entity = this.damageSystem.getEntity(bot.id);
      if (!entity) continue;

      const bought = this.economy.decideAndExecuteBotBuys(
        bot.id,
        this.settings.botDifficulty,
        true,
        {
          currentArmor: entity.armor,
          hasHelmet: Boolean(entity.hasHelmet),
          needsAmmo: this.botManager.getBotNeedsAmmo(bot.id),
        },
      );

      for (const itemId of bought) {
        if (itemId === 'mpt76k') {
          this.botManager.setBotWeapon(bot.id, 'mpt76k');
        } else if (itemId === 'armor') {
          this.botManager.setBotArmor(bot.id, 100);
        } else if (itemId === 'helmet') {
          this.botManager.setBotHelmet(bot.id, true);
        } else if (itemId === 'ammo') {
          this.botManager.refillBotAmmo(bot.id);
        }
      }

      // Ensure bot visual/logic weapon matches actual economy ownership
      this.botManager.setBotWeapon(bot.id, this.economy.hasWeapon(bot.id, 'mpt76k') ? 'mpt76k' : 'k9');
    }
  }

  startMode(mode: GameMode, teamOverride?: TeamId): void {
    this.audio.unlock();
    if (teamOverride) this.playerTeam = teamOverride;
    this.mode = mode;
    this.screen = 'playing';
    this.overlayOpen = false;
    this.kills = 0;
    this.deaths = 0;
    this.hits = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.killFeed.length = 0;
    this.damageFlash = 0;
    this.squadCallout = '';
    this.squadCalloutTimer = 0;
    this.shopFeedback = null;
    this.shopFeedbackTimer = 0;
    this.matchSummary = null;
    this.weaponView.root.visible = true;
    this.botManager.root.visible = true;
    this.remotePlayers.clear();
    this.remotePlayers.root.visible = false;

    this.economy.resetMatch();
    this.stats.resetMatch();

    // Update player entity team to match chosen team
    this.damageSystem.registerEntity({
      id: 'player',
      name: 'Sen',
      team: this.playerTeam,
      hp: 100,
      maxHp: 100,
      armor: 50,
      alive: true,
      isDummy: false,
      isPlayer: true,
    });

    if (mode === 'training') {
      this.botManager.setupTrainingTargets();
    } else {
      this.botManager.setupTactical5v5Bots(
        this.settings.botsPerTeam,
        this.settings.botDifficulty,
        this.playerTeam,
        false,
      );
      this.economy.registerParticipant('player', this.playerTeam, ['k9']);
      this.stats.registerParticipant('player', 'Sen', this.playerTeam, true, false);
      for (const b of this.botManager.getBotRoster()) {
        this.economy.registerParticipant(b.id, b.team, ['k9']);
        this.stats.registerParticipant(b.id, b.name, b.team, false, true);
      }
    }

    this.player.attachListeners();
    this.roundManager.startMatch(mode, {
      roundsToWin: this.settings.roundsToWin,
      enableSideSwap: this.settings.enableSideSwap,
    });

    if (!this.isTouchDevice) this.requestPointerLock();
    this.emitHud();
  }

  issueSquadCommand(cmd: SquadCommandId): void {
    if (this.mode !== 'tactical5v5' || this.screen !== 'playing') return;
    const playerEntity = this.damageSystem.getEntity('player');
    if (!playerEntity?.alive) return;
    _vForward.set(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw)).normalize();
    this.botManager.issueSquadCommand(cmd, this.player.position, _vForward, (text) => {
      this.squadCallout = text;
      this.squadCalloutTimer = 2.8;
    });
    this.emitHud();
  }

  restartMatch(): void {
    this.startMode(this.mode, this.playerTeam);
  }

  pause(): void {
    if (this.screen !== 'playing') return;
    this.screen = 'paused';
    this.overlayOpen = false;
    this.clearAllInputs();
    this.weaponController.cancelTransientActions();
    try {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } catch {
      // Ignore exitPointerLock errors in restricted environments
    }
    this.emitHud();
  }

  resume(): void {
    if (this.screen !== 'paused') return;
    this.audio.unlock();
    this.lastTime = performance.now();
    this.screen = 'playing';
    if (!this.isTouchDevice && this.roundManager.phase !== 'match_end') this.requestPointerLock();
    this.emitHud();
  }

  returnToMenu(): void {
    this.screen = 'menu';
    this.overlayOpen = false;
    this.matchSummary = null;
    this.clearAllInputs();
    this.weaponController.cancelTransientActions();
    this.player.detachListeners();
    this.weaponView.root.visible = false;
    this.economy.resetMatch();
    this.stats.resetMatch();
    try {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } catch {
      // Ignore exitPointerLock errors in restricted environments
    }
    this.botManager.root.visible = true;
    this.remotePlayers.clear();
    if (this.mode === 'online') {
      this.onlineClient.disconnect(true);
      this.resetOnlineLobbyState();
    }
    this.botManager.setupTrainingTargets();
    this.emitHud();
  }

  requestPointerLock(): void {
    try {
      const result = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        void result.catch(() => {
          // Safe no-op in sandboxed iframes or when user cancels pointer lock
        });
      }
    } catch {
      // Safe no-op in restricted iframe environments
    }
  }

  private clearAllInputs(): void {
    this.player.clearAllInputs();
    this.mouseFireHeld = false;
    this.weaponController.releaseTrigger();
    this.touchInput.moveX = 0;
    this.touchInput.moveY = 0;
    this.touchInput.lookDeltaX = 0;
    this.touchInput.lookDeltaY = 0;
    this.touchInput.firing = false;
    this.touchInput.ads = false;
    this.touchInput.crouching = false;
    this.touchInput.jumpRequested = false;
    this.touchInput.reloadRequested = false;
    this.touchInput.switchWeaponRequested = false;
    this.touchInput.fireModeToggleRequested = false;
    this.touchInput.inspectRequested = false;
  }

  private resetPlayerAndWeapons(): void {
    const bank = this.mode === 'tactical5v5' ? this.botManager.getSpawnBankForTeam(this.playerTeam) : 'gunes';
    const sp = resolveSafeSpawnPoint(this.map, bank, 0);
    this.player.spawnAt(sp.x, sp.y, sp.z, sp.yaw);
    const keepHelmet = this.mode === 'tactical5v5' ? this.economy.hasHelmet('player') : false;
    this.damageSystem.resetEntity('player', 100, 50, keepHelmet);

    if (this.mode === 'tactical5v5') {
      const owned = this.economy.getOwnedWeapons('player');
      this.weaponController.resetAll(owned);
      this.weaponView.setActiveWeapon(this.weaponController.inventory.activeId);
    } else {
      this.weaponController.resetAll(['mpt76k', 'k9']);
      this.weaponView.setActiveWeapon('mpt76k');
    }

    this.damageFlash = 0;
    this.mouseFireHeld = false;
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.screen !== 'playing' || this.overlayOpen || !this.pointerLocked) return;
    const sens = 0.0021 * this.settings.sensitivity;
    const adsFactor = THREE.MathUtils.lerp(1.0, 0.58, this.weaponController.adsProgress);
    this.player.applyLookDelta(e.movementX * sens * adsFactor, e.movementY * sens * adsFactor);
    this.weaponView.addLookSway(e.movementX, e.movementY);
  }

  private handleMouseDown(e: MouseEvent): void {
    this.audio.unlock();
    if (this.screen !== 'playing' || this.overlayOpen || this.roundManager.phase === 'match_end') return;
    if (!this.isTouchDevice && !this.pointerLocked) this.requestPointerLock();
    if (e.button === 0) this.mouseFireHeld = true;
    else if (e.button === 2) this.touchInput.ads = true;
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 0) {
      this.mouseFireHeld = false;
      this.weaponController.releaseTrigger();
    } else if (e.button === 2) {
      this.touchInput.ads = false;
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      if (this.contextLost) {
        this.frameId = window.setTimeout(() => this.tick(), 250);
        return;
      }
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = typeof gl.fenceSync === 'function'
        ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        : null;
      if (!sync) {
        this.frameId = window.setTimeout(() => this.tick(), 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (this.disposed || this.contextLost) {
          try { gl.deleteSync(sync); } catch {}
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.tick(), 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsedTime += dt;

    this.fpsAccumTime += dt;
    this.fpsFrames += 1;
    if (this.fpsAccumTime >= 0.5) {
      this.fpsEstimate = Math.round(this.fpsFrames / this.fpsAccumTime);
      this.fpsAccumTime = 0;
      this.fpsFrames = 0;
    }

    if (this.screen === 'menu' || this.screen === 'team_select' || this.screen === 'online_lobby') {
      this.menuOrbitAngle += dt * 0.14;
      const r = 21;
      this.camera.position.set(Math.sin(this.menuOrbitAngle) * r, 7.2, Math.cos(this.menuOrbitAngle) * r);
      this.camera.lookAt(0, 1.4, -2);
    } else if (this.screen === 'playing') {
      this.stepSimulation(dt);
    }

    this.updatePools(dt);
    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  private stepSimulation(dt: number): void {
    const playerEntity = this.damageSystem.getEntity('player');
    const playerAlive = !!playerEntity?.alive;
    const canMove = playerAlive && !this.overlayOpen && this.roundManager.canMove();
    const canCombat = playerAlive && !this.overlayOpen && this.roundManager.canCombatAct();

    // Consume one-shot touch buttons safely through WeaponController
    if (this.touchInput.reloadRequested) {
      this.touchInput.reloadRequested = false;
      const ok = this.weaponController.requestReload(canCombat);
      if (ok && this.mode === 'online') this.onlineClient.sendReload();
    }
    if (this.touchInput.switchWeaponRequested) {
      this.touchInput.switchWeaponRequested = false;
      const ok = this.weaponController.requestSwitch(canCombat);
      if (ok && this.mode === 'online') {
        const nextId = this.weaponController.inventory.activeId;
        if (nextId !== this.onlineLastWeaponId) {
          this.onlineLastWeaponId = nextId;
          this.onlineClient.sendSwitchWeapon(nextId);
        }
      }
    }
    if (this.touchInput.fireModeToggleRequested) {
      this.touchInput.fireModeToggleRequested = false;
      this.weaponController.toggleFireMode();
      this.emitHud();
    }
    if (this.touchInput.inspectRequested) {
      this.touchInput.inspectRequested = false;
      this.weaponController.requestInspect(canCombat);
    }

    // Apply touch look deltas
    if (Math.abs(this.touchInput.lookDeltaX) > 0 || Math.abs(this.touchInput.lookDeltaY) > 0) {
      const tSens =
        0.0034 * this.settings.touchSensitivity * THREE.MathUtils.lerp(1.0, 0.58, this.weaponController.adsProgress);
      this.player.applyLookDelta(this.touchInput.lookDeltaX * tSens, this.touchInput.lookDeltaY * tSens);
      this.weaponView.addLookSway(this.touchInput.lookDeltaX * 0.6, this.touchInput.lookDeltaY * 0.6);
      this.touchInput.lookDeltaX = 0;
      this.touchInput.lookDeltaY = 0;
    }

    // Update player physics & movement
    this.player.update(
      dt,
      this.map.colliders,
      this.map.bounds,
      this.touchInput,
      canMove,
      this.weaponController.adsProgress > 0.35,
      (sprinting) => {
        this.audio.playFootstep(sprinting);
        if (sprinting && this.mode === 'tactical5v5') {
          this.botManager.notifySoundEvent(this.player.position, this.playerTeam, 12);
        }
      },
      () => this.audio.playJump(),
      (intensity) => this.audio.playLand(intensity),
    );

    // Position camera before weapon raycasts so camera-center aim & muzzle check match current frame exactly
    const hSpeed = this.player.getHorizontalSpeed();
    const moveFactor = THREE.MathUtils.clamp(hSpeed / 5.4, 0, 1);
    const motion = this.settings.motionEffects;
    const bobOffset =
      this.player.grounded && hSpeed > 0.8 && this.weaponController.adsProgress < 0.1
        ? Math.sin(this.elapsedTime * (this.player.sprinting ? 11.5 : 7.8)) * 0.03 * motion * moveFactor
        : 0;

    this.camera.position.set(
      this.player.position.x,
      this.player.position.y + this.player.currentEyeHeight + bobOffset - this.player.landImpact * motion,
      this.player.position.z,
    );
    this.camera.rotation.set(
      this.player.pitch + THREE.MathUtils.degToRad(this.weaponController.recoil.pitchDeg),
      this.player.yaw + THREE.MathUtils.degToRad(this.weaponController.recoil.yawDeg),
      0,
    );
    this.camera.updateMatrixWorld();

    // Check close-range muzzle wall obstruction
    const activeDef = this.weaponController.getActiveDefinition();
    this.weaponController.muzzleBlocked = this.hitDetection.isMuzzleBlocked(
      this.camera,
      this.map.bulletMeshes,
      activeDef.muzzleCheckOffset,
    );

    // Step authoritative WeaponController state machine
    const weaponEvents = this.weaponController.step({
      dt,
      canAct: canCombat,
      wantsFire: !this.overlayOpen && (this.mouseFireHeld || this.touchInput.firing),
      wantsAds: !this.overlayOpen && this.touchInput.ads,
      spreadCtx: {
        horizontalSpeed: hSpeed,
        sprinting: this.player.sprinting,
        crouching: this.player.crouching,
        grounded: this.player.grounded,
      },
      autoReloadOnEmpty: this.mode === 'training',
    });

    // Smoothly interpolate ADS camera FOV
    const targetFov = THREE.MathUtils.lerp(72, activeDef.adsFov, this.weaponController.adsProgress);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // Resolve shot hit detection & VFX immediately when WeaponController fires
    if (weaponEvents.didFire && weaponEvents.firedDefinition) {
      const def = weaponEvents.firedDefinition;
      this.shotsFired += 1;
      this.weaponView.triggerFire(def.viewKickBack, def.viewKickUp);

      const muzzlePos = this.weaponView.getMuzzleWorldPosition(_vMuzzle);
      this.spawnSmokePuff(muzzlePos, 0.7);
      if (this.mode === 'online') {
        // Server-authoritative hit & damage validation: send shooter aim ray direction only!
        this.camera.getWorldDirection(this.onlineShotDir).normalize();
        const shotId = this.shotSeq++;
        this.onlineClient.sendFire(shotId, this.onlineShotDir.x, this.onlineShotDir.y, this.onlineShotDir.z);
        this.onlineRemoteTo.copy(this.camera.position).addScaledVector(this.onlineShotDir, Math.min(60, def.range));
        this.spawnTracer(muzzlePos, this.onlineRemoteTo);
      } else {
        if (this.mode === 'tactical5v5') {
          this.botManager.notifySoundEvent(this.player.position, this.playerTeam, 32);
        }

        const hit = this.hitDetection.castShot(
          this.camera,
          weaponEvents.spreadUsedDeg ?? this.weaponController.spread.currentDeg,
          def.range,
          def.muzzleCheckOffset,
          this.map.bulletMeshes,
          this.botManager.getHitboxes(),
          this.damageSystem,
          'player',
        );

        this.spawnTracer(muzzlePos, hit.point);

        if (hit.kind === 'actor' && hit.targetMeta) {
          this.spawnImpactSparks(hit.point, 5);
          this.damageSystem.applyDamage({
            shotId: this.shotSeq++,
            attackerId: 'player',
            attackerName: 'Sen',
            attackerTeam: this.playerTeam,
            targetId: hit.targetMeta.entityId,
            weaponName: def.name,
            baseDamage: def.damage,
            hitZone: hit.targetMeta.hitZone,
          });
        } else if (hit.kind === 'world') {
          this.spawnImpactSparks(hit.point, 4);
          this.spawnSmokePuff(hit.point, 0.9);
        }
      }
    }

    if (this.mode === 'online') {
      // Throttled position/angle sync + smooth remote player interpolation
      if (playerAlive) {
        this.onlineClient.sendInputState(
          this.player.position.x,
          this.player.position.y,
          this.player.position.z,
          this.player.yaw,
          this.player.pitch,
          this.player.crouching,
        );
      }
      this.remotePlayers.update(dt);
    } else {
      // Update offline bots & targets
      this.botManager.update(
        dt,
        this.roundManager.canCombatAct(),
        this.player.position,
        playerAlive,
        this.playerTeam,
        () => this.shotSeq++,
        (origin) => {
          const dist = origin.distanceTo(this.player.position);
          const att = THREE.MathUtils.clamp(1 - dist / 48, 0.08, 0.65);
          this.audio.playShot('mpt76k', att);
        },
        (from, to) => this.spawnTracer(from, to),
        this.player.crouching,
      );

      const aliveCounts = this.botManager.getAliveCounts(playerAlive, this.playerTeam);
      this.roundManager.update(dt, aliveCounts);
    }

    this.damageFlash = THREE.MathUtils.damp(this.damageFlash, 0, 4.5, dt);
    if (this.statusBannerTimer > 0) {
      this.statusBannerTimer = Math.max(0, this.statusBannerTimer - dt);
      if (this.statusBannerTimer <= 0) this.statusBanner = '';
    }
    if (this.squadCalloutTimer > 0) {
      this.squadCalloutTimer = Math.max(0, this.squadCalloutTimer - dt);
      if (this.squadCalloutTimer <= 0) this.squadCallout = '';
    }
    if (this.shopFeedbackTimer > 0) {
      this.shopFeedbackTimer = Math.max(0, this.shopFeedbackTimer - dt);
      if (this.shopFeedbackTimer <= 0) this.shopFeedback = null;
    }
    this.killFeed = this.killFeed.filter((k) => this.elapsedTime - k.timestamp < 5.5);

    // Update composite 3D weapon viewmodel animation
    this.weaponView.update(dt, {
      weaponId: this.weaponController.inventory.activeId,
      adsProgress: this.weaponController.adsProgress,
      reloadProgress: this.weaponController.getReloadProgress(),
      reloading: this.weaponController.state === 'reloading',
      switchProgress: this.weaponController.getSwitchProgress(),
      switching: this.weaponController.state === 'switching',
      inspectProgress: this.weaponController.getInspectProgress(),
      inspecting: this.weaponController.inspecting,
      moveSpeedNorm: moveFactor,
      sprinting: this.player.sprinting,
      grounded: this.player.grounded,
      motionScale: motion,
      time: this.elapsedTime,
      muzzleBlocked: this.weaponController.muzzleBlocked,
    });
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const slot = this.tracerPool.find((t) => t.life <= 0) ?? this.tracerPool[0];
    slot.positions[0] = from.x;
    slot.positions[1] = from.y;
    slot.positions[2] = from.z;
    slot.positions[3] = to.x;
    slot.positions[4] = to.y;
    slot.positions[5] = to.z;
    (slot.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    slot.line.visible = true;
    slot.mat.opacity = 0.85;
    slot.life = slot.maxLife;
  }

  private spawnImpactSparks(point: THREE.Vector3, count: number): void {
    let spawned = 0;
    for (const s of this.sparkPool) {
      if (s.life > 0) continue;
      s.mesh.position.copy(point);
      s.mesh.visible = true;
      s.mesh.scale.setScalar(0.8 + Math.random() * 0.55);
      s.vel.set((Math.random() - 0.5) * 4.5, Math.random() * 3.8 + 0.8, (Math.random() - 0.5) * 4.5);
      s.life = s.maxLife;
      spawned++;
      if (spawned >= count) break;
    }
  }

  private spawnSmokePuff(point: THREE.Vector3, scale: number): void {
    const slot = this.smokePool.find((s) => s.life <= 0);
    if (!slot) return;
    slot.mesh.position.copy(point);
    slot.mesh.visible = true;
    slot.startScale = scale;
    slot.mesh.scale.setScalar(scale * 0.65);
    slot.vel.set((Math.random() - 0.5) * 0.35, 0.55 + Math.random() * 0.3, (Math.random() - 0.5) * 0.35);
    slot.mat.opacity = 0.28;
    slot.life = slot.maxLife;
  }

  private updatePools(dt: number): void {
    for (const t of this.tracerPool) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) t.line.visible = false;
      else t.mat.opacity = (t.life / t.maxLife) * 0.85;
    }
    for (const s of this.sparkPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) s.mesh.visible = false;
      else {
        s.vel.y -= 14 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.scale.setScalar(Math.max(0.1, s.life / s.maxLife));
      }
    }
    for (const p of this.smokePool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) p.mesh.visible = false;
      else {
        const progress = 1 - p.life / p.maxLife;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(p.startScale * (0.65 + progress * 1.65));
        p.mat.opacity = 0.26 * (1 - progress);
      }
    }
  }

  private emitHud(): void {
    const playerEntity = this.damageSystem.getEntity('player');
    const def = this.weaponController.getActiveDefinition();
    const wState = this.weaponController.inventory.getActive();
    const targetSummary = this.botManager.getTargetsSummary();
    const isOnline = this.mode === 'online';
    const snap = this.onlineSnapshot;
    const aliveCounts = isOnline && snap
      ? {
          gunes: snap.players.filter((p) => p.team === 'gunes' && p.alive).length,
          ay: snap.players.filter((p) => p.team === 'ay' && p.alive).length,
        }
      : this.botManager.getAliveCounts(!!playerEntity?.alive, this.playerTeam);

    const radarBlips = isOnline && snap
      ? snap.players
          .filter((p) => p.alive && p.connected)
          .map((p) => ({
            id: p.id,
            x: p.id === this.onlinePlayerId ? this.player.position.x : p.x,
            z: p.id === this.onlinePlayerId ? this.player.position.z : p.z,
            team: p.team,
            isPlayer: p.id === this.onlinePlayerId,
            isDummy: false,
          }))
      : [
          ...this.botManager.getRadarBlips().map((b) => ({
            ...b,
            isPlayer: false,
          })),
          {
            id: 'player',
            x: this.player.position.x,
            z: this.player.position.z,
            team: this.playerTeam,
            isPlayer: true,
            isDummy: false,
          },
        ];

    const pStat = this.stats.getParticipant('player');
    const scoreboard: ScoreboardEntry[] = isOnline && snap
      ? snap.players
          .map((p) => ({
            id: p.id,
            name: p.connected ? p.name : `${p.name} (Koptu)`,
            team: p.team,
            isPlayer: p.id === this.onlinePlayerId,
            isBot: false,
            alive: p.alive,
            kills: p.kills,
            deaths: p.deaths,
            assists: 0,
            headshots: p.headshots,
            damageDealt: p.damageDealt,
            score: p.score,
            money: 0,
          }))
          .sort((a, b) => b.score - a.score || b.kills - a.kills)
      : this.mode === 'tactical5v5'
        ? this.stats.getScoreboard((id) => this.economy.getMoney(id))
        : [];

    this.onHudUpdate({
      screen: this.screen,
      mode: this.mode,
      roundPhase: isOnline && snap ? snap.roundPhase : this.roundManager.phase,
      roundNumber: isOnline && snap ? snap.roundNumber : this.roundManager.roundNumber,
      roundTimerSec: isOnline && snap ? snap.roundTimerSec : this.roundManager.timerSec,
      maxRoundsToWin: isOnline && snap ? snap.maxRoundsToWin : this.roundManager.maxRoundsToWin,
      scores: isOnline && snap ? { ...snap.scores } : { ...this.roundManager.scores },
      aliveCounts,
      winnerTeam: isOnline && snap ? snap.winnerTeam : this.roundManager.winnerTeam,
      lastRoundReason: isOnline && snap ? snap.lastRoundReason : this.roundManager.lastRoundReason,
      playerTeam: this.playerTeam,
      defendingTeam: this.roundManager.defendingTeam,
      sideSwapped: isOnline ? false : this.roundManager.sideSwapped,
      enableSideSwap: isOnline ? false : this.roundManager.enableSideSwap,
      canBuy: isOnline ? false : this.roundManager.canBuy(),
      playerMoney: isOnline ? 0 : this.economy.getMoney('player'),
      ownedWeapons: this.weaponController.inventory.getOwnedWeapons(),
      shopFeedback: this.shopFeedback,
      player: {
        hp: playerEntity?.hp ?? 0,
        maxHp: playerEntity?.maxHp ?? 100,
        armor: playerEntity?.armor ?? 0,
        hasHelmet: Boolean(playerEntity?.hasHelmet),
        alive: !!playerEntity?.alive,
        team: this.playerTeam,
        crouching: this.player.crouching,
        sprinting: this.player.sprinting,
        grounded: this.player.grounded,
        speed: this.player.getHorizontalSpeed(),
        adsProgress: this.weaponController.adsProgress,
        spreadDeg: this.weaponController.spread.currentDeg,
        kills: this.kills,
        deaths: this.deaths,
        assists: pStat?.assists ?? 0,
        hits: this.hits,
        headshots: this.headshots,
        shotsFired: this.shotsFired,
        x: this.player.position.x,
        z: this.player.position.z,
        yaw: this.player.yaw,
      },
      weapon: {
        id: def.id,
        name: def.name,
        category: def.category,
        state: this.weaponController.state,
        magAmmo: wState.magAmmo,
        magazineSize: def.magazineSize,
        reserveAmmo: wState.reserveAmmo,
        fireMode: wState.fireMode,
        reloading: this.weaponController.state === 'reloading',
        reloadProgress: this.weaponController.getReloadProgress(),
        switching: this.weaponController.state === 'switching',
        inspecting: this.weaponController.inspecting,
        muzzleBlocked: this.weaponController.muzzleBlocked,
      },
      targetsDown: targetSummary.down,
      targetsTotal: targetSummary.total,
      hitMarker: {
        type: this.hitMarkerType,
        seq: this.hitMarkerSeq,
      },
      damageFlash: this.damageFlash,
      killFeed: [...this.killFeed],
      pointerLocked: this.pointerLocked,
      isTouchDevice: this.isTouchDevice,
      fpsEstimate: this.fpsEstimate,
      radarBlips,
      lowAmmo: wState.magAmmo <= Math.ceil(def.magazineSize * 0.25),
      statusBanner: this.statusBanner,
      contextLost: this.contextLost,
      botDifficulty: this.botManager.getDifficulty(),
      botsPerTeam: this.botManager.getBotsPerTeam(),
      activeSquadCommand: this.botManager.getActiveSquadCommand(),
      squadCallout: this.squadCallout,
      scoreboard,
      matchSummary: this.matchSummary,
      online: {
        connectionState: this.onlineConnState,
        connectionLabel: this.onlineConnLabel,
        connectionDetail: this.onlineConnDetail,
        roomId: this.onlineRoomId,
        matchId: this.onlineMatchId,
        rttMs: this.onlineRttMs,
        playerCount: this.onlineSnapshot?.players.length ?? 0,
      },
    });
  }

  needsAmmoRefill(): boolean {
    return this.weaponController.inventory.needsAmmoRefill();
  }

  getRadarLayout(): { mapWidth: number; mapDepth: number; rects: RadarRect[] } {
    return {
      mapWidth: this.map.mapWidth,
      mapDepth: this.map.mapDepth,
      rects: this.map.radarRects,
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unsubscribeSettings();
    this.player.detachListeners();
    this.audio.dispose();

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    for (const t of this.tracerPool) {
      t.line.geometry.dispose();
      t.mat.dispose();
    }
    for (const p of this.smokePool) {
      p.mat.dispose();
    }
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.smokeGeo.dispose();

    if (this.scene.environment) {
      this.scene.environment.dispose();
      this.scene.environment = null;
    }
    this.onlineClient.disconnect(true);
    this.remotePlayers.dispose();
    this.botManager.dispose();
    this.weaponView.dispose();
    this.map.dispose();
    this.mats.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
