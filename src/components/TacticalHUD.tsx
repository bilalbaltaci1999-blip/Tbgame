import React, { useEffect, useState } from 'react';
import { Pause, RotateCcw, ShoppingBag, TableProperties } from 'lucide-react';
import { KIYI_DEPOSU_DEPTH, KIYI_DEPOSU_WIDTH, RadarRect } from '../game/MapBuilder';
import { HudSnapshot, TEAM_DISPLAY } from '../game/types';

interface TacticalHUDProps {
  hud: HudSnapshot;
  radarLayout?: { mapWidth: number; mapDepth: number; rects: RadarRect[] };
  showTouchControls: boolean;
  overlayOpen: boolean;
  onPause: () => void;
  onRestart: () => void;
  onRequestLock: () => void;
  onOpenBuyMenu: () => void;
  onOpenScoreboard: () => void;
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const TacticalHUD: React.FC<TacticalHUDProps> = ({
  hud,
  radarLayout,
  showTouchControls,
  overlayOpen,
  onPause,
  onRestart,
  onRequestLock,
  onOpenBuyMenu,
  onOpenScoreboard,
}) => {
  const [hitFlash, setHitFlash] = useState<'none' | 'normal' | 'headshot' | 'kill'>('none');

  useEffect(() => {
    if (hud.hitMarker.seq === 0 || hud.hitMarker.type === 'none') return;
    setHitFlash(hud.hitMarker.type);
    const id = window.setTimeout(() => setHitFlash('none'), 140);
    return () => window.clearTimeout(id);
  }, [hud.hitMarker.seq, hud.hitMarker.type]);

  const gapPx = Math.round(5 + hud.player.spreadDeg * 4.2);
  const hpPct = Math.max(0, Math.min(100, (hud.player.hp / Math.max(1, hud.player.maxHp)) * 100));
  const isCriticalHp = hud.player.hp > 0 && hud.player.hp <= 30;
  const accuracy =
    hud.player.shotsFired > 0 ? Math.round((hud.player.hits / hud.player.shotsFired) * 100) : 0;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none safe-area-hud flex flex-col justify-between">
      {/* Damage direction screen vignette */}
      {hud.damageFlash > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 120px rgba(210, 42, 34, ${Math.min(0.65, hud.damageFlash * 0.72)})`,
          }}
        />
      )}

      {/* Top Row: Radar (left) · Score & Timer (center) · Kill Feed & Pause (right) */}
      <div className="flex items-start justify-between gap-4 px-3 pt-2">
        {/* Compact Tactical Radar (1:1 Kıyı Deposu geometry) */}
        <div className="hidden sm:flex flex-col gap-1">
          {(() => {
            const mw = radarLayout?.mapWidth ?? KIYI_DEPOSU_WIDTH;
            const md = radarLayout?.mapDepth ?? KIYI_DEPOSU_DEPTH;
            const rects = radarLayout?.rects ?? [];
            return (
              <div className="relative w-32 h-28 rounded bg-[#0e1217]/86 border border-white/15 overflow-hidden">
                {/* Team spawn strips */}
                <div className="absolute inset-x-4 bottom-1 h-0.5 bg-[#dc4a3a]/65" />
                <div className="absolute inset-x-4 top-1 h-0.5 bg-[#3b8eea]/65" />
                {/* Mid road marker */}
                <div className="absolute left-1/2 top-1 bottom-1 w-4 -translate-x-1/2 bg-white/6" />
                {/* Real map footprint rects */}
                {rects.map((r) => {
                  const left = ((r.x - r.w / 2 + mw / 2) / mw) * 100;
                  const top = ((r.z - r.d / 2 + md / 2) / md) * 100;
                  const width = (r.w / mw) * 100;
                  const height = (r.d / md) * 100;
                  const cls =
                    r.kind === 'warehouse'
                      ? 'bg-[#8e553e]/35 border border-[#c98b70]/35'
                      : r.kind === 'platform'
                        ? 'bg-white/14 border border-white/25'
                        : r.kind === 'container'
                          ? 'bg-slate-400/45'
                          : r.kind === 'wall'
                            ? 'bg-stone-300/55'
                            : 'bg-stone-400/35';
                  return (
                    <div
                      key={r.id}
                      style={{
                        left: `${left}%`,
                        top: `${top}%`,
                        width: `${Math.max(1.2, width)}%`,
                        height: `${Math.max(1.2, height)}%`,
                      }}
                      className={`absolute ${cls}`}
                    />
                  );
                })}
                <div className="absolute left-[25%] top-1/2 -translate-x-1/2 -translate-y-1/2 text-[9px] font-mono font-bold text-amber-400/90">A</div>
                <div className="absolute left-[78%] top-1/2 -translate-x-1/2 -translate-y-1/2 text-[9px] font-mono font-bold text-sky-400/90">B</div>
                {hud.radarBlips.map((b) => {
                  const px = ((b.x + mw / 2) / mw) * 100;
                  const pz = ((b.z + md / 2) / md) * 100;
                  const color = b.isPlayer
                    ? '#f8fafc'
                    : b.isDummy
                      ? '#e05b46'
                      : b.team === 'gunes'
                        ? '#dc4a3a'
                        : '#3b8eea';
                  return (
                    <div
                      key={b.id}
                      style={{
                        left: `${Math.max(4, Math.min(96, px))}%`,
                        top: `${Math.max(4, Math.min(96, pz))}%`,
                        backgroundColor: color,
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${
                        b.isPlayer ? 'w-2.5 h-2.5 border border-black' : 'w-1.5 h-1.5'
                      }`}
                    />
                  );
                })}
              </div>
            );
          })()}
          <div className="text-[11px] text-white/65 tracking-wide flex items-center gap-2 font-mono tabular-nums">
            <span>Kıyı Deposu</span>
            <span aria-hidden="true">·</span>
            <span>{hud.fpsEstimate} FPS</span>
            {hud.mode === 'online' && hud.online && (
              <>
                <span aria-hidden="true">·</span>
                <span className={hud.online.connectionState === 'slow' ? 'text-orange-300' : 'text-emerald-300'}>
                  {hud.online.rttMs !== null ? `${hud.online.rttMs}ms` : '—'}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Center Match Scoreboard */}
        <div className="mx-auto flex flex-col items-center gap-1">
          <div className="flex items-center bg-[#0e1217]/88 border border-white/15 rounded overflow-hidden">
            {hud.mode === 'tactical5v5' || hud.mode === 'online' ? (
              <>
                <div className="px-3 py-1.5 bg-[#dc4a3a]/24 border-r border-white/10 text-center min-w-[68px]">
                  <div className="text-[10px] tracking-wider text-[#ff9185] font-semibold">
                    {TEAM_DISPLAY.gunes.shortName}
                  </div>
                  <div className="font-display text-2xl leading-none font-bold tabular-nums text-white">
                    {hud.scores.gunes}
                  </div>
                </div>
                <div className="px-3.5 py-1 text-center min-w-[96px]">
                  <div className="text-[10px] text-white/65 font-medium">
                    {hud.mode === 'online'
                      ? `ONL · ${hud.online?.roomId || 'ODA'} · R${hud.roundNumber}`
                      : `R${hud.roundNumber} · ${hud.roundPhase === 'buy' ? 'MARKET' : hud.roundPhase === 'freeze' ? 'HAZIR' : hud.roundPhase === 'side_swap' ? 'DEĞİŞİM' : hud.playerTeam === hud.defendingTeam ? 'SAVUN' : 'SALDIR'}`}
                  </div>
                  <div className="font-mono text-lg leading-tight font-semibold tabular-nums text-white">
                    {hud.mode === 'online' && hud.roundPhase === 'warmup'
                      ? 'BEKLENİYOR'
                      : formatTimer(hud.roundTimerSec)}
                  </div>
                  <div className="text-[10px] text-white/55 tabular-nums">
                    {hud.aliveCounts.gunes} v {hud.aliveCounts.ay}
                  </div>
                </div>
                <div className="px-3 py-1.5 bg-[#3b8eea]/24 border-l border-white/10 text-center min-w-[68px]">
                  <div className="text-[10px] tracking-wider text-[#7dbfff] font-semibold">
                    {TEAM_DISPLAY.ay.shortName}
                  </div>
                  <div className="font-display text-2xl leading-none font-bold tabular-nums text-white">
                    {hud.scores.ay}
                  </div>
                </div>
              </>
            ) : (
              <div className="px-4 py-1.5 flex items-center gap-4 text-xs">
                <div>
                  <span className="text-white/55 mr-1.5">Hedef</span>
                  <span className="font-mono font-semibold tabular-nums text-amber-300">
                    {hud.targetsDown}/{hud.targetsTotal}
                  </span>
                </div>
                <span aria-hidden="true" className="text-white/25">|</span>
                <div>
                  <span className="text-white/55 mr-1.5">İsabet</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{accuracy}%</span>
                </div>
                <span aria-hidden="true" className="text-white/25">|</span>
                <div>
                  <span className="text-white/55 mr-1.5">Kafa</span>
                  <span className="font-mono font-semibold tabular-nums text-white">{hud.player.headshots}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Quick Action Buttons (Market / Scoreboard / Pause) & Kill Feed */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {hud.mode === 'tactical5v5' && (
              <button
                type="button"
                onClick={onOpenBuyMenu}
                disabled={!hud.canBuy}
                title={hud.canBuy ? 'Ekipman marketini aç (E)' : 'Market yalnızca satın alma aşamasında açıktır'}
                aria-label="Ekipman marketini aç"
                className={`h-10 px-2.5 rounded border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  hud.canBuy
                    ? 'bg-emerald-900/75 border-emerald-500/55 text-emerald-200 hover:bg-emerald-800/80'
                    : 'bg-[#0e1217]/75 border-white/10 text-white/38 cursor-not-allowed'
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                <span className="hidden sm:inline">Market</span>
              </button>
            )}
            {(hud.mode === 'tactical5v5' || hud.mode === 'online') && (
              <button
                type="button"
                onClick={onOpenScoreboard}
                aria-label="Skor tablosunu aç"
                className="h-10 px-2.5 rounded bg-[#0e1217]/84 border border-white/20 text-white hover:bg-[#1a212a] text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <TableProperties className="w-4 h-4" />
                <span className="hidden sm:inline">Skor</span>
              </button>
            )}
            <button
              type="button"
              onClick={onPause}
              aria-label="Duraklat"
              className="w-10 h-10 rounded bg-[#0e1217]/84 border border-white/20 text-white hover:bg-[#1a212a] flex items-center justify-center transition-colors"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col items-end gap-1 max-w-[270px]">
            {hud.killFeed.map((entry) => (
              <div
                key={entry.id}
                className="px-2.5 py-1 rounded bg-[#0e1217]/84 border border-white/10 text-[11px] flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className={entry.killerTeam === 'gunes' ? 'text-[#ff9185] font-semibold' : 'text-[#7dbfff] font-semibold'}>
                  {entry.killerName}
                </span>
                <span className="text-white/45 font-mono text-[10px]">
                  {entry.weaponName}
                  {entry.headshot ? ' · KAFA' : ''}
                  {entry.friendlyFire ? ' · DOST' : ''}
                </span>
                <span className={entry.victimTeam === 'gunes' ? 'text-[#ff9185] font-semibold' : 'text-[#7dbfff] font-semibold'}>
                  {entry.victimName}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Center Dynamic Crosshair & Hitmarker */}
      {hud.player.alive && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <div className="relative w-0 h-0">
            {/* Center dot */}
            <div className="absolute -translate-x-1/2 -translate-y-1/2 w-[3px] h-[3px] rounded-full bg-white" />
            {/* Crosshair ticks expand dynamically with spread/recoil */}
            <div
              style={{ transform: `translate(-50%, calc(-100% - ${gapPx}px))` }}
              className="absolute w-[2px] h-[7px] bg-white/90"
            />
            <div
              style={{ transform: `translate(-50%, ${gapPx}px)` }}
              className="absolute w-[2px] h-[7px] bg-white/90"
            />
            <div
              style={{ transform: `translate(calc(-100% - ${gapPx}px), -50%)` }}
              className="absolute w-[7px] h-[2px] bg-white/90"
            />
            <div
              style={{ transform: `translate(${gapPx}px, -50%)` }}
              className="absolute w-[7px] h-[2px] bg-white/90"
            />

            {/* Hitmarker X flash */}
            {hitFlash !== 'none' && (
              <div className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6">
                <div
                  className={`absolute left-1/2 top-1/2 w-5 h-[2px] -translate-x-1/2 -translate-y-1/2 rotate-45 ${
                    hitFlash === 'headshot' || hitFlash === 'kill' ? 'bg-red-500' : 'bg-white'
                  }`}
                />
                <div
                  className={`absolute left-1/2 top-1/2 w-5 h-[2px] -translate-x-1/2 -translate-y-1/2 -rotate-45 ${
                    hitFlash === 'headshot' || hitFlash === 'kill' ? 'bg-red-500' : 'bg-white'
                  }`}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Round / Phase Status Banner */}
      {(hud.statusBanner || hud.roundPhase === 'match_end') && (
        <div className="fixed left-1/2 top-24 -translate-x-1/2 pointer-events-auto text-center">
          <div className="px-6 py-2.5 rounded bg-[#0e1217]/90 border border-white/20">
            <div className="font-display text-2xl font-bold tracking-wide text-white">
              {hud.statusBanner || (hud.winnerTeam === 'gunes' ? 'Güneş Takımı Kazandı' : 'Ay Takımı Kazandı')}
            </div>
            {hud.roundPhase === 'match_end' && (
              <div className="mt-2 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onRestart}
                  className="px-4 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Tekrar Oyna
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Squad radio callout */}
      {hud.mode === 'tactical5v5' && hud.squadCallout && !hud.statusBanner && hud.roundPhase !== 'match_end' && (
        <div className="fixed left-1/2 top-[76px] -translate-x-1/2 pointer-events-none">
          <div className="px-3.5 py-1 rounded bg-[#0e1217]/88 border border-amber-500/45 text-[11px] font-semibold text-amber-200 whitespace-nowrap">
            {hud.squadCallout}
          </div>
        </div>
      )}

      {/* Pointer lock prompt on desktop if cursor unlocked while playing (hidden when modal overlay open) */}
      {!showTouchControls && !overlayOpen && !hud.pointerLocked && hud.roundPhase !== 'match_end' && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 translate-y-12 pointer-events-auto">
          <button
            type="button"
            onClick={onRequestLock}
            className="px-4 py-2 rounded bg-[#0e1217]/88 border border-amber-500/60 text-xs font-semibold text-white hover:bg-[#1a2029]"
          >
            Fare Kilidi İçin Ekrana Tıklayın
          </button>
        </div>
      )}

      {/* Eliminated overlay */}
      {!hud.player.alive && hud.roundPhase !== 'match_end' && (
        <div className="fixed inset-x-0 top-1/2 -translate-y-1/2 flex justify-center pointer-events-none">
          <div className="px-5 py-2.5 rounded bg-[#0e1217]/88 border border-red-500/45 text-center">
            <div className="font-display text-2xl font-bold text-red-400 tracking-wide">ELENDİN</div>
            <div className="text-xs text-white/70 mt-0.5">Yeni raund bekleniyor...</div>
          </div>
        </div>
      )}

      {/* Bottom Row: Health/Armor (left) · Compact Desktop Keys (center) · Weapon & Ammo (right) */}
      <div className="flex items-end justify-between gap-4 px-3 pb-2">
        {/* Health, Armor & Match Money */}
        <div className="bg-[#0e1217]/86 border border-white/15 rounded px-3.5 py-2 min-w-[168px]">
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] text-white/55 font-medium">CAN</span>
              <span
                className={`font-display text-3xl leading-none font-bold tabular-nums ${
                  isCriticalHp ? 'text-red-400' : 'text-white'
                }`}
              >
                {hud.player.hp}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <div className="flex items-baseline gap-1">
                <span className="text-[10px] text-sky-300/80 font-medium">ZIRH</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-sky-200">
                  {hud.player.armor}
                </span>
                {hud.player.hasHelmet && (
                  <span className="text-[9px] font-semibold text-emerald-300/95 ml-0.5">+K</span>
                )}
              </div>
              {hud.mode === 'tactical5v5' && (
                <span className="font-mono text-xs font-bold tabular-nums text-emerald-300">
                  ${hud.playerMoney}
                </span>
              )}
            </div>
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-sm bg-white/12 overflow-hidden">
            <div
              className={`h-full transition-all duration-100 ${isCriticalHp ? 'bg-red-500' : 'bg-emerald-500'}`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
        </div>

        {/* Quiet desktop keybinding strip */}
        {!showTouchControls && (
          <div className="hidden lg:flex items-center gap-2.5 text-[11px] text-white/60 bg-[#0e1217]/72 px-3 py-1.5 rounded border border-white/10">
            <span>WASD</span>
            <span aria-hidden="true">·</span>
            <span>R Şarjör</span>
            <span aria-hidden="true">·</span>
            <span>1/2/Q Silah</span>
            <span aria-hidden="true">·</span>
            <span>B Mod</span>
            {hud.mode === 'tactical5v5' && (
              <>
                <span aria-hidden="true">·</span>
                <span>E Market</span>
                <span aria-hidden="true">·</span>
                <span>Tab Skor</span>
                <span aria-hidden="true">·</span>
                <span>V Emir</span>
              </>
            )}
          </div>
        )}

        {/* Weapon & Ammo Counter */}
        <div className="bg-[#0e1217]/86 border border-white/15 rounded px-3.5 py-2 min-w-[178px] text-right">
          <div className="flex items-center justify-end gap-2 text-[11px]">
            <span className="text-amber-300 font-semibold">
              {hud.weapon.fireMode === 'auto' ? 'OTO' : 'TEK'}
            </span>
            <span aria-hidden="true" className="text-white/30">·</span>
            <span className="text-white/85 font-semibold tracking-wide">{hud.weapon.name}</span>
          </div>
          <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
            <span
              className={`font-display text-3xl leading-none font-bold tabular-nums ${
                hud.lowAmmo ? 'text-red-400' : 'text-white'
              }`}
            >
              {hud.weapon.magAmmo}
            </span>
            <span className="font-mono text-sm text-white/50 tabular-nums">/ {hud.weapon.reserveAmmo}</span>
          </div>
          <div className="mt-0.5 text-[10px] tracking-wide text-white/55">
            {hud.weapon.state === 'reloading'
              ? 'Şarjör dolduruluyor...'
              : hud.weapon.state === 'switching'
                ? 'Silah değiştiriliyor...'
                : hud.weapon.muzzleBlocked
                  ? 'Namlu engele yakın'
                  : hud.weapon.state === 'ads'
                    ? 'Nişan Modu'
                    : hud.weapon.magAmmo === 0
                      ? 'Şarjör Boş'
                      : 'Hazır'}
          </div>
          {hud.weapon.reloading && (
            <div className="mt-1 h-1 w-full rounded-sm bg-white/15 overflow-hidden">
              <div
                className="h-full bg-amber-400"
                style={{ width: `${Math.round(hud.weapon.reloadProgress * 100)}%` }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
