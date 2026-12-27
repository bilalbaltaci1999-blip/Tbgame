import * as THREE from 'three';
import { AABBCollider, TouchInputState } from './types';

export interface PlayerMoveConfig {
  radius: number;
  standHeight: number;
  crouchHeight: number;
  standEyeHeight: number;
  crouchEyeHeight: number;
  walkSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  jumpVelocity: number;
  gravity: number;
  groundAccel: number;
  groundFriction: number;
  airAccel: number;
  stepHeight: number;
}

export const DEFAULT_PLAYER_CONFIG: PlayerMoveConfig = {
  radius: 0.38,
  standHeight: 1.82,
  crouchHeight: 1.18,
  standEyeHeight: 1.66,
  crouchEyeHeight: 1.06,
  walkSpeed: 5.4,
  sprintSpeed: 7.4,
  crouchSpeed: 3.1,
  jumpVelocity: 6.4,
  gravity: 18.0,
  groundAccel: 48.0,
  groundFriction: 11.5,
  airAccel: 14.0,
  stepHeight: 0.42,
};

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _wishDir = new THREE.Vector3();

/**
 * First-person player movement, sliding AABB collision, ramp slopes,
 * ceiling headroom checks on un-crouch, and camera-wall safety clamp.
 */
export class PlayerController {
  readonly position = new THREE.Vector3(0, 0, 21);
  readonly velocity = new THREE.Vector3();
  yaw = 0; // radians; 0 looks toward -Z
  pitch = 0; // radians; clamped +-85 deg

  crouching = false;
  sprinting = false;
  grounded = true;
  currentHeight: number;
  currentEyeHeight: number;
  landImpact = 0;

  private readonly cfg: PlayerMoveConfig;
  private stepAccum = 0;
  private wasGrounded = true;

  // Held keyboard states
  private keys = new Set<string>();
  private keyDownHandler: (e: KeyboardEvent) => void;
  private keyUpHandler: (e: KeyboardEvent) => void;
  private blurHandler: () => void;

  // One-shot keyboard action callbacks
  onReload?: () => void;
  onSwitchWeapon?: (slot?: number) => void;
  onToggleFireMode?: () => void;
  onInspect?: () => void;
  onPauseToggle?: () => void;

  constructor(cfg: PlayerMoveConfig = DEFAULT_PLAYER_CONFIG) {
    this.cfg = cfg;
    this.currentHeight = cfg.standHeight;
    this.currentEyeHeight = cfg.standEyeHeight;

    this.keyDownHandler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        if (e.code === 'Escape') this.onPauseToggle?.();
        return;
      }
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (e.code === 'KeyR') this.onReload?.();
        else if (e.code === 'Digit1') this.onSwitchWeapon?.(0);
        else if (e.code === 'Digit2') this.onSwitchWeapon?.(1);
        else if (e.code === 'KeyQ') this.onSwitchWeapon?.();
        else if (e.code === 'KeyB') this.onToggleFireMode?.();
        else if (e.code === 'KeyF') this.onInspect?.();
        else if (e.code === 'Escape') this.onPauseToggle?.();
      }
      this.keys.add(e.code);
    };

    this.keyUpHandler = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    this.blurHandler = () => {
      this.clearAllInputs();
    };
  }

  attachListeners(): void {
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);
    window.addEventListener('blur', this.blurHandler);
  }

  detachListeners(): void {
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);
    window.removeEventListener('blur', this.blurHandler);
    this.clearAllInputs();
  }

  clearAllInputs(): void {
    this.keys.clear();
  }

  spawnAt(x: number, y: number, z: number, yaw: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.crouching = false;
    this.sprinting = false;
    this.grounded = true;
    this.wasGrounded = true;
    this.currentHeight = this.cfg.standHeight;
    this.currentEyeHeight = this.cfg.standEyeHeight;
    this.landImpact = 0;
    this.stepAccum = 0;
  }

  applyLookDelta(deltaYaw: number, deltaPitch: number): void {
    this.yaw -= deltaYaw;
    const maxPitch = THREE.MathUtils.degToRad(84);
    this.pitch = THREE.MathUtils.clamp(this.pitch - deltaPitch, -maxPitch, maxPitch);
  }

  update(
    dt: number,
    colliders: AABBCollider[],
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    touch: TouchInputState,
    canMove: boolean,
    isAds: boolean,
    onStep: (sprinting: boolean) => void,
    onJump: () => void,
    onLand: (intensity: number) => void,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));
    this.landImpact = THREE.MathUtils.damp(this.landImpact, 0, 9.0, safeDt);

    // Crouch request + safe ceiling headroom check
    const wantsCrouch =
      canMove && (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight') || touch.crouching);

    if (wantsCrouch) {
      this.crouching = true;
    } else if (this.crouching) {
      // Only stand up if nothing blocks headroom above player
      if (!this.hasCeilingObstruction(colliders, this.cfg.standHeight)) {
        this.crouching = false;
      }
    }

    const targetHeight = this.crouching ? this.cfg.crouchHeight : this.cfg.standHeight;
    const targetEye = this.crouching ? this.cfg.crouchEyeHeight : this.cfg.standEyeHeight;
    this.currentHeight = THREE.MathUtils.damp(this.currentHeight, targetHeight, 14, safeDt);
    this.currentEyeHeight = THREE.MathUtils.damp(this.currentEyeHeight, targetEye, 14, safeDt);

    // Compute wish direction from keyboard + touch joystick
    let moveRight = 0;
    let moveFwd = 0;
    if (canMove) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveFwd += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveFwd -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveRight += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveRight -= 1;

      if (Math.abs(touch.moveX) > 0.05 || Math.abs(touch.moveY) > 0.05) {
        moveRight += touch.moveX;
        moveFwd += touch.moveY;
      }
    }

    const mag = Math.hypot(moveRight, moveFwd);
    if (mag > 1) {
      moveRight /= mag;
      moveFwd /= mag;
    }

    _fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _wishDir.set(0, 0, 0);
    _wishDir.addScaledVector(_fwd, moveFwd);
    _wishDir.addScaledVector(_right, moveRight);

    const isMoving = mag > 0.1;
    const wantsSprint =
      canMove &&
      isMoving &&
      !this.crouching &&
      !isAds &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || touch.sprintLock);
    this.sprinting = wantsSprint && moveFwd > 0.15;

    const maxSpeed = this.crouching
      ? this.cfg.crouchSpeed
      : isAds
        ? this.cfg.walkSpeed * 0.62
        : this.sprinting
          ? this.cfg.sprintSpeed
          : this.cfg.walkSpeed;

    // Horizontal acceleration & friction
    if (this.grounded) {
      if (isMoving) {
        const targetVx = _wishDir.x * maxSpeed;
        const targetVz = _wishDir.z * maxSpeed;
        const t = 1 - Math.exp(-this.cfg.groundAccel * safeDt * 0.25);
        this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, t);
        this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, t);
      } else {
        const drop = Math.exp(-this.cfg.groundFriction * safeDt);
        this.velocity.x *= drop;
        this.velocity.z *= drop;
        if (Math.hypot(this.velocity.x, this.velocity.z) < 0.04) {
          this.velocity.x = 0;
          this.velocity.z = 0;
        }
      }
    } else if (isMoving) {
      this.velocity.x += _wishDir.x * this.cfg.airAccel * safeDt;
      this.velocity.z += _wishDir.z * this.cfg.airAccel * safeDt;
      const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const airCap = Math.max(maxSpeed, this.cfg.sprintSpeed);
      if (hSpeed > airCap) {
        const scale = airCap / hSpeed;
        this.velocity.x *= scale;
        this.velocity.z *= scale;
      }
    }

    // Single jump (no air jump)
    const jumpPressed = this.keys.has('Space') || touch.jumpRequested;
    touch.jumpRequested = false;
    if (canMove && jumpPressed && this.grounded) {
      this.velocity.y = this.cfg.jumpVelocity;
      this.grounded = false;
      onJump();
    }

    // Gravity
    this.velocity.y -= this.cfg.gravity * safeDt;

    // Sub-step horizontal movement to prevent tunneling through thin walls
    const horizDist = Math.hypot(this.velocity.x, this.velocity.z) * safeDt;
    const steps = Math.max(1, Math.min(4, Math.ceil(horizDist / (this.cfg.radius * 0.55))));
    const subDt = safeDt / steps;
    for (let s = 0; s < steps; s++) {
      this.position.x += this.velocity.x * subDt;
      this.resolveHorizontalCollisions(colliders, 'x');
      this.position.z += this.velocity.z * subDt;
      this.resolveHorizontalCollisions(colliders, 'z');
    }

    // Clamp strictly inside playable courtyard bounds
    this.position.x = THREE.MathUtils.clamp(
      this.position.x,
      bounds.minX + this.cfg.radius,
      bounds.maxX - this.cfg.radius,
    );
    this.position.z = THREE.MathUtils.clamp(
      this.position.z,
      bounds.minZ + this.cfg.radius,
      bounds.maxZ - this.cfg.radius,
    );

    // Vertical & ramp/floor grounding
    this.position.y += this.velocity.y * safeDt;
    const floorY = this.getSupportHeightAt(this.position.x, this.position.z, this.position.y, colliders);
    if (this.position.y <= floorY + 0.04 && this.velocity.y <= 0) {
      const impactVel = -this.velocity.y;
      this.position.y = floorY;
      this.velocity.y = 0;
      this.grounded = true;
      if (!this.wasGrounded && impactVel > 2.2) {
        const norm = THREE.MathUtils.clamp((impactVel - 2.2) / 9.0, 0.25, 1.0);
        this.landImpact = norm * 0.14;
        onLand(norm);
      }
    } else if (this.position.y > floorY + 0.16) {
      this.grounded = false;
    }

    // Hard safety net: never fall below the world
    if (this.position.y < -0.5) {
      this.position.y = 0;
      this.velocity.y = 0;
      this.grounded = true;
    }

    // Footstep cadence
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && speed > 1.2) {
      this.stepAccum += speed * safeDt;
      const stepDist = this.sprinting ? 2.45 : this.crouching ? 1.8 : 2.15;
      if (this.stepAccum >= stepDist) {
        this.stepAccum -= stepDist;
        onStep(this.sprinting);
      }
    } else {
      this.stepAccum = 0;
    }

    this.wasGrounded = this.grounded;
  }

  getHorizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  private getSupportHeightAt(x: number, z: number, currentY: number, colliders: AABBCollider[]): number {
    let support = 0;
    const r = this.cfg.radius * 0.72;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (x + r < c.minX || x - r > c.maxX || z + r < c.minZ || z - r > c.maxZ) continue;

      if (c.isClimbableRamp && c.rampAxis === 'z') {
        const len = c.maxZ - c.minZ;
        const clampedZ = THREE.MathUtils.clamp(z, c.minZ, c.maxZ);
        const t = c.rampDir === -1 ? (c.maxZ - clampedZ) / len : (clampedZ - c.minZ) / len;
        const rampY = c.minY + t * (c.maxY - c.minY);
        if (rampY <= currentY + this.cfg.stepHeight + 0.35 && rampY > support) {
          support = rampY;
        }
        continue;
      }

      if (c.maxY <= currentY + this.cfg.stepHeight && c.maxY > support) {
        support = c.maxY;
      }
    }
    return support;
  }

  private hasCeilingObstruction(colliders: AABBCollider[], desiredHeight: number): boolean {
    const r = this.cfg.radius * 0.85;
    const footY = this.position.y + 0.08;
    const headY = this.position.y + desiredHeight;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.isClimbableRamp) continue;
      if (this.position.x + r <= c.minX || this.position.x - r >= c.maxX) continue;
      if (this.position.z + r <= c.minZ || this.position.z - r >= c.maxZ) continue;
      if (headY > c.minY && footY < c.maxY && c.minY > this.position.y + 0.3) {
        return true;
      }
    }
    return false;
  }

  private resolveHorizontalCollisions(colliders: AABBCollider[], axis: 'x' | 'z'): void {
    const r = this.cfg.radius;
    const footY = this.position.y + this.cfg.stepHeight;
    const headY = this.position.y + this.currentHeight;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.isClimbableRamp) continue;
      if (headY <= c.minY || footY >= c.maxY) continue;

      if (this.position.x + r > c.minX && this.position.x - r < c.maxX &&
          this.position.z + r > c.minZ && this.position.z - r < c.maxZ) {
        if (axis === 'x') {
          if (this.velocity.x > 0) {
            this.position.x = c.minX - r - 0.001;
          } else if (this.velocity.x < 0) {
            this.position.x = c.maxX + r + 0.001;
          } else {
            const pushL = Math.abs(this.position.x + r - c.minX);
            const pushR = Math.abs(c.maxX - (this.position.x - r));
            this.position.x = pushL < pushR ? c.minX - r - 0.001 : c.maxX + r + 0.001;
          }
          this.velocity.x = 0;
        } else {
          if (this.velocity.z > 0) {
            this.position.z = c.minZ - r - 0.001;
          } else if (this.velocity.z < 0) {
            this.position.z = c.maxZ + r + 0.001;
          } else {
            const pushN = Math.abs(this.position.z + r - c.minZ);
            const pushS = Math.abs(c.maxZ - (this.position.z - r));
            this.position.z = pushN < pushS ? c.minZ - r - 0.001 : c.maxZ + r + 0.001;
          }
          this.velocity.z = 0;
        }
      }
    }
  }
}
