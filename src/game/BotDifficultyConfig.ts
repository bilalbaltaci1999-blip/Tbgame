import { BotDifficulty } from './types';

export interface BotDifficultyProfile {
  id: BotDifficulty;
  label: string;
  visionRange: number;          // meters
  fovDeg: number;               // total horizontal cone degrees
  reactionTimeSec: number;      // human-like delay before opening fire
  baseAccuracy: number;         // close-range probability
  accuracyFalloffPerMeter: number;
  minAccuracy: number;
  maxAccuracy: number;
  burstLengthMin: number;
  burstLengthMax: number;
  burstPauseSec: number;
  coverChance: number;          // likelihood to seek cover when hurt/reloading
  retreatHpThreshold: number;   // HP below which bot prioritizes cover/retreat
  intelShareRadius: number;     // meters to alert nearby allies on spotting enemy
  soundHearRange: number;       // multiplier on gunshot/sprint hearing distance
  perceptionIntervalSec: number;// throttled raycast check interval (performance)
  moveSpeed: number;
  strafeSpeed: number;
  headshotChance: number;
}

/**
 * Balanced difficulty profiles.
 * Difficulty never inflates bot HP or grants wallhacks — it scales only
 * perception speed, human-like reaction delay, recoil discipline, and tactics.
 */
export const BOT_DIFFICULTY_PROFILES: Record<BotDifficulty, BotDifficultyProfile> = {
  easy: {
    id: 'easy',
    label: 'Kolay',
    visionRange: 27,
    fovDeg: 105,
    reactionTimeSec: 0.72,
    baseAccuracy: 0.34,
    accuracyFalloffPerMeter: 0.011,
    minAccuracy: 0.1,
    maxAccuracy: 0.34,
    burstLengthMin: 2,
    burstLengthMax: 3,
    burstPauseSec: 0.95,
    coverChance: 0.28,
    retreatHpThreshold: 25,
    intelShareRadius: 10,
    soundHearRange: 0.75,
    perceptionIntervalSec: 0.24,
    moveSpeed: 2.7,
    strafeSpeed: 1.4,
    headshotChance: 0.06,
  },
  medium: {
    id: 'medium',
    label: 'Orta',
    visionRange: 34,
    fovDeg: 124,
    reactionTimeSec: 0.42,
    baseAccuracy: 0.5,
    accuracyFalloffPerMeter: 0.01,
    minAccuracy: 0.16,
    maxAccuracy: 0.5,
    burstLengthMin: 2,
    burstLengthMax: 4,
    burstPauseSec: 0.68,
    coverChance: 0.6,
    retreatHpThreshold: 38,
    intelShareRadius: 15,
    soundHearRange: 1.0,
    perceptionIntervalSec: 0.16,
    moveSpeed: 3.1,
    strafeSpeed: 1.9,
    headshotChance: 0.12,
  },
  hard: {
    id: 'hard',
    label: 'Zor',
    visionRange: 40,
    fovDeg: 136,
    reactionTimeSec: 0.22,
    baseAccuracy: 0.66,
    accuracyFalloffPerMeter: 0.009,
    minAccuracy: 0.22,
    maxAccuracy: 0.64,
    burstLengthMin: 3,
    burstLengthMax: 5,
    burstPauseSec: 0.48,
    coverChance: 0.85,
    retreatHpThreshold: 48,
    intelShareRadius: 20,
    soundHearRange: 1.25,
    perceptionIntervalSec: 0.12,
    moveSpeed: 3.45,
    strafeSpeed: 2.25,
    headshotChance: 0.2,
  },
};

export function getBotDifficultyProfile(d: BotDifficulty): BotDifficultyProfile {
  return BOT_DIFFICULTY_PROFILES[d] ?? BOT_DIFFICULTY_PROFILES.medium;
}
