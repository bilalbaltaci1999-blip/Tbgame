import React from 'react';
import { ArrowLeft, ArrowLeftRight, Check, Play, Shield, User, Bot } from 'lucide-react';
import { getTeamRosterPreview } from '../game/BotManager';
import { TEAM_DISPLAY, TeamId } from '../game/types';

interface TeamSelectModalProps {
  selectedTeam: TeamId;
  botsPerTeam: number;
  roundsToWin: number;
  enableSideSwap: boolean;
  onSelectTeam: (team: TeamId) => void;
  onStartMatch: () => void;
  onBack: () => void;
}

export const TeamSelectModal: React.FC<TeamSelectModalProps> = ({
  selectedTeam,
  botsPerTeam,
  roundsToWin,
  enableSideSwap,
  onSelectTeam,
  onStartMatch,
  onBack,
}) => {
  const roster = getTeamRosterPreview(selectedTeam, botsPerTeam);
  const teamSize = botsPerTeam + 1;

  const renderTeamCard = (team: TeamId) => {
    const isSelected = selectedTeam === team;
    const isRed = team === 'gunes';
    const members = roster[team];
    const borderClass = isSelected
      ? isRed
        ? 'border-[#dc4a3a] bg-[#211415]/95'
        : 'border-[#3b8eea] bg-[#121c29]/95'
      : 'border-white/15 bg-[#12161c]/88 hover:border-white/30';
    const accentText = isRed ? 'text-[#f06e60]' : 'text-[#64aef7]';
    const badgeBg = isRed ? 'bg-[#dc4a3a]/20 text-[#ff9387]' : 'bg-[#3b8eea]/20 text-[#89c4ff]';

    return (
      <button
        key={team}
        type="button"
        onClick={() => onSelectTeam(team)}
        className={`w-full text-left rounded-md border-2 p-4 transition-colors ${borderClass}`}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Shield className={`w-5 h-5 ${accentText}`} />
            <div>
              <div className={`font-display text-xl font-bold tracking-wide ${accentText}`}>
                {TEAM_DISPLAY[team].name}
              </div>
              <div className="text-[11px] text-white/55">
                {team === 'ay' ? 'İlk Yarı Savunan' : 'İlk Yarı Saldıran'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold tabular-nums text-white/80">
              {members.length}/{teamSize}
            </span>
            {isSelected && (
              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 ${badgeBg}`}>
                <Check className="w-3 h-3" />
                Seçili
              </span>
            )}
          </div>
        </div>

        <ul className="mt-3 space-y-1.5">
          {members.map((m) => (
            <li
              key={m.id}
              className={`flex items-center justify-between px-2.5 py-1.5 rounded text-xs ${
                m.isPlayer ? 'bg-white/10 text-white font-semibold' : 'bg-black/25 text-white/75'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                {m.isPlayer ? (
                  <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <Bot className="w-3.5 h-3.5 text-white/45 shrink-0" />
                )}
                <span className="truncate">{m.name}</span>
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-white/50 shrink-0 ml-2">
                {m.isPlayer ? 'Oyuncu' : 'BOT'}
              </span>
            </li>
          ))}
        </ul>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0a0d11]/86 p-4 safe-area-hud overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#10141a] border border-white/15 rounded-md p-5 sm:p-6 text-[#eef1f3]">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white">
              Takım Seçimi
            </h2>
            <p className="text-xs text-white/60 mt-0.5">
              {teamSize}v{teamSize} Yerel Bot Maçı · İlk {roundsToWin} raund
              {enableSideSwap ? ' · Taraf değişimi açık' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-3 rounded bg-[#181f28] hover:bg-[#232c38] border border-white/15 text-xs font-semibold text-white/85 flex items-center gap-1.5 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Geri Dön
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {renderTeamCard('gunes')}
          {renderTeamCard('ay')}
        </div>

        <div className="mt-5 pt-4 border-t border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onSelectTeam(selectedTeam === 'gunes' ? 'ay' : 'gunes')}
            className="h-11 px-4 rounded bg-[#181f28] hover:bg-[#232c38] border border-white/20 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowLeftRight className="w-4 h-4" />
            Takım Değiştir
          </button>

          <button
            type="button"
            onClick={onStartMatch}
            className="h-11 px-6 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Play className="w-4 h-4" />
            Maça Başla
          </button>
        </div>
      </div>
    </div>
  );
};
