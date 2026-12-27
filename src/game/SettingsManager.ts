import { BotDifficulty, GameSettings, GraphicsQuality } from './types';

const STORAGE_KEY = 'turkish_battlegrounds_settings_v1';

const DEFAULT_SETTINGS: GameSettings = {
  sensitivity: 1.0,
  touchSensitivity: 1.25,
  masterVolume: 0.7,
  muted: false,
  graphicsQuality: 'medium',
  motionEffects: 0.7,
  showTouchControls: 'auto',
  autoSprintLock: false,
  botDifficulty: 'medium',
  botsPerTeam: 4,
  roundsToWin: 5,
  enableSideSwap: true,
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function isValidQuality(val: unknown): val is GraphicsQuality {
  return val === 'low' || val === 'medium' || val === 'high';
}

function isValidTouchMode(val: unknown): val is 'auto' | 'always' | 'off' {
  return val === 'auto' || val === 'always' || val === 'off';
}

function isValidDifficulty(val: unknown): val is BotDifficulty {
  return val === 'easy' || val === 'medium' || val === 'hard';
}

function normalizeRoundsToWin(val: unknown): number {
  if (val === 3 || val === 5 || val === 7) return val;
  return DEFAULT_SETTINGS.roundsToWin;
}

export class SettingsManager {
  private settings: GameSettings;
  private listeners = new Set<(s: GameSettings) => void>();

  constructor() {
    this.settings = this.load();
  }

  private load(): GameSettings {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return {
        sensitivity: clamp(
          typeof parsed.sensitivity === 'number' ? parsed.sensitivity : DEFAULT_SETTINGS.sensitivity,
          0.25,
          3.0,
        ),
        touchSensitivity: clamp(
          typeof parsed.touchSensitivity === 'number'
            ? parsed.touchSensitivity
            : DEFAULT_SETTINGS.touchSensitivity,
          0.4,
          3.0,
        ),
        masterVolume: clamp(
          typeof parsed.masterVolume === 'number' ? parsed.masterVolume : DEFAULT_SETTINGS.masterVolume,
          0,
          1,
        ),
        muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
        graphicsQuality: isValidQuality(parsed.graphicsQuality)
          ? parsed.graphicsQuality
          : DEFAULT_SETTINGS.graphicsQuality,
        motionEffects: clamp(
          typeof parsed.motionEffects === 'number' ? parsed.motionEffects : DEFAULT_SETTINGS.motionEffects,
          0,
          1,
        ),
        showTouchControls: isValidTouchMode(parsed.showTouchControls)
          ? parsed.showTouchControls
          : DEFAULT_SETTINGS.showTouchControls,
        autoSprintLock:
          typeof parsed.autoSprintLock === 'boolean'
            ? parsed.autoSprintLock
            : DEFAULT_SETTINGS.autoSprintLock,
        botDifficulty: isValidDifficulty(parsed.botDifficulty)
          ? parsed.botDifficulty
          : DEFAULT_SETTINGS.botDifficulty,
        botsPerTeam: Math.round(
          clamp(
            typeof parsed.botsPerTeam === 'number' ? parsed.botsPerTeam : DEFAULT_SETTINGS.botsPerTeam,
            2,
            4,
          ),
        ),
        roundsToWin: normalizeRoundsToWin(parsed.roundsToWin),
        enableSideSwap:
          typeof parsed.enableSideSwap === 'boolean'
            ? parsed.enableSideSwap
            : DEFAULT_SETTINGS.enableSideSwap,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  get(): GameSettings {
    return { ...this.settings };
  }

  update(patch: Partial<GameSettings>): GameSettings {
    const next: GameSettings = {
      ...this.settings,
      ...patch,
    };
    next.sensitivity = clamp(next.sensitivity, 0.25, 3.0);
    next.touchSensitivity = clamp(next.touchSensitivity, 0.4, 3.0);
    next.masterVolume = clamp(next.masterVolume, 0, 1);
    next.motionEffects = clamp(next.motionEffects, 0, 1);
    next.botsPerTeam = Math.round(clamp(next.botsPerTeam, 2, 4));
    if (!isValidQuality(next.graphicsQuality)) {
      next.graphicsQuality = DEFAULT_SETTINGS.graphicsQuality;
    }
    if (!isValidTouchMode(next.showTouchControls)) {
      next.showTouchControls = DEFAULT_SETTINGS.showTouchControls;
    }
    if (!isValidDifficulty(next.botDifficulty)) {
      next.botDifficulty = DEFAULT_SETTINGS.botDifficulty;
    }
    next.roundsToWin = normalizeRoundsToWin(next.roundsToWin);
    next.enableSideSwap = Boolean(next.enableSideSwap);
    this.settings = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage quota or private mode; continue safely in memory
    }
    for (const cb of this.listeners) {
      cb({ ...this.settings });
    }
    return this.get();
  }

  reset(): GameSettings {
    return this.update({ ...DEFAULT_SETTINGS });
  }

  subscribe(cb: (s: GameSettings) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
}
