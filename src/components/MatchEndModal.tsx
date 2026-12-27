import React from 'react';
import { Award, Home, RotateCcw } from 'lucide-react';
import { MatchSummary, TEAM_DISPLAY } from '../game/types';

interface MatchEndModalProps {
  summary: MatchSummary;
  onRestart: () => void;
  onReturnMenu: () => void;
}

export const MatchEndModal: React.FC<MatchEndModalProps> = ({
  summary,
  onRestart,
  onReturnMenu,
}) => {
  const isDraw = summary.winnerTeam === 'draw';
  const playerWon = !isDraw && summary.winnerTeam === summary.playerTeam;
  const titleText = isDraw
    ? 'BERABERE'
    : playerWon
      ? 'ZAFER'
      : 'MAĞLUBİYET';
  const winnerLabel =
    summary.winnerTeam === 'draw'
      ? 'İki takım eşit sonuçla tamamladı'
      : `${TEAM_DISPLAY[summary.winnerTeam].name} Maçı Kazandı`;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/78 p-4 safe-area-hud overflow-y-auto">
      <div className="w-full max-w-xl bg-[#10141a] border border-white/18 rounded-md p-5 sm:p-6 text-[#eef1f3]">
        <div className="text-center pb-4 border-b border-white/10">
          <div
            className={`font-display text-4xl sm:text-5xl font-bold tracking-wider ${
              isDraw ? 'text-amber-300' : playerWon ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {titleText}
          </div>
          <div className="text-sm text-white/75 mt-1">{winnerLabel}</div>

          <div className="mt-4 inline-flex items-center gap-4 px-5 py-2 rounded bg-[#0a0d11] border border-white/12">
            <div className="text-center">
              <div className="text-[10px] font-semibold text-[#ff8f82]">KIRMIZI</div>
              <div className="font-display text-3xl font-bold tabular-nums text-white leading-none">
                {summary.scores.gunes}
              </div>
            </div>
            <div className="font-mono text-white/40 text-lg">-</div>
            <div className="text-center">
              <div className="text-[10px] font-semibold text-[#7dbfff]">MAVİ</div>
              <div className="font-display text-3xl font-bold tabular-nums text-white leading-none">
                {summary.scores.ay}
              </div>
            </div>
          </div>
        </div>

        {/* Player summary */}
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          <div className="rounded bg-[#161c24] border border-white/10 p-2.5">
            <div className="text-[10px] text-white/55">Eleme</div>
            <div className="font-display text-2xl font-bold tabular-nums text-white">{summary.kills}</div>
          </div>
          <div className="rounded bg-[#161c24] border border-white/10 p-2.5">
            <div className="text-[10px] text-white/55">Ölüm</div>
            <div className="font-display text-2xl font-bold tabular-nums text-white">{summary.deaths}</div>
          </div>
          <div className="rounded bg-[#161c24] border border-white/10 p-2.5">
            <div className="text-[10px] text-white/55">Asist</div>
            <div className="font-display text-2xl font-bold tabular-nums text-white">{summary.assists}</div>
          </div>
          <div className="rounded bg-[#161c24] border border-white/10 p-2.5">
            <div className="text-[10px] text-white/55">İsabet</div>
            <div className="font-display text-2xl font-bold tabular-nums text-amber-300">
              {summary.accuracyPct}%
            </div>
          </div>
        </div>

        {/* Real MVP highlight */}
        {summary.mvp && (
          <div className="mt-3 rounded border border-amber-500/40 bg-amber-950/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Award className="w-5 h-5 text-amber-400 shrink-0" />
              <div className="truncate">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  Maçın En İyisi (MVP)
                </div>
                <div className="text-sm font-semibold text-white truncate">
                  {summary.mvp.name}
                  {summary.mvp.isBot ? ' (BOT)' : ''} · {TEAM_DISPLAY[summary.mvp.team].shortName}
                </div>
              </div>
            </div>
            <div className="text-right font-mono text-xs tabular-nums text-white/85 shrink-0">
              <div>{summary.mvp.kills}E / {summary.mvp.deaths}Ö / {summary.mvp.assists}A</div>
              <div className="text-[10px] text-amber-300">{summary.mvp.score} Skor</div>
            </div>
          </div>
        )}

        <div className="mt-5 pt-4 border-t border-white/10 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onRestart}
            className="flex-1 h-11 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Yeniden Oyna
          </button>
          <button
            type="button"
            onClick={onReturnMenu}
            className="flex-1 h-11 rounded bg-[#1a222c] hover:bg-[#242f3d] border border-white/20 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Home className="w-4 h-4" />
            Ana Menü
          </button>
        </div>
      </div>
    </div>
  );
};
