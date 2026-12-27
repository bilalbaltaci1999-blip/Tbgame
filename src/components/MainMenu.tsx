import React from 'react';
import { Globe, Settings, Target, Users } from 'lucide-react';
import { GameMode } from '../game/types';

interface MainMenuProps {
  onStartMode: (mode: GameMode) => void;
  onOpenTeamSelect: () => void;
  onOpenOnlineLobby: () => void;
  onOpenSettings: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  onStartMode,
  onOpenTeamSelect,
  onOpenOnlineLobby,
  onOpenSettings,
}) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 safe-area-hud bg-gradient-to-r from-[#0a0d11]/88 via-[#0a0d11]/45 to-transparent">
      {/* Top quiet header */}
      <div className="flex items-center justify-between">
        <div className="text-xs font-medium tracking-wider text-white/65">
          Kıyı Deposu · Taktiksel FPS Prototipi
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-3.5 py-2 rounded bg-[#12161c]/82 border border-white/20 text-white text-xs font-semibold flex items-center gap-2 hover:bg-[#1c232d] transition-colors"
        >
          <Settings className="w-4 h-4" />
          Ayarlar
        </button>
      </div>

      {/* Left-anchored focal brand & mode launch controls */}
      <div className="max-w-xl my-auto">
        <h1 className="font-display text-5xl sm:text-7xl font-bold tracking-tight text-white leading-[0.95] text-balance">
          TURKISH
          <span className="block text-amber-400">BATTLEGROUNDS</span>
        </h1>
        <p className="mt-4 text-sm sm:text-base text-white/78 max-w-md leading-relaxed">
          Raund tabanlı taktiksel FPS. Yerel 5v5 bot maçları, eğitim poligonu ve WebSocket tabanlı
          sunucu doğrulamalı online oda altyapısı (Beta).
        </p>

        <div className="mt-8 flex flex-col sm:flex-row flex-wrap gap-3">
          <button
            type="button"
            onClick={onOpenTeamSelect}
            className="px-6 py-3.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
          >
            <Users className="w-4 h-4" />
            5v5 Bot Maçı (Yerel)
          </button>
          <button
            type="button"
            onClick={onOpenOnlineLobby}
            className="px-6 py-3.5 rounded bg-emerald-700 hover:bg-emerald-600 border border-emerald-400/30 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
          >
            <Globe className="w-4 h-4" />
            Online Oda (Beta)
          </button>
          <button
            type="button"
            onClick={() => onStartMode('training')}
            className="px-6 py-3.5 rounded bg-[#141920]/88 hover:bg-[#1d242e] border border-white/25 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
          >
            <Target className="w-4 h-4" />
            Eğitim Poligonu
          </button>
        </div>

        <div className="mt-6 text-xs text-white/55 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>MPT-76K</span>
          <span aria-hidden="true">·</span>
          <span>Sarsılmaz K9</span>
          <span aria-hidden="true">·</span>
          <span>Dokunmatik / Klavye-Fare</span>
          <span aria-hidden="true">·</span>
          <span>Yerel & Online Oda Ayrımı</span>
        </div>
      </div>

      {/* Subtle honest footer note */}
      <div className="text-[11px] text-white/45">
        Online Oda modu gerçek bir WebSocket oyun sunucusuna bağlanır; yerel bot maçları çevrimdışı çalışmaya devam eder.
      </div>
    </div>
  );
};
