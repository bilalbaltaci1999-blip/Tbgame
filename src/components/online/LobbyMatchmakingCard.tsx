import React from 'react';
import { Loader2, Play, X } from 'lucide-react';
import {
  MatchmakingState,
  ONLINE_MODE_ORDER,
  ONLINE_MODE_RULES,
  ONLINE_REGION_LABELS,
  OnlineLobbyMode,
  OnlineRegion,
} from '../../game/online/protocol';

interface LobbyMatchmakingCardProps {
  selectedMode: OnlineLobbyMode;
  selectedRegion: OnlineRegion;
  matchmaking: MatchmakingState;
  disabled: boolean;
  onSelectMode: (mode: OnlineLobbyMode) => void;
  onSelectRegion: (region: OnlineRegion) => void;
  onStartQueue: () => void;
  onCancelQueue: () => void;
}

export const LobbyMatchmakingCard: React.FC<LobbyMatchmakingCardProps> = ({
  selectedMode,
  selectedRegion,
  matchmaking,
  disabled,
  onSelectMode,
  onSelectRegion,
  onStartQueue,
  onCancelQueue,
}) => {
  const formatWait = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="rounded border border-white/15 bg-[#0c1117] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white tracking-wide">Hızlı Eşleştirme</div>
        <span className="text-[10px] font-mono text-white/45">Derecesiz (Beta)</span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {ONLINE_MODE_ORDER.map((m) => {
          const r = ONLINE_MODE_RULES[m];
          const active = (matchmaking.active ? matchmaking.mode : selectedMode) === m;
          return (
            <button
              key={m}
              type="button"
              disabled={matchmaking.active}
              onClick={() => onSelectMode(m)}
              className={`min-h-[38px] rounded border text-xs font-semibold transition-colors ${
                active
                  ? 'bg-amber-600/85 border-amber-400 text-white'
                  : 'bg-[#121821] border-white/12 text-white/65 hover:text-white disabled:opacity-50'
              }`}
            >
              {r.shortLabel}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-white/55 text-[11px]">Bölge</span>
        <select
          value={matchmaking.active ? matchmaking.region : selectedRegion}
          disabled={matchmaking.active}
          onChange={(e) => onSelectRegion(e.target.value as OnlineRegion)}
          className="px-2.5 py-1.5 rounded bg-[#121821] border border-white/15 text-[11px] text-white disabled:opacity-50"
        >
          {(['ANY', 'TR-LOCAL', 'EU'] as OnlineRegion[]).map((reg) => (
            <option key={reg} value={reg}>
              {ONLINE_REGION_LABELS[reg]}
            </option>
          ))}
        </select>
      </div>

      {matchmaking.active ? (
        <div className="space-y-2.5">
          <div className="px-3 py-2.5 rounded bg-amber-950/50 border border-amber-500/40 text-xs text-amber-100">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                Maç aranıyor ({ONLINE_MODE_RULES[matchmaking.mode].shortLabel})
              </span>
              <span className="font-mono tabular-nums">{formatWait(matchmaking.waitSec)}</span>
            </div>
            <div className="text-[11px] text-amber-200/80 mt-1">
              {matchmaking.statusText || `Kuyruk: ${matchmaking.queueSize}/${matchmaking.requiredPlayers}`}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelQueue}
            className="w-full min-h-[42px] rounded bg-red-900/80 hover:bg-red-800 border border-red-500/45 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <X className="w-4 h-4" />
            Eşleştirmeyi İptal Et
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onStartQueue}
            className="w-full min-h-[44px] rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Play className="w-4 h-4" />
            Maç Bul ({ONLINE_MODE_RULES[selectedMode].shortLabel})
          </button>
          <div className="text-[10px] text-white/45 leading-snug">
            Yalnızca gerçek bağlı oyuncular eşleştirilir; bot ile gizli doldurma yapılmaz. Kıyasıya test için 2 oyuncuyla <span className="text-white/75 font-semibold">1v1</span> seçin.
          </div>
        </div>
      )}
    </div>
  );
};
