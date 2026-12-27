import React from 'react';
import { X } from 'lucide-react';
import { ScoreboardEntry, TEAM_DISPLAY, TeamId } from '../game/types';

interface ScoreboardModalProps {
  scores: Record<TeamId, number>;
  entries: ScoreboardEntry[];
  roundNumber: number;
  maxRoundsToWin: number;
  playerTeam: TeamId;
  onClose: () => void;
}

export const ScoreboardModal: React.FC<ScoreboardModalProps> = ({
  scores,
  entries,
  roundNumber,
  maxRoundsToWin,
  playerTeam,
  onClose,
}) => {
  const redRows = entries.filter((e) => e.team === 'gunes');
  const blueRows = entries.filter((e) => e.team === 'ay');

  const renderTable = (team: TeamId, rows: ScoreboardEntry[]) => {
    const isRed = team === 'gunes';
    const headerBg = isRed ? 'bg-[#dc4a3a]/22 border-[#dc4a3a]/40' : 'bg-[#3b8eea]/22 border-[#3b8eea]/40';
    const accent = isRed ? 'text-[#ff8f82]' : 'text-[#7dbfff]';

    return (
      <div className="rounded border border-white/12 overflow-hidden bg-[#131820]">
        <div className={`px-3 py-2 border-b flex items-center justify-between ${headerBg}`}>
          <div className="flex items-center gap-2">
            <span className={`font-display text-lg font-bold tracking-wide ${accent}`}>
              {TEAM_DISPLAY[team].name}
            </span>
            {playerTeam === team && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/12 text-white">
                Takımın
              </span>
            )}
          </div>
          <span className="font-display text-2xl font-bold tabular-nums text-white leading-none">
            {scores[team]}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-white/50 border-b border-white/8">
                <th className="py-1.5 px-3 font-medium">Oyuncu</th>
                <th className="py-1.5 px-1.5 text-center font-medium">E</th>
                <th className="py-1.5 px-1.5 text-center font-medium">Ö</th>
                <th className="py-1.5 px-1.5 text-center font-medium">A</th>
                <th className="py-1.5 px-2 text-right font-medium">Skor</th>
                <th className="py-1.5 px-3 text-right font-medium hidden sm:table-cell">Bağlantı</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className={`border-b border-white/6 last:border-b-0 ${
                    r.isPlayer ? 'bg-amber-500/12 text-white' : 'text-white/82'
                  } ${!r.alive ? 'opacity-55' : ''}`}
                >
                  <td className="py-2 px-3 max-w-[140px]">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="truncate font-semibold">{r.name}</span>
                      {r.isBot && (
                        <span className="text-[9px] font-mono px-1 rounded bg-white/10 text-white/60 shrink-0">
                          BOT
                        </span>
                      )}
                      {!r.alive && (
                        <span className="text-[9px] font-mono text-red-400 shrink-0">Ölü</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2 px-1.5 text-center font-mono tabular-nums">{r.kills}</td>
                  <td className="py-2 px-1.5 text-center font-mono tabular-nums">{r.deaths}</td>
                  <td className="py-2 px-1.5 text-center font-mono tabular-nums">{r.assists}</td>
                  <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-amber-300">
                    {r.score}
                  </td>
                  <td className="py-2 px-3 text-right text-[10px] text-white/45 hidden sm:table-cell">
                    Yerel
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/68 p-4 safe-area-hud">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0f1318] border border-white/15 rounded-md p-4 sm:p-5 text-[#eef1f3]">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide text-white leading-none">
              Skor Tablosu
            </h2>
            <div className="text-[11px] text-white/55 mt-0.5 tabular-nums">
              Raund {roundNumber} · Hedef {maxRoundsToWin} · Çevrimdışı yerel maç (ping yok)
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Skor tablosunu kapat"
            className="w-10 h-10 rounded hover:bg-white/10 flex items-center justify-center text-white/75"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {renderTable('gunes', redRows)}
          {renderTable('ay', blueRows)}
        </div>

        <div className="mt-3 text-[10px] text-white/45 flex items-center justify-between">
          <span>E: Eleme · Ö: Ölüm · A: Asist · Skor: 2E + A</span>
          <span className="hidden sm:inline">Kapatmak için Tab veya X</span>
        </div>
      </div>
    </div>
  );
};
