import { WeaponDefinition } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

/**
 * Pure, frame-rate independent recoil accumulator.
 * Strictly separated from bullet spread (WeaponSpread) so camera kick and
 * shot dispersion can be tuned and tested independently.
 */
export class WeaponRecoil {
  pitchDeg = 0;
  yawDeg = 0;
  shotIndex = 0;
  private resetTimer = 0;

  applyShot(def: WeaponDefinition, adsProgress: number): { deltaPitch: number; deltaYaw: number } {
    const idx = Math.min(def.recoilPitchPattern.length - 1, Math.floor(this.shotIndex));
    const isFirstShot = this.shotIndex < 0.5;
    const firstMult = isFirstShot ? def.firstShotRecoilMultiplier : 1.0;
    const adsMult = 1 + (def.adsRecoilMultiplier - 1) * clamp(adsProgress, 0, 1);

    const deltaPitch = def.recoilPitchPattern[idx] * firstMult * adsMult;
    const deltaYaw = def.recoilYawPattern[idx] * firstMult * adsMult;

    this.pitchDeg = clamp(this.pitchDeg + deltaPitch, -2.0, def.maxRecoilPitchDeg);
    this.yawDeg = clamp(this.yawDeg + deltaYaw, -def.maxRecoilYawDeg, def.maxRecoilYawDeg);
    this.shotIndex = Math.min(def.recoilPitchPattern.length, this.shotIndex + 1);
    this.resetTimer = 0.24;

    return { deltaPitch, deltaYaw };
  }

  update(dt: number, def: WeaponDefinition): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    if (this.resetTimer > 0) {
      this.resetTimer = Math.max(0, this.resetTimer - safeDt);
    } else if (this.shotIndex > 0) {
      this.shotIndex = Math.max(0, this.shotIndex - safeDt * 14);
    }
    this.pitchDeg = damp(this.pitchDeg, 0, def.recoilRecoveryRate, safeDt);
    this.yawDeg = damp(this.yawDeg, 0, def.recoilRecoveryRate, safeDt);
    if (Math.abs(this.pitchDeg) < 0.002) this.pitchDeg = 0;
    if (Math.abs(this.yawDeg) < 0.002) this.yawDeg = 0;
  }

  resetBurst(): void {
    this.shotIndex = 0;
    this.resetTimer = 0;
  }

  resetAll(): void {
    this.pitchDeg = 0;
    this.yawDeg = 0;
    this.shotIndex = 0;
    this.resetTimer = 0;
  }
}
