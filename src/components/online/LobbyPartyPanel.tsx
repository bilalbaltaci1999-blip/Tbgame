import React from 'react';
import { Crown, LogOut, ShieldCheck, UserMinus, Users } from 'lucide-react';
import {
  ONLINE_MODE_ORDER,
  ONLINE_MODE_RULES,
  OnlineLobbyMode,
  PartyState,
} from '../../game/online/protocol';

interface LobbyPartyPanelProps {
  accountId: string;
  party: PartyState | null;
  onCreateParty: (mode: OnlineLobbyMode) => void;
  onLeaveParty: () => void;
  onSetReady: (ready: boolean) => void;
  onSetMode: (mode: OnlineLobbyMode) => void;
  onKickMember: (accountId: string) => void;
  onTransferLeader: (accountId: string) => void;
  onCancelInvite: (inviteId: string) => void;
}

export const LobbyPartyPanel: React.FC<LobbyPartyPanelProps> = ({
  accountId,
  party,
  onCreateParty,
  onLeaveParty,
  onSetReady,
  onSetMode,
  onKickMember,
  onTransferLeader,
  onCancelInvite,
}) => {
  if (!party) {
    return (
      <div className="rounded border border-dashed border-white/15 bg-[#0c1117]/70 p-4 text-center">
        <Users className="w-6 h-6 text-white/35 mx-auto mb-1.5" />
        <div className="text-xs font-semibold text-white/80">Aktif bir takımın yok</div>
        <p className="text-[11px] text-white/45 mt-0.5">
          Arkadaşlarınla aynı maça girmek için takım oluşturabilirsin.
        </p>
        <button
          type="button"
          onClick={() => onCreateParty('tactical5v5')}
          className="mt-3 min-h-[38px] px-4 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
        >
          Takım Kur
        </button>
      </div>
    );
  }

  const isLeader = party.leaderId === accountId;
  const self = party.members.find((m) => m.accountId === accountId);

  return (
    <div className="rounded border border-white/15 bg-[#0c1117] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div>
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Users className="w-4 h-4 text-amber-400" />
            <span>Takım Lobisi</span>
            <span className="font-mono text-[10px] text-white/50">
              {party.members.length}/{party.maxMembers}
            </span>
          </div>
          <div className="text-[10px] text-white/45 font-mono">{party.partyId}</div>
        </div>
        <button
          type="button"
          onClick={onLeaveParty}
          className="min-h-[34px] px-2.5 rounded bg-red-950/70 hover:bg-red-900/75 border border-red-500/35 text-red-200 text-[11px] font-semibold flex items-center gap-1"
        >
          <LogOut className="w-3.5 h-3.5" />
          Ayrıl
        </button>
      </div>

      {/* Mode selector (leader only) */}
      <div className="grid grid-cols-3 gap-1">
        {ONLINE_MODE_ORDER.map((m) => {
          const rule = ONLINE_MODE_RULES[m];
          const active = party.mode === m;
          return (
            <button
              key={m}
              type="button"
              disabled={!isLeader}
              onClick={() => onSetMode(m)}
              className={`min-h-[32px] rounded text-[11px] font-semibold border transition-colors ${
                active
                  ? 'bg-amber-600/85 border-amber-400 text-white'
                  : 'bg-[#121821] border-white/10 text-white/60 disabled:opacity-50'
              }`}
            >
              {rule.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Members */}
      <ul className="space-y-1.5">
        {party.members.map((m) => (
          <li
            key={m.accountId}
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#141a23] border border-white/8"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5 truncate">
                {m.isLeader && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                <span className="truncate">{m.name}</span>
                {m.accountId === accountId && (
                  <span className="text-[10px] text-amber-300">(Sen)</span>
                )}
              </div>
              <div className="text-[10px] text-white/50 flex items-center gap-1.5">
                <span className={m.connected ? 'text-emerald-300' : 'text-red-300'}>
                  {m.connected ? 'Bağlı' : 'Koptu'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={m.ready ? 'text-emerald-300 font-semibold' : 'text-white/50'}>
                  {m.isLeader ? 'Lider' : m.ready ? 'Hazır' : 'Hazır değil'}
                </span>
              </div>
            </div>
            {isLeader && m.accountId !== accountId && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onTransferLeader(m.accountId)}
                  title="Liderliği devret"
                  aria-label="Liderliği devret"
                  className="min-w-[32px] min-h-[32px] rounded bg-amber-900/50 hover:bg-amber-800/70 text-amber-200 flex items-center justify-center"
                >
                  <Crown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onKickMember(m.accountId)}
                  title="Takımdan çıkar"
                  aria-label="Takımdan çıkar"
                  className="min-w-[32px] min-h-[32px] rounded bg-red-950/70 hover:bg-red-900 text-red-200 flex items-center justify-center"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {party.outgoingInvites.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-white/10">
          <div className="text-[10px] text-white/45 font-semibold">BEKLEYEN DAVETLER</div>
          {party.outgoingInvites.map((inv) => (
            <div key={inv.inviteId} className="flex items-center justify-between text-[11px] text-white/70">
              <span>{inv.toName}</span>
              {isLeader && (
                <button
                  type="button"
                  onClick={() => onCancelInvite(inv.inviteId)}
                  className="text-red-300 hover:text-red-200 text-[10px] font-semibold"
                >
                  İptal
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {!isLeader && self && (
        <button
          type="button"
          onClick={() => onSetReady(!self.ready)}
          className={`w-full min-h-[40px] rounded text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            self.ready
              ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
              : 'bg-amber-600 hover:bg-amber-500 text-white'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          {self.ready ? 'Hazırsın (İptal et)' : 'Hazır Ol'}
        </button>
      )}
    </div>
  );
};
