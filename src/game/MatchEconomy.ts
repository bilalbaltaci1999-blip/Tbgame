import { BotDifficulty, ShopCategory, ShopItemId, TeamId, WeaponId } from './types';
import { getWeaponDefinition } from './WeaponDefinition';

export interface ShopItemDefinition {
  id: ShopItemId;
  name: string;
  category: ShopCategory;
  categoryLabel: 'Tüfekler' | 'Tabancalar' | 'Zırh & Ekipman' | 'Mühimmat';
  price: number;
  description: string;
  weaponId?: WeaponId;
}

export interface EconomyConfig {
  startingMoney: number;
  maxMoney: number;
  roundWinReward: number;
  roundLossReward: number;
  drawReward: number;
  killReward: number;
  headshotBonus: number;
  buyDurationSec: number;
  items: Record<ShopItemId, ShopItemDefinition>;
}

/**
 * Single centralized match economy configuration.
 * Contains ONLY real weapons, armor, helmet, and ammo supported by
 * WeaponDefinition.ts, WeaponInventory.ts, and DamageSystem.ts.
 */
export const ECONOMY_CONFIG: EconomyConfig = {
  startingMoney: 1600,
  maxMoney: 16000,
  roundWinReward: 2700,
  roundLossReward: 1700,
  drawReward: 1900,
  killReward: 300,
  headshotBonus: 100,
  buyDurationSec: 10.0,
  items: {
    mpt76k: {
      id: 'mpt76k',
      name: getWeaponDefinition('mpt76k').name,
      category: 'rifles',
      categoryLabel: 'Tüfekler',
      price: 2500,
      description: 'Otomatik/Tekli piyade tüfeği · 30 mermi şarjör',
      weaponId: 'mpt76k',
    },
    k9: {
      id: 'k9',
      name: getWeaponDefinition('k9').name,
      category: 'pistols',
      categoryLabel: 'Tabancalar',
      price: 500,
      description: 'Yarı otomatik yedek tabanca · 15 mermi şarjör',
      weaponId: 'k9',
    },
    armor: {
      id: 'armor',
      name: 'Balistik Yelek',
      category: 'armor',
      categoryLabel: 'Zırh & Ekipman',
      price: 650,
      description: 'Gövde vuruşlarında hasar azaltır · Zırhı 100 yapar',
    },
    helmet: {
      id: 'helmet',
      name: 'Balistik Kask',
      category: 'armor',
      categoryLabel: 'Zırh & Ekipman',
      price: 350,
      description: 'Kafa vuruşu çarpanını 2.5x yerine 1.65x seviyesine indirir',
    },
    ammo: {
      id: 'ammo',
      name: 'Mühimmat İkmali',
      category: 'ammo',
      categoryLabel: 'Mühimmat',
      price: 300,
      description: 'Mevcut silahların yedek mermisini azami seviyeye doldurur',
    },
  },
};

export const SHOP_ITEM_ORDER: ShopItemId[] = ['mpt76k', 'k9', 'armor', 'helmet', 'ammo'];

export const SHOP_CATEGORIES: Array<{ id: ShopCategory; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'rifles', label: 'Tüfekler' },
  { id: 'pistols', label: 'Tabancalar' },
  { id: 'armor', label: 'Zırh & Ekipman' },
  { id: 'ammo', label: 'Mühimmat' },
];

export interface PurchaseResult {
  ok: boolean;
  reason: string;
  itemId: ShopItemId;
  newBalance: number;
}

interface AccountState {
  money: number;
  team: TeamId;
  ownedWeapons: Set<WeaponId>;
  hasHelmet: boolean;
}

/**
 * Authoritative match economy ledger shared by player and bots.
 * Guarantees:
 * - Balances never go negative or exceed maxMoney.
 * - Round rewards are granted strictly once per round number.
 * - Duplicate/already-owned purchases never deduct money.
 * - Outside active buy window, purchases fail safely without side effects.
 */
export class MatchEconomy {
  private readonly config: EconomyConfig;
  private accounts = new Map<string, AccountState>();
  private awardedRounds = new Set<number>();

  constructor(config: EconomyConfig = ECONOMY_CONFIG) {
    this.config = config;
  }

  getConfig(): EconomyConfig {
    return this.config;
  }

  resetMatch(): void {
    this.accounts.clear();
    this.awardedRounds.clear();
  }

  registerParticipant(id: string, team: TeamId, startOwned: WeaponId[] = ['k9']): void {
    if (this.accounts.has(id)) {
      const existing = this.accounts.get(id)!;
      existing.team = team;
      return;
    }
    this.accounts.set(id, {
      money: this.config.startingMoney,
      team,
      ownedWeapons: new Set<WeaponId>(startOwned),
      hasHelmet: false,
    });
  }

  setParticipantTeam(id: string, team: TeamId): void {
    const acc = this.accounts.get(id);
    if (acc) acc.team = team;
  }

  getMoney(id: string): number {
    return this.accounts.get(id)?.money ?? 0;
  }

  getOwnedWeapons(id: string): WeaponId[] {
    const acc = this.accounts.get(id);
    return acc ? Array.from(acc.ownedWeapons) : ['k9'];
  }

  hasWeapon(id: string, weaponId: WeaponId): boolean {
    return this.accounts.get(id)?.ownedWeapons.has(weaponId) ?? false;
  }

  hasHelmet(id: string): boolean {
    return this.accounts.get(id)?.hasHelmet ?? false;
  }

  /**
   * On death, participant loses primary rifle and helmet (keeps sidearm) for next round.
   */
  onParticipantDied(id: string): void {
    const acc = this.accounts.get(id);
    if (!acc) return;
    acc.ownedWeapons.delete('mpt76k');
    acc.ownedWeapons.add('k9');
    acc.hasHelmet = false;
  }

  awardKill(attackerId: string, headshot: boolean): number {
    const acc = this.accounts.get(attackerId);
    if (!acc) return 0;
    const reward = this.config.killReward + (headshot ? this.config.headshotBonus : 0);
    acc.money = Math.min(this.config.maxMoney, acc.money + reward);
    return reward;
  }

  /**
   * Grants round-end win/loss/draw rewards strictly once per round number.
   */
  awardRoundEnd(roundNumber: number, winner: TeamId | 'draw'): boolean {
    if (this.awardedRounds.has(roundNumber)) return false;
    this.awardedRounds.add(roundNumber);

    for (const acc of this.accounts.values()) {
      const bonus =
        winner === 'draw'
          ? this.config.drawReward
          : acc.team === winner
            ? this.config.roundWinReward
            : this.config.roundLossReward;
      acc.money = Math.min(this.config.maxMoney, Math.max(0, acc.money + bonus));
    }
    return true;
  }

  /**
   * Attempts a validated purchase. Fails safely with zero mutation when denied.
   */
  purchase(
    id: string,
    itemId: ShopItemId,
    canBuyNow: boolean,
    ctx: { currentArmor: number; hasHelmet?: boolean; needsAmmo: boolean },
  ): PurchaseResult {
    const acc = this.accounts.get(id);
    if (!acc) {
      return { ok: false, reason: 'Oyuncu maç kaydında bulunamadı.', itemId, newBalance: 0 };
    }
    if (!canBuyNow) {
      return {
        ok: false,
        reason: 'Satın alma yalnızca hazırlık/satın alma aşamasında yapılabilir.',
        itemId,
        newBalance: acc.money,
      };
    }
    const item = this.config.items[itemId];
    if (!item) {
      return { ok: false, reason: 'Geçersiz ekipman.', itemId, newBalance: acc.money };
    }

    if (item.weaponId && acc.ownedWeapons.has(item.weaponId)) {
      return { ok: false, reason: `${item.name} zaten envanterde mevcut.`, itemId, newBalance: acc.money };
    }
    if (itemId === 'armor' && ctx.currentArmor >= 100) {
      return { ok: false, reason: 'Balistik yelek zaten tam durumda.', itemId, newBalance: acc.money };
    }
    if (itemId === 'helmet' && (acc.hasHelmet || ctx.hasHelmet)) {
      return { ok: false, reason: 'Balistik kask zaten takılı.', itemId, newBalance: acc.money };
    }
    if (itemId === 'ammo' && !ctx.needsAmmo) {
      return { ok: false, reason: 'Yedek mühimmat zaten dolu.', itemId, newBalance: acc.money };
    }
    if (acc.money < item.price) {
      return { ok: false, reason: `Yetersiz bakiye ($${item.price} gerekli).`, itemId, newBalance: acc.money };
    }

    acc.money = Math.max(0, acc.money - item.price);
    if (item.weaponId) {
      acc.ownedWeapons.add(item.weaponId);
    } else if (itemId === 'helmet') {
      acc.hasHelmet = true;
    }
    return {
      ok: true,
      reason: `${item.name} satın alındı.`,
      itemId,
      newBalance: acc.money,
    };
  }

  /**
   * Difficulty- and balance-aware bot buy decision using the exact same purchase() rules.
   * Bots do NOT buy the most expensive item blindly every round.
   */
  decideAndExecuteBotBuys(
    botId: string,
    difficulty: BotDifficulty,
    canBuyNow: boolean,
    ctx: { currentArmor: number; hasHelmet: boolean; needsAmmo: boolean },
    rng: () => number = Math.random,
  ): ShopItemId[] {
    const purchased: ShopItemId[] = [];
    if (!canBuyNow) return purchased;

    const money = this.getMoney(botId);
    const hasRifle = this.hasWeapon(botId, 'mpt76k');
    const hasHelm = this.hasHelmet(botId) || ctx.hasHelmet;

    // Economy thresholds vary cleanly by difficulty:
    // - easy: keeps eco buffer, buys rifle less aggressively, rarely buys helmet
    // - medium: balanced tactical economy
    // - hard: disciplined full-buy when able
    const rifleThreshold =
      difficulty === 'easy'
        ? this.config.items.mpt76k.price + 650
        : difficulty === 'medium'
          ? this.config.items.mpt76k.price
          : this.config.items.mpt76k.price;

    if (!hasRifle && money >= rifleThreshold) {
      const shouldEco = difficulty === 'easy' && rng() < 0.3;
      if (!shouldEco) {
        const res = this.purchase(botId, 'mpt76k', canBuyNow, ctx);
        if (res.ok) purchased.push('mpt76k');
      }
    }

    const armorThreshold =
      difficulty === 'easy'
        ? this.config.items.armor.price + 450
        : this.config.items.armor.price;

    if (ctx.currentArmor < 100 && this.getMoney(botId) >= armorThreshold) {
      const skipArmor = difficulty === 'easy' && rng() < 0.35;
      if (!skipArmor) {
        const res = this.purchase(botId, 'armor', canBuyNow, ctx);
        if (res.ok) purchased.push('armor');
      }
    }

    const helmetThreshold =
      difficulty === 'easy'
        ? 3600
        : difficulty === 'medium'
          ? 2900
          : this.config.items.helmet.price + 100;

    if (!hasHelm && this.getMoney(botId) >= helmetThreshold) {
      const buyHelmet = difficulty === 'hard' || (difficulty === 'medium' ? rng() < 0.75 : rng() < 0.25);
      if (buyHelmet) {
        const res = this.purchase(botId, 'helmet', canBuyNow, ctx);
        if (res.ok) purchased.push('helmet');
      }
    }

    if (ctx.needsAmmo && this.getMoney(botId) >= this.config.items.ammo.price) {
      const res = this.purchase(botId, 'ammo', canBuyNow, ctx);
      if (res.ok) purchased.push('ammo');
    }

    return purchased;
  }
}
