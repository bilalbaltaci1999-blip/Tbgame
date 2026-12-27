import { WeaponDefinition, WeaponId } from './types';

/**
 * Centralized, data-driven weapon registry.
 * Add new weapons here without changing weapon controller, recoil, or damage code.
 */
export const WEAPON_DEFINITIONS: Record<WeaponId, WeaponDefinition> = {
  mpt76k: {
    id: 'mpt76k',
    name: 'MPT-76K',
    category: 'rifle',
    supportedModes: ['auto', 'semi'],
    defaultMode: 'auto',
    fireRateRpm: 600,
    magazineSize: 30,
    startingReserveAmmo: 90,
    reserveAmmoMax: 120,
    reloadTimeSec: 2.15,
    equipTimeSec: 0.42,
    damage: 34,
    range: 140,
    adsFov: 52,
    adsSpreadMultiplier: 0.34,
    adsRecoilMultiplier: 0.62,
    baseSpreadDeg: 0.4,
    walkSpreadDeg: 1.55,
    sprintSpreadDeg: 3.1,
    airSpreadDeg: 6.4,
    crouchSpreadMultiplier: 0.6,
    maxSpreadDeg: 8.5,
    firstShotRecoilMultiplier: 0.85,
    maxRecoilPitchDeg: 7.5,
    maxRecoilYawDeg: 4.0,
    recoilPitchPattern: [
      0.55, 0.72, 0.92, 1.05, 1.1, 0.98, 0.85, 0.72, 0.58, 0.42,
      0.34, 0.28, 0.24, 0.2, 0.2, 0.18, 0.18, 0.15, 0.15, 0.14,
      0.14, 0.12, 0.12, 0.12, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1,
    ],
    recoilYawPattern: [
      0.0, 0.08, -0.1, 0.18, 0.26, 0.32, 0.22, -0.08, -0.35, -0.48,
      -0.52, -0.42, -0.22, 0.1, 0.36, 0.5, 0.44, 0.28, 0.0, -0.28,
      -0.44, -0.38, -0.2, 0.05, 0.26, 0.35, 0.28, 0.1, -0.15, -0.25,
    ],
    recoilRecoveryRate: 7.8,
    muzzleCheckOffset: 0.48,
    viewKickBack: 0.055,
    viewKickUp: 0.018,
    penetrates: false,
  },
  k9: {
    id: 'k9',
    name: 'Sarsılmaz K9',
    category: 'pistol',
    supportedModes: ['semi'],
    defaultMode: 'semi',
    fireRateRpm: 390,
    magazineSize: 15,
    startingReserveAmmo: 60,
    reserveAmmoMax: 75,
    reloadTimeSec: 1.35,
    equipTimeSec: 0.26,
    damage: 28,
    range: 95,
    adsFov: 60,
    adsSpreadMultiplier: 0.42,
    adsRecoilMultiplier: 0.68,
    baseSpreadDeg: 0.5,
    walkSpreadDeg: 0.95,
    sprintSpreadDeg: 1.9,
    airSpreadDeg: 4.2,
    crouchSpreadMultiplier: 0.66,
    maxSpreadDeg: 5.8,
    firstShotRecoilMultiplier: 0.9,
    maxRecoilPitchDeg: 5.0,
    maxRecoilYawDeg: 2.8,
    recoilPitchPattern: [
      0.7, 0.85, 0.92, 0.85, 0.78, 0.72, 0.65, 0.6,
      0.56, 0.54, 0.52, 0.5, 0.5, 0.48, 0.48,
    ],
    recoilYawPattern: [
      0.0, 0.12, -0.14, 0.18, -0.16, 0.15, -0.18, 0.12,
      -0.15, 0.14, -0.12, 0.1, -0.12, 0.1, -0.08,
    ],
    recoilRecoveryRate: 10.5,
    muzzleCheckOffset: 0.34,
    viewKickBack: 0.042,
    viewKickUp: 0.028,
    penetrates: false,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['mpt76k', 'k9'];

export function getWeaponDefinition(id: WeaponId): WeaponDefinition {
  return WEAPON_DEFINITIONS[id];
}
