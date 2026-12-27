import { AudioManager } from './AudioManager';
import { WEAPON_ORDER, getWeaponDefinition } from './WeaponDefinition';
import { WeaponInventory } from './WeaponInventory';
import { WeaponRecoil } from './WeaponRecoil';
import { SpreadContext, WeaponSpread } from './WeaponSpread';
import { WeaponDefinition, WeaponId, WeaponState } from './types';

export interface WeaponStepInput {
  dt: number;
  canAct: boolean;         // Alive and round allows combat
  wantsFire: boolean;      // Mouse OR touch fire held
  wantsAds: boolean;       // Mouse right OR touch ADS active
  spreadCtx: Omit<SpreadContext, 'adsProgress' | 'burstShotIndex'>;
  autoReloadOnEmpty: boolean;
}

export interface WeaponStepEvents {
  didFire: boolean;
  firedDefinition?: WeaponDefinition;
  spreadUsedDeg?: number;
  recoilChanged: boolean;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

/**
 * Authoritative weapon state machine combining:
 * - WeaponInventory (ammo & per-weapon preservation)
 * - WeaponRecoil (deterministic camera recoil & recovery)
 * - WeaponSpread (stance/movement/air/ADS dispersion)
 * - Explicit state transitions: ready | firing | reloading | switching | ads | disabled
 *
 * Guarantees no double reloads, no firing while empty/switching/reloading/disabled,
 * strict RPM rate-limiting, semi-auto single-shot lock, and atomic cancel safety.
 */
export class WeaponController {
  readonly inventory = new WeaponInventory();
  readonly recoil = new WeaponRecoil();
  readonly spread = new WeaponSpread();

  state: WeaponState = 'ready';
  adsProgress = 0;
  inspecting = false;
  muzzleBlocked = false;

  private fireCooldown = 0;
  private firingFlashTimer = 0;
  private triggerConsumed = false;
  private reloadElapsed = 0;
  private reloadInPlayed = false;
  private reloadBoltPlayed = false;
  private switchElapsed = 0;
  private inspectElapsed = 0;
  private readonly audio: AudioManager;

  constructor(audio: AudioManager) {
    this.audio = audio;
    this.spread.reset(this.getActiveDefinition());
  }

  getActiveDefinition(): WeaponDefinition {
    return getWeaponDefinition(this.inventory.activeId);
  }

  getReloadProgress(): number {
    if (this.state !== 'reloading') return 0;
    const def = this.getActiveDefinition();
    return Math.min(1, this.reloadElapsed / Math.max(0.05, def.reloadTimeSec));
  }

  getSwitchProgress(): number {
    if (this.state !== 'switching') return 1;
    const def = this.getActiveDefinition();
    return Math.min(1, this.switchElapsed / Math.max(0.05, def.equipTimeSec));
  }

  getInspectProgress(): number {
    if (!this.inspecting) return 0;
    return Math.min(1, this.inspectElapsed / 1.7);
  }

  resetAll(ownedIds?: WeaponId[]): void {
    this.inventory.resetAll(ownedIds);
    this.recoil.resetAll();
    this.spread.reset(this.getActiveDefinition());
    this.state = 'ready';
    this.adsProgress = 0;
    this.inspecting = false;
    this.muzzleBlocked = false;
    this.fireCooldown = 0;
    this.firingFlashTimer = 0;
    this.triggerConsumed = false;
    this.reloadElapsed = 0;
    this.reloadInPlayed = false;
    this.reloadBoltPlayed = false;
    this.switchElapsed = 0;
    this.inspectElapsed = 0;
  }

  grantWeapon(id: WeaponId): void {
    this.cancelTransientActions();
    this.inventory.grantWeapon(id);
    this.recoil.resetBurst();
    this.spread.reset(this.getActiveDefinition());
    this.audio.playSwitchWeapon();
  }

  reloadingOrSwitching(): boolean {
    return this.state === 'reloading' || this.state === 'switching';
  }

  cancelTransientActions(): void {
    if (this.state === 'reloading') {
      // Atomic safety: cancelling reload never mutates ammo!
      this.reloadElapsed = 0;
      this.reloadInPlayed = false;
      this.reloadBoltPlayed = false;
      this.state = 'ready';
    }
    this.inspecting = false;
    this.inspectElapsed = 0;
    this.triggerConsumed = false;
  }

  requestReload(canAct: boolean): boolean {
    if (!canAct) return false;
    if (this.state === 'reloading' || this.state === 'switching' || this.state === 'disabled') {
      return false;
    }
    if (!this.inventory.canReload()) {
      return false;
    }
    this.state = 'reloading';
    this.reloadElapsed = 0;
    this.reloadInPlayed = false;
    this.reloadBoltPlayed = false;
    this.inspecting = false;
    this.inspectElapsed = 0;
    this.audio.playReloadStep('out');
    return true;
  }

  requestSwitch(canAct: boolean, slotIndex?: number): boolean {
    if (!canAct || this.state === 'disabled') return false;
    let targetId: WeaponId;
    if (typeof slotIndex === 'number' && WEAPON_ORDER[slotIndex]) {
      targetId = WEAPON_ORDER[slotIndex];
    } else {
      targetId = this.inventory.getAlternateId();
    }
    if (targetId === this.inventory.activeId || !this.inventory.hasWeapon(targetId)) return false;

    // Switching cancels any active reload safely WITHOUT altering ammo
    this.reloadElapsed = 0;
    this.reloadInPlayed = false;
    this.reloadBoltPlayed = false;
    this.inspecting = false;
    this.inspectElapsed = 0;
    this.triggerConsumed = false;

    this.inventory.setActive(targetId);
    this.recoil.resetBurst();
    this.spread.reset(this.getActiveDefinition());
    this.state = 'switching';
    this.switchElapsed = 0;
    this.fireCooldown = 0;
    this.audio.playSwitchWeapon();
    return true;
  }

  requestInspect(canAct: boolean): boolean {
    if (!canAct || this.state === 'reloading' || this.state === 'switching' || this.state === 'disabled') {
      return false;
    }
    this.inspecting = true;
    this.inspectElapsed = 0;
    return true;
  }

  toggleFireMode(): void {
    const prev = this.inventory.getActive().fireMode;
    const next = this.inventory.toggleFireMode();
    if (next !== prev) {
      this.audio.playEmptyClick();
    }
  }

  /**
   * Release trigger cleanly (used on pointerup / blur / pause).
   */
  releaseTrigger(): void {
    this.triggerConsumed = false;
  }

  step(input: WeaponStepInput): WeaponStepEvents {
    const dt = Math.max(0.0001, Math.min(0.05, input.dt));
    const def = this.getActiveDefinition();
    const wState = this.inventory.getActive();
    const events: WeaponStepEvents = {
      didFire: false,
      recoilChanged: false,
    };

    if (!input.canAct) {
      this.state = 'disabled';
      this.adsProgress = damp(this.adsProgress, 0, 14, dt);
      this.recoil.update(dt, def);
      this.spread.update(dt, def, {
        ...input.spreadCtx,
        adsProgress: this.adsProgress,
        burstShotIndex: this.recoil.shotIndex,
      });
      if (!input.wantsFire) this.triggerConsumed = false;
      return events;
    }

    if (this.state === 'disabled') {
      this.state = 'ready';
    }

    // Timers
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.firingFlashTimer = Math.max(0, this.firingFlashTimer - dt);

    // ADS interpolation (disabled while reloading or switching)
    const allowAds = this.state !== 'reloading' && this.state !== 'switching';
    const targetAds = allowAds && input.wantsAds ? 1 : 0;
    this.adsProgress = damp(this.adsProgress, targetAds, 14, dt);

    // Switching progression
    if (this.state === 'switching') {
      this.switchElapsed += dt;
      if (this.switchElapsed >= def.equipTimeSec) {
        this.switchElapsed = 0;
        this.state = this.adsProgress > 0.3 ? 'ads' : 'ready';
      }
    }

    // Reload progression (commits ammo atomically at completion)
    if (this.state === 'reloading') {
      this.reloadElapsed += dt;
      const p = this.getReloadProgress();
      if (p > 0.6 && !this.reloadInPlayed) {
        this.reloadInPlayed = true;
        this.audio.playReloadStep('in');
      }
      if (p > 0.85 && !this.reloadBoltPlayed) {
        this.reloadBoltPlayed = true;
        this.audio.playReloadStep('bolt');
      }
      if (this.reloadElapsed >= def.reloadTimeSec) {
        this.inventory.commitReload();
        this.reloadElapsed = 0;
        this.reloadInPlayed = false;
        this.reloadBoltPlayed = false;
        this.state = this.adsProgress > 0.3 ? 'ads' : 'ready';
      }
    }

    // Inspect animation timer
    if (this.inspecting) {
      this.inspectElapsed += dt;
      if (this.inspectElapsed >= 1.7) {
        this.inspecting = false;
        this.inspectElapsed = 0;
      }
    }

    // Update spread & recoil decay
    this.recoil.update(dt, def);
    const activeSpread = this.spread.update(dt, def, {
      ...input.spreadCtx,
      adsProgress: this.adsProgress,
      burstShotIndex: this.recoil.shotIndex,
    });

    // Trigger handling (semi-auto fires strictly once per press)
    if (!input.wantsFire) {
      this.triggerConsumed = false;
    }

    const canTrigger =
      this.state !== 'reloading' &&
      this.state !== 'switching' &&
      this.fireCooldown <= 0;

    if (input.wantsFire && canTrigger) {
      const allowedByMode = wState.fireMode === 'auto' || !this.triggerConsumed;
      if (allowedByMode) {
        if (wState.magAmmo <= 0) {
          this.audio.playEmptyClick();
          this.fireCooldown = 0.22;
          this.triggerConsumed = true;
          if (input.autoReloadOnEmpty && this.inventory.canReload()) {
            this.requestReload(true);
          }
        } else {
          this.inventory.consumeRound();
          this.fireCooldown = 60 / def.fireRateRpm;
          this.firingFlashTimer = 0.09;
          this.inspecting = false;
          this.triggerConsumed = true;
          this.state = 'firing';

          this.audio.playShot(def.id, 1);
          this.recoil.applyShot(def, this.adsProgress);

          events.didFire = true;
          events.firedDefinition = def;
          events.spreadUsedDeg = activeSpread;
          events.recoilChanged = true;

          if (wState.magAmmo === 0 && input.autoReloadOnEmpty && this.inventory.canReload()) {
            this.requestReload(true);
          }
        }
      }
    }

    // Settle firing state back to ads or ready
    if (this.state === 'firing' && this.firingFlashTimer <= 0) {
      this.state = this.adsProgress > 0.3 ? 'ads' : 'ready';
    } else if (this.state === 'ready' && this.adsProgress > 0.35) {
      this.state = 'ads';
    } else if (this.state === 'ads' && this.adsProgress < 0.2) {
      this.state = 'ready';
    }

    return events;
  }
}
