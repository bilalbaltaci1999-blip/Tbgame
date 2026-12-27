import { MatchSummary, RoundWinner, ScoreboardEntry, TeamId } from './types';

interface StatRecord {
  id: string;
  name: string;
  team: TeamId;
  isPlayer: boolean;
  isBot: boolean;
  alive: boolean;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damageDealt: number;
}

const ASSIST_DAMAGE_THRESHOLD = 25;

/**
 * Single authoritative match statistics, assist tracker, scoreboard, and MVP calculator.
 * Enforces unique participant IDs (never adds the same player to two teams).
 */
export class MatchStats {
  private records = new Map<string, StatRecord>();
  private roundDamage = new Map<string, Map<string, number>>();
  private deadThisRound = new Set<string>();

  resetMatch(): void {
    this.records.clear();
    this.roundDamage.clear();
    this.deadThisRound.clear();
  }

  registerParticipant(
    id: string,
    name: string,
    team: TeamId,
    isPlayer: boolean,
    isBot: boolean,
  ): void {
    if (this.records.has(id)) {
      const existing = this.records.get(id)!;
      existing.name = name;
      existing.team = team;
      existing.isPlayer = isPlayer;
      existing.isBot = isBot;
      return;
    }
    this.records.set(id, {
      id,
      name,
      team,
      isPlayer,
      isBot,
      alive: true,
      kills: 0,
      deaths: 0,
      assists: 0,
      headshots: 0,
      damageDealt: 0,
    });
  }

  startRound(): void {
    this.roundDamage.clear();
    this.deadThisRound.clear();
    for (const r of this.records.values()) {
      r.alive = true;
    }
  }

  recordDamage(attackerId: string, targetId: string, amount: number): void {
    if (amount <= 0 || attackerId === targetId) return;
    const attacker = this.records.get(attackerId);
    const target = this.records.get(targetId);
    if (!attacker || !target || attacker.team === target.team) return;

    attacker.damageDealt += Math.round(amount);

    let perTarget = this.roundDamage.get(targetId);
    if (!perTarget) {
      perTarget = new Map<string, number>();
      this.roundDamage.set(targetId, perTarget);
    }
    perTarget.set(attackerId, (perTarget.get(attackerId) ?? 0) + amount);
  }

  /**
   * Records a kill strictly once per victim per round and assigns assists based on real round damage.
   */
  recordKill(attackerId: string, victimId: string, headshot: boolean): boolean {
    if (this.deadThisRound.has(victimId)) return false;
    this.deadThisRound.add(victimId);

    const victim = this.records.get(victimId);
    if (victim) {
      victim.alive = false;
      victim.deaths += 1;
    }

    const attacker = this.records.get(attackerId);
    if (attacker && attackerId !== victimId && (!victim || attacker.team !== victim.team)) {
      attacker.kills += 1;
      if (headshot) attacker.headshots += 1;
    }

    // Assign assists strictly to teammates who dealt >= 25 real damage this round
    const contributors = this.roundDamage.get(victimId);
    if (contributors) {
      for (const [contribId, dmg] of contributors.entries()) {
        if (contribId === attackerId || dmg < ASSIST_DAMAGE_THRESHOLD) continue;
        const cRec = this.records.get(contribId);
        if (cRec && (!victim || cRec.team !== victim.team)) {
          cRec.assists += 1;
        }
      }
      this.roundDamage.delete(victimId);
    }
    return true;
  }

  getParticipant(id: string): StatRecord | undefined {
    const r = this.records.get(id);
    return r ? { ...r } : undefined;
  }

  getScoreboard(getMoney: (id: string) => number): ScoreboardEntry[] {
    const list: ScoreboardEntry[] = Array.from(this.records.values()).map((r) => ({
      ...r,
      score: r.kills * 2 + r.assists,
      money: getMoney(r.id),
    }));
    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return a.deaths - b.deaths;
    });
    return list;
  }

  buildMatchSummary(
    winnerTeam: RoundWinner,
    scores: Record<TeamId, number>,
    playerTeam: TeamId,
    playerShotsFired: number,
    playerHits: number,
    roundsPlayed: number,
    getMoney: (id: string) => number,
  ): MatchSummary {
    const scoreboard = this.getScoreboard(getMoney);
    const p = this.records.get('player');
    const mvp = scoreboard.length > 0 ? scoreboard[0] : null;
    const accuracyPct = playerShotsFired > 0 ? Math.round((playerHits / playerShotsFired) * 100) : 0;

    return {
      winnerTeam,
      scores: { ...scores },
      playerTeam,
      kills: p?.kills ?? 0,
      deaths: p?.deaths ?? 0,
      assists: p?.assists ?? 0,
      headshots: p?.headshots ?? 0,
      damageDealt: p?.damageDealt ?? 0,
      accuracyPct,
      mvp,
      scoreboard,
      roundsPlayed,
    };
  }
}
