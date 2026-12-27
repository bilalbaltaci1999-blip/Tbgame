import { FireMode, WeaponId, WeaponRuntimeState } from './types';
import { WEAPON_ORDER, getWeaponDefinition } from './WeaponDefinition';

/**
 * Pure ammo & weapon inventory state manager.
 * Guarantees:
 * - Each weapon preserves its own magAmmo, reserveAmmo, and fireMode across switches.
 * - Ammo never goes negative or exceeds magazineSize / reserveAmmoMax.
 * - Reloads transfer strictly the missing amount and refuse full-mag or empty-reserve reloads.
 * - Supports competitive match ownership (buy/keep/drop on death).
 */
export class WeaponInventory {
  private slots: Record<WeaponId, WeaponRuntimeState>;
  private owned = new Set<WeaponId>(['mpt76k', 'k9']);
  activeId: WeaponId = 'mpt76k';

  constructor() {
    this.slots = this.createInitialSlots();
  }

  private createInitialSlots(): Record<WeaponId, WeaponRuntimeState> {
    const mpt = getWeaponDefinition('mpt76k');
    const k9 = getWeaponDefinition('k9');
    return {
      mpt76k: {
        id: 'mpt76k',
        magAmmo: mpt.magazineSize,
        reserveAmmo: Math.min(mpt.startingReserveAmmo, mpt.reserveAmmoMax),
        fireMode: mpt.defaultMode,
      },
      k9: {
        id: 'k9',
        magAmmo: k9.magazineSize,
        reserveAmmo: Math.min(k9.startingReserveAmmo, k9.reserveAmmoMax),
        fireMode: k9.defaultMode,
      },
    };
  }

  resetAll(ownedIds: WeaponId[] = ['mpt76k', 'k9']): void {
    this.slots = this.createInitialSlots();
    this.setOwnedWeapons(ownedIds);
  }

  setOwnedWeapons(ownedIds: WeaponId[]): void {
    this.owned.clear();
    for (const id of ownedIds) {
      if (WEAPON_ORDER.includes(id)) this.owned.add(id);
    }
    if (this.owned.size === 0) {
      this.owned.add('k9');
    }
    if (!this.owned.has(this.activeId)) {
      this.activeId = this.owned.has('mpt76k') ? 'mpt76k' : Array.from(this.owned)[0];
    }
  }

  getOwnedWeapons(): WeaponId[] {
    return Array.from(this.owned);
  }

  hasWeapon(id: WeaponId): boolean {
    return this.owned.has(id);
  }

  grantWeapon(id: WeaponId): void {
    if (!WEAPON_ORDER.includes(id)) return;
    const def = getWeaponDefinition(id);
    this.owned.add(id);
    this.slots[id] = {
      id,
      magAmmo: def.magazineSize,
      reserveAmmo: Math.min(def.startingReserveAmmo, def.reserveAmmoMax),
      fireMode: def.defaultMode,
    };
    this.activeId = id;
  }

  needsAmmoRefill(): boolean {
    for (const id of this.owned) {
      const def = getWeaponDefinition(id);
      const s = this.slots[id];
      if (s.reserveAmmo < def.reserveAmmoMax) {
        return true;
      }
    }
    return false;
  }

  refillAllAmmo(): void {
    for (const id of this.owned) {
      const def = getWeaponDefinition(id);
      const s = this.slots[id];
      s.reserveAmmo = def.reserveAmmoMax;
    }
  }

  getActive(): WeaponRuntimeState {
    return this.slots[this.activeId];
  }

  getSlot(id: WeaponId): WeaponRuntimeState {
    return this.slots[id];
  }

  consumeRound(): boolean {
    const s = this.slots[this.activeId];
    if (s.magAmmo <= 0) return false;
    s.magAmmo -= 1;
    return true;
  }

  canReload(id: WeaponId = this.activeId): boolean {
    const s = this.slots[id];
    const def = getWeaponDefinition(id);
    return s.magAmmo < def.magazineSize && s.reserveAmmo > 0;
  }

  commitReload(id: WeaponId = this.activeId): number {
    const s = this.slots[id];
    const def = getWeaponDefinition(id);
    if (s.magAmmo >= def.magazineSize || s.reserveAmmo <= 0) return 0;
    const needed = def.magazineSize - s.magAmmo;
    const transferred = Math.min(needed, s.reserveAmmo);
    s.magAmmo += transferred;
    s.reserveAmmo = Math.max(0, s.reserveAmmo - transferred);
    return transferred;
  }

  setActive(id: WeaponId): boolean {
    if (!WEAPON_ORDER.includes(id) || !this.owned.has(id) || id === this.activeId) return false;
    this.activeId = id;
    return true;
  }

  getAlternateId(): WeaponId {
    const alt: WeaponId = this.activeId === 'mpt76k' ? 'k9' : 'mpt76k';
    return this.owned.has(alt) ? alt : this.activeId;
  }

  toggleFireMode(): FireMode {
    const s = this.slots[this.activeId];
    const def = getWeaponDefinition(this.activeId);
    if (def.supportedModes.length < 2) return s.fireMode;
    s.fireMode = s.fireMode === 'auto' ? 'semi' : 'auto';
    return s.fireMode;
  }

  syncFromServer(id: WeaponId, magAmmo: number, reserveAmmo: number): void {
    const def = getWeaponDefinition(id);
    const s = this.slots[id];
    s.magAmmo = Math.max(0, Math.min(def.magazineSize, magAmmo));
    s.reserveAmmo = Math.max(0, Math.min(def.reserveAmmoMax, reserveAmmo));
  }

  // Strictly for unit/integration testing edge cases (e.g. empty reserve ammo)
  setAmmoForTest(id: WeaponId, magAmmo: number, reserveAmmo: number): void {
    this.syncFromServer(id, magAmmo, reserveAmmo);
  }
}
