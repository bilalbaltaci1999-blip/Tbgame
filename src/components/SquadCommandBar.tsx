import React from 'react';
import {
  Users,
  Shield,
  ArrowUpRight,
  Hand,
  Search,
  Radio,
  X,
} from 'lucide-react';
import { SquadCommandId } from '../game/types';

interface SquadCommandBarProps {
  open: boolean;
  onToggleOpen: () => void;
  activeCommand: SquadCommandId;
  onIssueCommand: (cmd: SquadCommandId) => void;
  disabled?: boolean;
  showTouchControls: boolean;
}

const COMMANDS: Array<{
  id: SquadCommandId;
  label: string;
  title: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'follow', label: 'Takip', title: 'Beni takip et', Icon: Users },
  { id: 'defend', label: 'Savun', title: 'Bu bölgeyi savun', Icon: Shield },
  { id: 'advance', label: 'İlerle', title: 'İşaretlenen hedefe ilerle', Icon: ArrowUpRight },
  { id: 'hold', label: 'Bekle', title: 'Burada bekle', Icon: Hand },
  { id: 'investigate', label: 'Araştır', title: 'Düşman konumunu araştır', Icon: Search },
];

export const SquadCommandBar: React.FC<SquadCommandBarProps> = ({
  open,
  onToggleOpen,
  activeCommand,
  onIssueCommand,
  disabled = false,
  showTouchControls,
}) => {
  const positionClass = showTouchControls
    ? 'left-3 top-[116px]'
    : 'left-1/2 bottom-[76px] -translate-x-1/2';

  return (
    <div className={`fixed z-20 pointer-events-auto ${positionClass}`}>
      {!open ? (
        <button
          type="button"
          onClick={onToggleOpen}
          disabled={disabled}
          aria-label="Takım emirlerini aç"
          className="h-10 px-3 rounded bg-[#0e1217]/86 hover:bg-[#1a222c] border border-white/20 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-45"
        >
          <Radio className="w-3.5 h-3.5 text-amber-400" />
          <span>Emir</span>
          {!showTouchControls && (
            <span className="ml-0.5 text-[10px] font-mono text-white/50">[V]</span>
          )}
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-1 p-1 rounded bg-[#0e1217]/92 border border-white/20">
          {COMMANDS.map(({ id, label, title, Icon }) => {
            const isActive = activeCommand === id;
            return (
              <button
                key={id}
                type="button"
                title={title}
                disabled={disabled}
                onClick={() => {
                  onIssueCommand(id);
                  onToggleOpen();
                }}
                className={`h-10 px-2.5 rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                  isActive
                    ? 'bg-amber-600 text-white'
                    : 'bg-[#171d26] hover:bg-[#232c38] text-white/85'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={onToggleOpen}
            aria-label="Takım emirlerini kapat"
            className="h-10 w-9 rounded hover:bg-white/10 text-white/65 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
