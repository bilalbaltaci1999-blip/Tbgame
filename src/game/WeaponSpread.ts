import { WeaponDefinition } from './types';

export interface SpreadContext {
  horizontalSpeed: number;
  sprinting: boolean;
  crouching: boolean;
  grounded: boolean;
  adsProgress: number; // 0..1
  burstShotIndex: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

/**
 * Pure, testable bullet spread calculator separating standing, walking,
 * sprinting, crouching, airborne, ADS, and burst progression modifiers.
 */
export class WeaponSpread {
  currentDeg = 0.4;

  computeTargetDeg(def: WeaponDefinition, ctx: SpreadContext): number {
    let target = def.baseSpreadDeg;

    if (ctx.sprinting && ctx.horizontalSpeed > 4.2) {
      target += def.sprintSpreadDeg;
    } else if (ctx.horizontalSpeed > 0.35) {
      const moveNorm = clamp(ctx.horizontalSpeed / 5.4, 0, 1);
      target += def.walkSpreadDeg * moveNorm;
    }

    if (!ctx.grounded) {
      target += def.airSpreadDeg;
    }

    if (ctx.crouching) {
      target *= def.crouchSpreadMultiplier;
    }

    const ads = clamp(ctx.adsProgress, 0, 1);
    target *= 1 + (def.adsSpreadMultiplier - 1) * ads;

    target += ctx.burstShotIndex * 0.13;
    return clamp(target, 0.08, def.maxSpreadDeg);
  }

  update(dt: number, def: WeaponDefinition, ctx: SpreadContext): number {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    const target = this.computeTargetDeg(def, ctx);
    this.currentDeg = damp(this.currentDeg, target, 16, safeDt);
    return this.currentDeg;
  }

  reset(def: WeaponDefinition): void {
    this.currentDeg = def.baseSpreadDeg;
  }
}
