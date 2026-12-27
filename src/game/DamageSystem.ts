import { DamageEvent, EntityHealthState, HitZone, TeamId } from './types';

export interface ApplyDamageInput {
  shotId: number;
  attackerId: string;
  attackerName: string;
  attackerTeam: TeamId;
  targetId: string;
  weaponName: string;
  baseDamage: number;
  hitZone: HitZone;
  allowFriendlyFire?: boolean;
}

const HIT_ZONE_MULTIPLIER: Record<HitZone, number> = {
  head: 2.5,
  torso: 1.0,
  limb: 0.75,
};

/**
 * Centralized single source of truth for health, armor, damage calculation,
 * hit deduplication per shot ID, and kill-once guarantees.
 */
export class DamageSystem {
  private entities = new Map<string, EntityHealthState>();
  private processedShots = new Set<string>();
  private onDamageCallbacks = new Set<(event: DamageEvent) => void>();
  private onDeathCallbacks = new Set<(target: EntityHealthState, event: DamageEvent) => void>();

  registerEntity(entity: EntityHealthState): void {
    this.entities.set(entity.id, { ...entity });
  }

  unregisterEntity(id: string): void {
    this.entities.delete(id);
  }

  getEntity(id: string): EntityHealthState | undefined {
    const e = this.entities.get(id);
    return e ? { ...e } : undefined;
  }

  getAllEntities(): EntityHealthState[] {
    return Array.from(this.entities.values()).map((e) => ({ ...e }));
  }

  resetEntity(id: string, hp = 100, armor = 50, hasHelmet?: boolean): void {
    const existing = this.entities.get(id);
    if (!existing) return;
    existing.hp = Math.max(1, hp);
    existing.maxHp = Math.max(1, hp);
    existing.armor = Math.max(0, Math.min(100, armor));
    if (typeof hasHelmet === 'boolean') {
      existing.hasHelmet = hasHelmet;
    }
    existing.alive = true;
  }

  setHelmet(id: string, hasHelmet: boolean): void {
    const existing = this.entities.get(id);
    if (!existing) return;
    existing.hasHelmet = hasHelmet;
  }

  applyDamage(input: ApplyDamageInput): DamageEvent | null {
    const target = this.entities.get(input.targetId);
    if (!target || !target.alive) return null;

    // Prevent same shot ID from damaging the same target twice
    const dedupKey = `${input.shotId}:${input.targetId}`;
    if (this.processedShots.has(dedupKey)) return null;
    this.processedShots.add(dedupKey);
    if (this.processedShots.size > 400) {
      // Bound memory growth cleanly
      const firstKey = this.processedShots.values().next().value;
      if (firstKey !== undefined) this.processedShots.delete(firstKey);
    }

    // Friendly fire guard (dummies are always valid targets)
    if (!input.allowFriendlyFire && !target.isDummy && target.team === input.attackerTeam && target.id !== input.attackerId) {
      return null;
    }

    const mult = HIT_ZONE_MULTIPLIER[input.hitZone];
    let effectiveMult = mult;

    // Single non-stacking protective calculation:
    // - Helmet reduces headshot multiplier (2.5 -> 1.65)
    // - Vest (armor) absorbs a portion of torso damage
    if (input.hitZone === 'head' && target.hasHelmet) {
      effectiveMult = 1.65;
    }

    const rawDamage = Math.max(1, Math.round(input.baseDamage * effectiveMult));
    let hpDamage = rawDamage;

    if (input.hitZone === 'torso' && target.armor > 0) {
      const armorAbsorb = Math.min(target.armor, Math.round(rawDamage * 0.28));
      target.armor = Math.max(0, target.armor - armorAbsorb);
      hpDamage = Math.max(1, rawDamage - Math.round(armorAbsorb * 0.65));
    } else if (input.hitZone === 'head' && target.hasHelmet && target.armor > 0) {
      const helmetWear = Math.min(target.armor, 10);
      target.armor = Math.max(0, target.armor - helmetWear);
    }

    target.hp = Math.max(0, target.hp - hpDamage);
    const killed = target.hp <= 0;
    if (killed) {
      target.alive = false;
      target.hasHelmet = false;
    }

    const event: DamageEvent = {
      shotId: input.shotId,
      attackerId: input.attackerId,
      attackerName: input.attackerName,
      attackerTeam: input.attackerTeam,
      targetId: target.id,
      targetName: target.name,
      targetTeam: target.team,
      weaponName: input.weaponName,
      damageApplied: hpDamage,
      hitZone: input.hitZone,
      killed,
    };

    for (const cb of this.onDamageCallbacks) cb(event);
    if (killed) {
      for (const cb of this.onDeathCallbacks) cb({ ...target }, event);
    }
    return event;
  }

  onDamage(cb: (event: DamageEvent) => void): () => void {
    this.onDamageCallbacks.add(cb);
    return () => this.onDamageCallbacks.delete(cb);
  }

  onDeath(cb: (target: EntityHealthState, event: DamageEvent) => void): () => void {
    this.onDeathCallbacks.add(cb);
    return () => this.onDeathCallbacks.delete(cb);
  }

  clearShotHistory(): void {
    this.processedShots.clear();
  }

  clear(): void {
    this.entities.clear();
    this.processedShots.clear();
  }
}
