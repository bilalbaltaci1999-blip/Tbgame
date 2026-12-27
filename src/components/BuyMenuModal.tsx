import React, { useMemo, useState } from 'react';
import { Check, DollarSign, Play, Shield, ShoppingBag, X } from 'lucide-react';
import { ECONOMY_CONFIG, SHOP_CATEGORIES, SHOP_ITEM_ORDER } from '../game/MatchEconomy';
import { ShopCategory, ShopFeedback, ShopItemId, WeaponId } from '../game/types';
import { getWeaponDefinition } from '../game/WeaponDefinition';

interface BuyMenuModalProps {
  money: number;
  timerSec: number;
  canBuy: boolean;
  ownedWeapons: WeaponId[];
  activeWeaponId: WeaponId;
  currentArmor: number;
  hasHelmet: boolean;
  needsAmmo: boolean;
  feedback: ShopFeedback | null;
  onPurchase: (itemId: ShopItemId) => void;
  onSkipBuy: () => void;
  onClose: () => void;
}

function formatDiff(val: number, unit = ''): string {
  if (val === 0) return '—';
  const sign = val > 0 ? '+' : '';
  const rounded = Number.isInteger(val) ? val.toString() : val.toFixed(2);
  return `${sign}${rounded}${unit}`;
}

export const BuyMenuModal: React.FC<BuyMenuModalProps> = ({
  money,
  timerSec,
  canBuy,
  ownedWeapons,
  activeWeaponId,
  currentArmor,
  hasHelmet,
  needsAmmo,
  feedback,
  onPurchase,
  onSkipBuy,
  onClose,
}) => {
  const [category, setCategory] = useState<ShopCategory>('all');
  const [compareWeaponId, setCompareWeaponId] = useState<WeaponId>(
    activeWeaponId === 'mpt76k' ? 'k9' : 'mpt76k',
  );

  const timer = Math.max(0, Math.ceil(timerSec));

  const visibleItems = useMemo(() => {
    return SHOP_ITEM_ORDER.filter((itemId) => {
      if (category === 'all') return true;
      return ECONOMY_CONFIG.items[itemId].category === category;
    });
  }, [category]);

  const equippedDef = getWeaponDefinition(activeWeaponId);
  const comparedDef = getWeaponDefinition(compareWeaponId);
  const equippedPrice = ECONOMY_CONFIG.items[activeWeaponId].price;
  const comparedPrice = ECONOMY_CONFIG.items[compareWeaponId].price;

  const isWeaponCategoryVisible =
    category === 'all' || category === 'rifles' || category === 'pistols';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/72 p-3 sm:p-4 safe-area-hud">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#10141a] border border-white/15 rounded-md text-[#eef1f3] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShoppingBag className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-wide leading-none text-white truncate">
                Ekipman Marketi
              </h2>
              <div className="text-[11px] text-white/60 mt-0.5 tabular-nums flex flex-wrap items-center gap-2">
                <span>{canBuy ? `Satın alma süresi: ${timer} sn` : 'Satın alma süresi doldu'}</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="text-sky-300/90">
                  Zırh: {currentArmor}
                </span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className={hasHelmet ? 'text-emerald-300/95' : 'text-white/45'}>
                  {hasHelmet ? 'Kask: Takılı' : 'Kask: Yok'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 sm:px-3 py-1.5 rounded bg-emerald-950/65 border border-emerald-500/40 flex items-center gap-1 font-mono text-sm font-bold tabular-nums text-emerald-300">
              <DollarSign className="w-4 h-4" />
              {money}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Marketi kapat"
              className="w-10 h-10 rounded hover:bg-white/10 flex items-center justify-center text-white/75"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Category Tabs (Android horizontal scroll friendly) */}
        <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-white/10 overflow-x-auto shrink-0">
          {SHOP_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`h-9 px-3 rounded text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${
                  active
                    ? 'bg-amber-600/90 border-amber-400/60 text-white'
                    : 'bg-[#161c24] border-white/12 text-white/70 hover:bg-[#1e2631] hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* Item Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {visibleItems.map((itemId) => {
              const item = ECONOMY_CONFIG.items[itemId];
              const wDef = item.weaponId ? getWeaponDefinition(item.weaponId) : null;
              const isWeaponOwned = item.weaponId ? ownedWeapons.includes(item.weaponId) : false;
              const isEquipped = item.weaponId === activeWeaponId;
              const isOwned =
                isWeaponOwned ||
                (itemId === 'armor' && currentArmor >= 100) ||
                (itemId === 'helmet' && hasHelmet) ||
                (itemId === 'ammo' && !needsAmmo);
              const canAfford = money >= item.price;
              const disabled = !canBuy || isOwned || !canAfford;

              const ownedLabel =
                itemId === 'helmet'
                  ? 'Takılı'
                  : itemId === 'armor' || itemId === 'ammo'
                    ? 'Dolu'
                    : isEquipped
                      ? 'Elde'
                      : 'Envanterde';

              const isCompared = item.weaponId === compareWeaponId;

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (item.weaponId) setCompareWeaponId(item.weaponId);
                  }}
                  className={`flex flex-col justify-between rounded border p-3.5 transition-colors ${
                    isCompared
                      ? 'border-amber-400/55 bg-[#1b222c]'
                      : 'border-white/12 bg-[#161c24]'
                  } ${item.weaponId ? 'cursor-pointer' : ''}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/85">
                        {item.categoryLabel}
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums text-emerald-300">
                        ${item.price}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1">
                      <div className="font-display text-lg font-bold text-white leading-tight">
                        {item.name}
                      </div>
                      {itemId === 'helmet' && (
                        <Shield className={`w-4 h-4 ${hasHelmet ? 'text-emerald-400' : 'text-white/35'}`} />
                      )}
                    </div>

                    <div className="text-[11px] text-white/62 mt-0.5 leading-snug">
                      {item.description}
                    </div>

                    {/* Real WeaponDefinition stats on weapon cards */}
                    {wDef && (
                      <div className="mt-2.5 pt-2 border-t border-white/10 grid grid-cols-3 gap-x-2 gap-y-1 text-[10px] tabular-nums">
                        <div>
                          <span className="text-white/45 block">Hasar</span>
                          <span className="font-mono font-semibold text-white">{wDef.damage}</span>
                        </div>
                        <div>
                          <span className="text-white/45 block">Atış Hızı</span>
                          <span className="font-mono font-semibold text-white">{wDef.fireRateRpm} RPM</span>
                        </div>
                        <div>
                          <span className="text-white/45 block">Şarjör</span>
                          <span className="font-mono font-semibold text-white">
                            {wDef.magazineSize}/{wDef.startingReserveAmmo}
                          </span>
                        </div>
                        <div>
                          <span className="text-white/45 block">Doldurma</span>
                          <span className="font-mono font-semibold text-white">{wDef.reloadTimeSec.toFixed(2)} sn</span>
                        </div>
                        <div>
                          <span className="text-white/45 block">Maks. Tepme</span>
                          <span className="font-mono font-semibold text-white">{wDef.maxRecoilPitchDeg.toFixed(1)}°</span>
                        </div>
                        <div>
                          <span className="text-white/45 block">Menzil</span>
                          <span className="font-mono font-semibold text-white">{wDef.range} m</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPurchase(item.id);
                    }}
                    className={`mt-3 h-10 w-full rounded text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      isOwned
                        ? 'bg-emerald-900/45 border border-emerald-500/35 text-emerald-300 cursor-default'
                        : !canBuy
                          ? 'bg-white/8 text-white/40 cursor-not-allowed'
                          : canAfford
                            ? 'bg-amber-600 hover:bg-amber-500 text-white'
                            : 'bg-red-950/45 border border-red-500/35 text-red-300/85 cursor-not-allowed'
                    }`}
                  >
                    {isOwned ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {ownedLabel}
                      </>
                    ) : !canBuy ? (
                      'Süre Doldu'
                    ) : canAfford ? (
                      `Satın Al · $${item.price}`
                    ) : (
                      'Yetersiz Bakiye'
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Real Weapon Comparison Table (Selected vs Currently Equipped) */}
          {isWeaponCategoryVisible && (
            <div className="rounded border border-white/12 bg-[#141920] p-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                  Silah Karşılaştırması
                </div>
                <div className="text-[11px] text-white/55">
                  Elde: <span className="text-white font-semibold">{equippedDef.name}</span>
                  <span aria-hidden="true" className="mx-1.5 text-white/25">vs</span>
                  Seçili: <span className="text-amber-300 font-semibold">{comparedDef.name}</span>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-[11px] tabular-nums">
                {[
                  {
                    label: 'Hasar',
                    val: `${comparedDef.damage}`,
                    diff: comparedDef.damage - equippedDef.damage,
                    unit: '',
                    higherBetter: true,
                  },
                  {
                    label: 'Atış Hızı',
                    val: `${comparedDef.fireRateRpm} RPM`,
                    diff: comparedDef.fireRateRpm - equippedDef.fireRateRpm,
                    unit: '',
                    higherBetter: true,
                  },
                  {
                    label: 'Şarjör',
                    val: `${comparedDef.magazineSize}`,
                    diff: comparedDef.magazineSize - equippedDef.magazineSize,
                    unit: '',
                    higherBetter: true,
                  },
                  {
                    label: 'Doldurma',
                    val: `${comparedDef.reloadTimeSec.toFixed(2)} sn`,
                    diff: Number((comparedDef.reloadTimeSec - equippedDef.reloadTimeSec).toFixed(2)),
                    unit: ' sn',
                    higherBetter: false,
                  },
                  {
                    label: 'Maks. Tepme',
                    val: `${comparedDef.maxRecoilPitchDeg.toFixed(1)}°`,
                    diff: Number((comparedDef.maxRecoilPitchDeg - equippedDef.maxRecoilPitchDeg).toFixed(1)),
                    unit: '°',
                    higherBetter: false,
                  },
                  {
                    label: 'Fiyat',
                    val: `$${comparedPrice}`,
                    diff: comparedPrice - equippedPrice,
                    unit: '',
                    higherBetter: false,
                  },
                ].map((row) => {
                  const isGood = row.higherBetter ? row.diff > 0 : row.diff < 0;
                  const isBad = row.higherBetter ? row.diff < 0 : row.diff > 0;
                  return (
                    <div key={row.label} className="flex items-center justify-between gap-2">
                      <span className="text-white/50">{row.label}</span>
                      <span className="font-mono">
                        <span className="text-white/90 font-semibold">{row.val}</span>{' '}
                        {row.diff !== 0 && (
                          <span className={isGood ? 'text-emerald-400' : isBad ? 'text-red-400' : 'text-white/45'}>
                            ({formatDiff(row.diff, row.unit)})
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Honest scope note — no fake unavailable categories */}
          <div className="text-[11px] text-white/45 leading-snug">
            Yalnızca oyun motorunda aktif olarak çalışan silah ve ekipmanlar listelenir.
          </div>

          {feedback && (
            <div
              className={`px-3 py-2 rounded border text-xs font-semibold ${
                feedback.ok
                  ? 'bg-emerald-950/55 border-emerald-500/40 text-emerald-200'
                  : 'bg-red-950/55 border-red-500/40 text-red-200'
              }`}
            >
              {feedback.message}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between gap-2 shrink-0 bg-[#0d1116]">
          {canBuy ? (
            <button
              type="button"
              onClick={() => {
                onSkipBuy();
                onClose();
              }}
              className="h-10 px-4 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Hazırım · Raundu Başlat
            </button>
          ) : (
            <span className="text-[11px] text-white/50">Savaş devam ediyor</span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded bg-[#1a222c] hover:bg-[#242f3d] border border-white/15 text-xs font-semibold text-white transition-colors"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
