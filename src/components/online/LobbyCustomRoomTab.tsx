import React, { useState } from 'react';
import {
  Crown,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserMinus,
} from 'lucide-react';
import {
  CustomRoomState,
  CustomRoomSummary,
  ONLINE_MODE_ORDER,
  ONLINE_MODE_RULES,
  OnlineLobbyMode,
  RoomVisibility,
} from '../../game/online/protocol';
import { TeamId } from '../../game/types';

interface LobbyCustomRoomTabProps {
  accountId: string;
  activeRoom: CustomRoomState | null;
  roomList: CustomRoomSummary[];
  onRefreshList: () => void;
  onCreateRoom: (params: {
    roomName: string;
    password?: string;
    mode: OnlineLobbyMode;
    teamSize: number;
    roundsToWin: number;
    visibility: RoomVisibility;
  }) => void;
  onJoinRoom: (roomCode: string, password?: string) => void;
  onLeaveRoom: () => void;
  onSwitchTeam: (team: TeamId) => void;
  onSetReady: (ready: boolean) => void;
  onKickMember: (accountId: string) => void;
  onStartRoom: () => void;
}

export const LobbyCustomRoomTab: React.FC<LobbyCustomRoomTabProps> = ({
  accountId,
  activeRoom,
  roomList,
  onRefreshList,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSwitchTeam,
  onSetReady,
  onKickMember,
  onStartRoom,
}) => {
  const [subTab, setSubTab] = useState<'browse' | 'create'>('browse');
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [roomName, setRoomName] = useState('Anadolu Özel Maç');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<OnlineLobbyMode>('tactical5v5');
  const [teamSize, setTeamSize] = useState(5);
  const [roundsToWin, setRoundsToWin] = useState(5);
  const [visibility, setVisibility] = useState<RoomVisibility>('public');

  if (activeRoom) {
    const isLeader = activeRoom.leaderId === accountId;
    const self = activeRoom.members.find((m) => m.accountId === accountId);
    const red = activeRoom.members.filter((m) => m.team === 'gunes');
    const blue = activeRoom.members.filter((m) => m.team === 'ay');

    const renderTeamColumn = (team: TeamId, label: string, list: typeof red, accent: string) => (
      <div className={`rounded border p-2.5 ${accent}`}>
        <div className="flex items-center justify-between text-[11px] font-semibold mb-2">
          <span>{label}</span>
          <span className="font-mono">
            {list.length}/{activeRoom.teamSize}
          </span>
        </div>
        <ul className="space-y-1.5 min-h-[56px]">
          {list.length === 0 ? (
            <li className="text-[10px] text-white/40 italic">Boş</li>
          ) : (
            list.map((m) => (
              <li
                key={m.accountId}
                className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded bg-black/30 text-xs text-white"
              >
                <span className="flex items-center gap-1 min-w-0 truncate">
                  {m.isLeader && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
                  <span className="truncate">{m.name}</span>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`text-[9px] font-semibold ${
                      m.isLeader || m.ready ? 'text-emerald-300' : 'text-white/45'
                    }`}
                  >
                    {m.isLeader ? 'LİDER' : m.ready ? 'HAZIR' : '...'}
                  </span>
                  {isLeader && m.accountId !== accountId && (
                    <button
                      type="button"
                      onClick={() => onKickMember(m.accountId)}
                      aria-label="Odadan çıkar"
                      className="w-6 h-6 rounded bg-red-950/70 hover:bg-red-900 text-red-200 flex items-center justify-center"
                    >
                      <UserMinus className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </li>
            ))
          )}
        </ul>
        {self && self.team !== team && activeRoom.status === 'lobby' && (
          <button
            type="button"
            disabled={list.length >= activeRoom.teamSize}
            onClick={() => onSwitchTeam(team)}
            className="mt-2 w-full min-h-[32px] rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 text-[11px] font-semibold text-white"
          >
            Bu Takıma Geç
          </button>
        )}
      </div>
    );

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded bg-[#0c1117] border border-white/12">
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-1.5">
              {activeRoom.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-400" />}
              <span>{activeRoom.roomName}</span>
            </div>
            <div className="text-[10px] text-white/55 font-mono">
              Kod: <span className="text-amber-300 font-bold">{activeRoom.roomCode}</span> ·{' '}
              {ONLINE_MODE_RULES[activeRoom.mode].shortLabel} · İlk {activeRoom.roundsToWin} raund · Kıyı Deposu
            </div>
          </div>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="min-h-[36px] px-3 rounded bg-red-950/75 hover:bg-red-900 border border-red-500/35 text-xs font-semibold text-red-200 flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Odadan Ayrıl
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {renderTeamColumn('gunes', 'Kırmızı Takım', red, 'border-[#dc4a3a]/40 bg-[#dc4a3a]/8 text-[#ff9185]')}
          {renderTeamColumn('ay', 'Mavi Takım', blue, 'border-[#3b8eea]/40 bg-[#3b8eea]/8 text-[#7dbfff]')}
        </div>

        <div className="flex flex-wrap gap-2">
          {!isLeader && self && (
            <button
              type="button"
              onClick={() => onSetReady(!self.ready)}
              className={`flex-1 min-h-[42px] rounded text-xs font-semibold flex items-center justify-center gap-1.5 ${
                self.ready ? 'bg-emerald-700 text-white' : 'bg-amber-600 text-white'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              {self.ready ? 'Hazırsın' : 'Hazır Ol'}
            </button>
          )}
          {isLeader && (
            <button
              type="button"
              onClick={onStartRoom}
              className="flex-1 min-h-[42px] rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Play className="w-4 h-4" />
              Maçı Başlat
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 bg-[#0b0f14] p-1 rounded border border-white/10">
        <button
          type="button"
          onClick={() => setSubTab('browse')}
          className={`min-h-[34px] rounded text-xs font-semibold ${
            subTab === 'browse' ? 'bg-amber-600 text-white' : 'text-white/65 hover:text-white'
          }`}
        >
          Odaya Katıl
        </button>
        <button
          type="button"
          onClick={() => setSubTab('create')}
          className={`min-h-[34px] rounded text-xs font-semibold flex items-center justify-center gap-1 ${
            subTab === 'create' ? 'bg-amber-600 text-white' : 'text-white/65 hover:text-white'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          Özel Oda Kur
        </button>
      </div>

      {subTab === 'browse' ? (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinCode.trim().length >= 2) {
                onJoinRoom(joinCode.trim().toUpperCase(), joinPassword || undefined);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2"
          >
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Oda Kodu (Ör: A7K92M)"
              maxLength={12}
              className="px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-xs font-mono text-white placeholder-white/35 focus:outline-none focus:border-amber-400"
            />
            <input
              type="password"
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              placeholder="Parola (varsa)"
              maxLength={32}
              className="px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white placeholder-white/35 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="min-h-[38px] px-4 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold"
            >
              Katıl
            </button>
          </form>

          <div className="flex items-center justify-between">
            <div className="text-[10px] font-semibold text-white/55 tracking-wider">
              AÇIK ÖZEL ODALAR ({roomList.length})
            </div>
            <button
              type="button"
              onClick={onRefreshList}
              className="text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              Yenile
            </button>
          </div>

          <div className="space-y-1.5 max-h-[190px] overflow-y-auto">
            {roomList.length === 0 ? (
              <div className="text-center py-6 text-xs text-white/45 border border-dashed border-white/10 rounded">
                Şu an açık özel oda yok.
              </div>
            ) : (
              roomList.map((r) => (
                <div
                  key={r.roomCode}
                  className="flex items-center justify-between gap-2 p-2.5 rounded bg-[#0c1117] border border-white/10"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5 truncate">
                      {r.hasPassword && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                      <span className="truncate">{r.roomName}</span>
                    </div>
                    <div className="text-[10px] text-white/50 font-mono">
                      {r.roomCode} · {ONLINE_MODE_RULES[r.mode].shortLabel} · {r.playerCount}/{r.maxPlayers} ·{' '}
                      {r.status === 'lobby' ? 'Bekliyor' : 'Maçta'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={r.status !== 'lobby' || r.playerCount >= r.maxPlayers}
                    onClick={() => onJoinRoom(r.roomCode, r.hasPassword ? joinPassword || undefined : undefined)}
                    className="min-h-[34px] px-3 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[11px] font-semibold shrink-0"
                  >
                    Gir
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCreateRoom({
              roomName: roomName.trim() || 'Özel Maç',
              password: password.trim() || undefined,
              mode,
              teamSize: Math.min(teamSize, ONLINE_MODE_RULES[mode].teamSize),
              roundsToWin,
              visibility,
            });
          }}
          className="space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-white/60 mb-1">Oda Adı</label>
              <input
                type="text"
                maxLength={28}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="block text-[10px] text-white/60 mb-1">Parola (İsteğe Bağlı)</label>
              <input
                type="password"
                maxLength={32}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Boş bırakılabilir"
                className="w-full px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white placeholder-white/30 focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-white/60 mb-1">Oyun Modu</label>
              <select
                value={mode}
                onChange={(e) => {
                  const next = e.target.value as OnlineLobbyMode;
                  setMode(next);
                  setTeamSize(ONLINE_MODE_RULES[next].teamSize);
                }}
                className="w-full px-2 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white"
              >
                {ONLINE_MODE_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {ONLINE_MODE_RULES[m].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-white/60 mb-1">Kazanma Raundu</label>
              <select
                value={roundsToWin}
                onChange={(e) => setRoundsToWin(Number(e.target.value))}
                className="w-full px-2 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white"
              >
                {[3, 5, 7, 9].map((r) => (
                  <option key={r} value={r}>
                    İlk {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-white/60 mb-1">Görünürlük</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as RoomVisibility)}
                className="w-full px-2 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white"
              >
                <option value="public">Herkese Açık</option>
                <option value="private">Gizli (Kodlu)</option>
              </select>
            </div>
          </div>

          <div className="text-[10px] text-white/50">
            Harita: <span className="text-white/80 font-semibold">Kıyı Deposu</span> · Takım başı{' '}
            <span className="font-mono text-white/80">{Math.min(teamSize, ONLINE_MODE_RULES[mode].teamSize)}</span>{' '}
            oyuncu. Parolalar sunucuda şifreli özet (scrypt) olarak saklanır.
          </div>

          <button
            type="submit"
            className="w-full min-h-[42px] rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
          >
            Özel Oda Oluştur
          </button>
        </form>
      )}
    </div>
  );
};
