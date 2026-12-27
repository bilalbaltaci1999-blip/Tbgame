import { ECONOMY_CONFIG } from './MatchEconomy';
import { GameMode, getOppositeTeam, getTeamDisplayName, RoundPhase, RoundWinner, TeamId } from './types';

export interface RoundConfig {
  freezeDurationSec: number;
  buyDurationSec: number;
  liveDurationSec: number;
  roundEndDurationSec: number;
  sideSwapDurationSec: number;
  roundsToWin: number;
  enableSideSwap: boolean;
}

export const DEFAULT_ROUND_CONFIG: RoundConfig = {
  freezeDurationSec: 2.0,
  buyDurationSec: ECONOMY_CONFIG.buyDurationSec,
  liveDurationSec: 90.0,
  roundEndDurationSec: 3.2,
  sideSwapDurationSec: 2.8,
  roundsToWin: 5,
  enableSideSwap: true,
};

export interface RoundCallbacks {
  onPhaseChange: (phase: RoundPhase, roundNumber: number, reason: string) => void;
  onRoundResetEntities: () => void;
  onRoundEnd?: (roundNumber: number, winner: RoundWinner, reason: string) => void;
  onSideSwap?: (newDefendingTeam: TeamId) => void;
  onScoreChanged: (scores: Record<TeamId, number>) => void;
}

/**
 * Single authoritative round & competitive match state machine.
 * Transitions:
 *   warmup (training)
 *   freeze -> buy -> live -> round_end -> (side_swap ->) freeze ... -> match_end
 *
 * Guarantees:
 * - Zero double round finishes or double score increments.
 * - Side swap happens strictly once per match when enabled.
 * - Match end strictly locks combat, movement, and buying.
 */
export class RoundManager {
  mode: GameMode = 'training';
  phase: RoundPhase = 'warmup';
  roundNumber = 1;
  timerSec = 0;
  maxRoundsToWin = DEFAULT_ROUND_CONFIG.roundsToWin;
  scores: Record<TeamId, number> = { gunes: 0, ay: 0 };
  winnerTeam: RoundWinner | null = null;
  lastRoundReason = '';
  defendingTeam: TeamId = 'ay';
  sideSwapped = false;
  enableSideSwap = DEFAULT_ROUND_CONFIG.enableSideSwap;

  private config: RoundConfig = { ...DEFAULT_ROUND_CONFIG };
  private scoredThisRound = false;
  private cb: RoundCallbacks;

  constructor(cb: RoundCallbacks, config?: Partial<RoundConfig>) {
    this.cb = cb;
    if (config) this.applyConfig(config);
  }

  applyConfig(partial: Partial<RoundConfig>): void {
    this.config = {
      freezeDurationSec: Math.max(0.5, partial.freezeDurationSec ?? this.config.freezeDurationSec),
      buyDurationSec: Math.max(0, partial.buyDurationSec ?? this.config.buyDurationSec),
      liveDurationSec: Math.max(10, partial.liveDurationSec ?? this.config.liveDurationSec),
      roundEndDurationSec: Math.max(1.0, partial.roundEndDurationSec ?? this.config.roundEndDurationSec),
      sideSwapDurationSec: Math.max(1.0, partial.sideSwapDurationSec ?? this.config.sideSwapDurationSec),
      roundsToWin: Math.max(1, Math.min(13, Math.round(partial.roundsToWin ?? this.config.roundsToWin))),
      enableSideSwap: partial.enableSideSwap ?? this.config.enableSideSwap,
    };
    this.maxRoundsToWin = this.config.roundsToWin;
    this.enableSideSwap = this.config.enableSideSwap;
  }

  getConfig(): RoundConfig {
    return { ...this.config };
  }

  private getHalftimeAfterRound(): number {
    // e.g. roundsToWin=5 -> swap after round 4; roundsToWin=3 -> after round 2; roundsToWin=7 -> after round 6
    return Math.max(1, this.config.roundsToWin - 1);
  }

  startMatch(mode: GameMode, configOverride?: Partial<RoundConfig>): void {
    if (configOverride) this.applyConfig(configOverride);
    this.mode = mode;
    this.roundNumber = 1;
    this.scores = { gunes: 0, ay: 0 };
    this.winnerTeam = null;
    this.scoredThisRound = false;
    this.lastRoundReason = '';
    this.defendingTeam = 'ay';
    this.sideSwapped = false;
    this.maxRoundsToWin = this.config.roundsToWin;
    this.enableSideSwap = this.config.enableSideSwap;
    this.cb.onScoreChanged({ ...this.scores });

    if (mode === 'training') {
      this.phase = 'warmup';
      this.timerSec = 0;
      this.cb.onRoundResetEntities();
      this.cb.onPhaseChange('warmup', 1, 'Eğitim Poligonu');
    } else {
      this.beginRound(1);
    }
  }

  private beginRound(roundNo: number): void {
    this.roundNumber = roundNo;
    this.scoredThisRound = false;
    this.phase = 'freeze';
    this.timerSec = this.config.freezeDurationSec;
    this.lastRoundReason = '';
    this.cb.onRoundResetEntities();
    this.cb.onPhaseChange('freeze', this.roundNumber, `Raund ${this.roundNumber} · Hazırlık`);
  }

  canCombatAct(): boolean {
    if (this.mode === 'training') return true;
    return this.phase === 'live';
  }

  canMove(): boolean {
    if (this.mode === 'training') return true;
    return this.phase === 'live' || this.phase === 'round_end';
  }

  canBuy(): boolean {
    if (this.mode !== 'tactical5v5') return false;
    return this.phase === 'freeze' || this.phase === 'buy';
  }

  /**
   * Lets player jump directly from buy/freeze phase into live round when ready.
   */
  skipBuyPhase(): boolean {
    if (this.mode !== 'tactical5v5') return false;
    if (this.phase !== 'buy' && this.phase !== 'freeze') return false;
    this.phase = 'live';
    this.timerSec = this.config.liveDurationSec;
    this.cb.onPhaseChange('live', this.roundNumber, `Raund ${this.roundNumber} Başladı`);
    return true;
  }

  update(dt: number, aliveCounts: Record<TeamId, number>): void {
    if (this.mode === 'training') {
      this.timerSec += dt;
      return;
    }

    if (this.phase === 'match_end') return;

    this.timerSec = Math.max(0, this.timerSec - dt);

    if (this.phase === 'freeze') {
      if (this.timerSec <= 0) {
        if (this.config.buyDurationSec > 0) {
          this.phase = 'buy';
          this.timerSec = this.config.buyDurationSec;
          this.cb.onPhaseChange('buy', this.roundNumber, 'Satın Alma Aşaması');
        } else {
          this.phase = 'live';
          this.timerSec = this.config.liveDurationSec;
          this.cb.onPhaseChange('live', this.roundNumber, `Raund ${this.roundNumber} Başladı`);
        }
      }
      return;
    }

    if (this.phase === 'buy') {
      if (this.timerSec <= 0) {
        this.phase = 'live';
        this.timerSec = this.config.liveDurationSec;
        this.cb.onPhaseChange('live', this.roundNumber, `Raund ${this.roundNumber} Başladı`);
      }
      return;
    }

    if (this.phase === 'live') {
      if (aliveCounts.ay <= 0 && aliveCounts.gunes > 0) {
        this.finishRound('gunes', `${getTeamDisplayName('gunes')} Kazandı`);
      } else if (aliveCounts.gunes <= 0 && aliveCounts.ay > 0) {
        this.finishRound('ay', `${getTeamDisplayName('ay')} Kazandı`);
      } else if (aliveCounts.gunes <= 0 && aliveCounts.ay <= 0) {
        this.finishRound('draw', 'Berabere · Karşılıklı Eleme');
      } else if (this.timerSec <= 0) {
        this.finishRound(
          this.defendingTeam,
          `Süre Doldu · ${getTeamDisplayName(this.defendingTeam)} Savundu`,
        );
      }
      return;
    }

    if (this.phase === 'side_swap') {
      if (this.timerSec <= 0) {
        this.beginRound(this.roundNumber + 1);
      }
      return;
    }

    if (this.phase === 'round_end') {
      if (this.timerSec <= 0) {
        if (this.scores.gunes >= this.maxRoundsToWin) {
          this.phase = 'match_end';
          this.winnerTeam = 'gunes';
          this.lastRoundReason = `${getTeamDisplayName('gunes')} Maçı Kazandı`;
          this.cb.onPhaseChange('match_end', this.roundNumber, this.lastRoundReason);
        } else if (this.scores.ay >= this.maxRoundsToWin) {
          this.phase = 'match_end';
          this.winnerTeam = 'ay';
          this.lastRoundReason = `${getTeamDisplayName('ay')} Maçı Kazandı`;
          this.cb.onPhaseChange('match_end', this.roundNumber, this.lastRoundReason);
        } else if (
          this.config.enableSideSwap &&
          !this.sideSwapped &&
          this.roundNumber >= this.getHalftimeAfterRound()
        ) {
          this.sideSwapped = true;
          this.defendingTeam = getOppositeTeam(this.defendingTeam);
          this.phase = 'side_swap';
          this.timerSec = this.config.sideSwapDurationSec;
          this.lastRoundReason = 'Taraf Değişimi';
          this.cb.onSideSwap?.(this.defendingTeam);
          this.cb.onPhaseChange('side_swap', this.roundNumber, 'Taraf Değişimi!');
        } else {
          this.beginRound(this.roundNumber + 1);
        }
      }
    }
  }

  private finishRound(winner: RoundWinner, reason: string): void {
    if (this.phase !== 'live' || this.scoredThisRound) return;
    this.scoredThisRound = true;
    if (winner !== 'draw') {
      this.scores[winner] += 1;
      this.cb.onScoreChanged({ ...this.scores });
    }
    this.lastRoundReason = reason;
    this.phase = 'round_end';
    this.timerSec = this.config.roundEndDurationSec;
    this.cb.onRoundEnd?.(this.roundNumber, winner, reason);
    this.cb.onPhaseChange('round_end', this.roundNumber, reason);
  }
}
