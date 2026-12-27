import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crosshair,
  Globe,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ConnectionState,
  CustomRoomState,
  CustomRoomSummary,
  MatchmakingState,
  ONLINE_MODE_RULES,
  OnlineLobbyMode,
  OnlinePlayerState,
  OnlineRegion,
  PRESENCE_LABELS,
  PartyInviteEntry,
  PartyState,
  PublicPlayerProfile,
  RoomVisibility,
  SocialStateSnapshot,
} from '../game/online/protocol';
import { LobbyCustomRoomTab } from './online/LobbyCustomRoomTab';
import { LobbyFriendsTab } from './online/LobbyFriendsTab';
import { LobbyMatchmakingCard } from './online/LobbyMatchmakingCard';
import { LobbyPartyPanel } from './online/LobbyPartyPanel';
import { TeamId } from '../game/types';

export interface OnlineLobbyNotice {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
}

export interface OnlineLobbyModalProps {
  connectionState: ConnectionState;
  connectionLabel: string;
  connectionDetail: string;
  rttMs: number | null;
  accountId: string | null;
  roomId: string;
  matchId: string | null;
  players: OnlinePlayerState[];
  localPlayerId: string | null;
  defaultServerUrl: string;
  social: SocialStateSnapshot | null;
  searchResults: PublicPlayerProfile[];
  viewedProfile: PublicPlayerProfile | null;
  party: PartyState | null;
  pendingPartyInvites: PartyInviteEntry[];
  roomList: CustomRoomSummary[];
  activeCustomRoom: CustomRoomState | null;
  matchmaking: MatchmakingState;
  notice: OnlineLobbyNotice | null;
  onConnectLobby: (serverUrl: string, playerName: string) => void;
  onDisconnect: () => void;
  onEnterMatch: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
  onDismissNotice: () => void;
  onCloseProfile: () => void;
  // Social actions
  onSearchPlayers: (query: string) => void;
  onViewProfile: (accountId: string) => void;
  onSendFriendRequest: (accountId: string) => void;
  onRespondFriendRequest: (requestId: string, accept: boolean) => void;
  onRemoveFriend: (accountId: string) => void;
  onBlockPlayer: (accountId: string) => void;
  onUnblockPlayer: (accountId: string) => void;
  // Party actions
  onCreateParty: (mode: OnlineLobbyMode) => void;
  onSendPartyInvite: (accountId: string) => void;
  onRespondPartyInvite: (inviteId: string, accept: boolean) => void;
  onCancelPartyInvite: (inviteId: string) => void;
  onLeaveParty: () => void;
  onKickPartyMember: (accountId: string) => void;
  onTransferPartyLeader: (accountId: string) => void;
  onSetPartyReady: (ready: boolean) => void;
  onSetPartyMode: (mode: OnlineLobbyMode) => void;
  // Custom Room actions
  onRefreshRoomList: () => void;
  onCreateCustomRoom: (params: {
    roomName: string;
    password?: string;
    mode: OnlineLobbyMode;
    teamSize: number;
    roundsToWin: number;
    visibility: RoomVisibility;
  }) => void;
  onJoinCustomRoom: (roomCode: string, password?: string) => void;
  onLeaveCustomRoom: () => void;
  onSwitchCustomRoomTeam: (team: TeamId) => void;
  onSetCustomRoomReady: (ready: boolean) => void;
  onKickCustomRoomMember: (accountId: string) => void;
  onStartCustomRoom: () => void;
  // Matchmaking actions
  onJoinMatchmaking: (mode: OnlineLobbyMode, region: OnlineRegion) => void;
  onCancelMatchmaking: () => void;
}

const STATE_BADGE_STYLE: Record<ConnectionState, string> = {
  idle: 'bg-white/8 border-white/15 text-white/65',
  connecting: 'bg-amber-900/50 border-amber-500/45 text-amber-200',
  joining: 'bg-amber-900/50 border-amber-500/45 text-amber-200',
  reconnecting: 'bg-amber-900/55 border-amber-400/55 text-amber-200',
  connected: 'bg-emerald-900/55 border-emerald-500/50 text-emerald-200',
  slow: 'bg-orange-900/55 border-orange-500/50 text-orange-200',
  disconnected: 'bg-stone-800/80 border-white/20 text-white/70',
  unavailable: 'bg-red-950/75 border-red-500/55 text-red-200',
  expired: 'bg-red-950/75 border-red-500/55 text-red-200',
};

const NOTICE_STYLE: Record<OnlineLobbyNotice['kind'], string> = {
  info: 'bg-sky-950/75 border-sky-500/40 text-sky-100',
  success: 'bg-emerald-950/75 border-emerald-500/45 text-emerald-100',
  error: 'bg-red-950/80 border-red-500/50 text-red-100',
};

export const OnlineLobbyModal: React.FC<OnlineLobbyModalProps> = ({
  connectionState,
  connectionLabel,
  connectionDetail,
  rttMs,
  accountId,
  roomId,
  matchId,
  players,
  localPlayerId,
  defaultServerUrl,
  social,
  searchResults,
  viewedProfile,
  party,
  pendingPartyInvites,
  roomList,
  activeCustomRoom,
  matchmaking,
  notice,
  onConnectLobby,
  onDisconnect,
  onEnterMatch,
  onOpenSettings,
  onBack,
  onDismissNotice,
  onCloseProfile,
  onSearchPlayers,
  onViewProfile,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onBlockPlayer,
  onUnblockPlayer,
  onCreateParty,
  onSendPartyInvite,
  onRespondPartyInvite,
  onCancelPartyInvite,
  onLeaveParty,
  onKickPartyMember,
  onTransferPartyLeader,
  onSetPartyReady,
  onSetPartyMode,
  onRefreshRoomList,
  onCreateCustomRoom,
  onJoinCustomRoom,
  onLeaveCustomRoom,
  onSwitchCustomRoomTeam,
  onSetCustomRoomReady,
  onKickCustomRoomMember,
  onStartCustomRoom,
  onJoinMatchmaking,
  onCancelMatchmaking,
}) => {
  const [serverUrl, setServerUrl] = useState(defaultServerUrl);
  const [playerName, setPlayerName] = useState('Oyuncu');
  const [formError, setFormError] = useState('');
  const [mainTab, setMainTab] = useState<'rooms' | 'friends'>('rooms');
  const [selectedMode, setSelectedMode] = useState<OnlineLobbyMode>('duel1v1');
  const [selectedRegion, setSelectedRegion] = useState<OnlineRegion>('ANY');
  const [copiedId, setCopiedId] = useState(false);

  const isAuthed =
    accountId !== null &&
    social !== null &&
    (connectionState === 'connected' || connectionState === 'slow');
  const isBusy =
    connectionState === 'connecting' ||
    connectionState === 'joining' ||
    connectionState === 'reconnecting';
  const hasLiveMatchReady = localPlayerId !== null && matchId !== null && players.length > 0;

  const handleCopyId = async () => {
    if (!accountId) return;
    try {
      await navigator.clipboard.writeText(accountId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted iframes
    }
  };

  const handleConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = serverUrl.trim();
    const cleanName = playerName.trim();
    if (!cleanUrl) {
      setFormError('Bir WebSocket sunucu adresi girin (ör: ws://localhost:8080/ws veya wss://...).');
      return;
    }
    if (!cleanUrl.startsWith('ws://') && !cleanUrl.startsWith('wss://')) {
      setFormError('Sunucu adresi ws:// veya wss:// ile başlamalıdır.');
      return;
    }
    if (cleanName.length < 2) {
      setFormError('Oyuncu adı en az 2 karakter olmalıdır.');
      return;
    }
    setFormError('');
    onConnectLobby(cleanUrl, cleanName);
  };

  const selfProfile = social?.self ?? null;
  const kdRatio =
    selfProfile && selfProfile.deaths > 0
      ? (selfProfile.kills / selfProfile.deaths).toFixed(2)
      : selfProfile
        ? selfProfile.kills.toFixed(2)
        : '0.00';
  const xpPct = selfProfile
    ? Math.max(0, Math.min(100, Math.round((selfProfile.xp / Math.max(1, selfProfile.xpToNext)) * 100)))
    : 0;

  const activeModeForParty = party?.mode ?? selectedMode;
  const matchmakingDisabled =
    !isAuthed || activeCustomRoom !== null || (party !== null && party.leaderId !== accountId);

  return (
    <div className="fixed inset-0 z-20 flex items-start sm:items-center justify-center p-2.5 sm:p-5 bg-[#090d12]/88 overflow-y-auto">
      <div className="w-full max-w-5xl bg-[#11161d] border border-white/15 rounded-md p-3.5 sm:p-5 my-auto shadow-2xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-amber-400 text-[10px] sm:text-xs font-semibold tracking-wider">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span>TURKISH BATTLEGROUNDS · ONLİNE LOBİ</span>
            </div>
            {isAuthed && selfProfile ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => onViewProfile(selfProfile.accountId)}
                  className="font-display text-xl sm:text-2xl font-bold text-white hover:text-amber-300 transition-colors truncate"
                >
                  {selfProfile.name}
                </button>
                <button
                  type="button"
                  onClick={handleCopyId}
                  title="Oyuncu ID kopyala"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0a0f15] border border-white/15 text-[10px] font-mono text-amber-300 hover:border-amber-400/60"
                >
                  <span>{selfProfile.accountId}</span>
                  {copiedId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
                <div className="flex items-center gap-2 text-[11px] text-white/70">
                  <span className="font-semibold text-white">Sv.{selfProfile.level}</span>
                  <div className="w-20 sm:w-28 h-2 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-amber-500 transition-all" style={{ width: `${xpPct}%` }} />
                  </div>
                  <span className="font-mono text-[10px] text-white/55 tabular-nums">
                    {selfProfile.xp}/{selfProfile.xpToNext} XP
                  </span>
                </div>
              </div>
            ) : (
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight mt-0.5">
                Online Sunucu Bağlantısı
              </h2>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[36px] px-2.5 sm:px-3 rounded bg-[#1a222c] hover:bg-[#242e3b] border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
              aria-label="Ayarlar"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ayarlar</span>
            </button>
            {isAuthed && (
              <button
                type="button"
                onClick={onDisconnect}
                className="min-h-[36px] px-2.5 sm:px-3 rounded bg-red-950/75 hover:bg-red-900 border border-red-500/40 text-xs font-semibold text-red-100"
              >
                Çıkış
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDisconnect();
                onBack();
              }}
              className="min-h-[36px] px-2.5 sm:px-3 rounded bg-[#1a222c] hover:bg-[#242e3b] border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Menü</span>
            </button>
          </div>
        </div>

        {/* Real Connection & RTT Bar */}
        <div
          className={`mt-3 px-3 py-2 rounded border text-[11px] sm:text-xs flex flex-wrap items-center justify-between gap-2 ${STATE_BADGE_STYLE[connectionState]}`}
        >
          <div className="flex items-center gap-2 font-semibold min-w-0">
            {connectionState === 'unavailable' ||
            connectionState === 'expired' ||
            connectionState === 'disconnected' ? (
              <WifiOff className="w-4 h-4 shrink-0" />
            ) : isBusy ? (
              <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
            ) : (
              <Wifi className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{connectionLabel}</span>
            {connectionDetail && <span className="font-normal opacity-85 truncate">· {connectionDetail}</span>}
          </div>
          <div className="font-mono text-[11px] tabular-nums opacity-90 shrink-0">
            Ping: {rttMs !== null ? `${rttMs} ms` : '—'}
          </div>
        </div>

        {/* Server Notice Toast */}
        {notice && (
          <div
            className={`mt-2.5 px-3 py-2 rounded border text-xs flex items-center justify-between gap-2 ${NOTICE_STYLE[notice.kind]}`}
          >
            <span className="min-w-0">{notice.message}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              className="shrink-0 p-1 opacity-75 hover:opacity-100"
              aria-label="Kapat"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Incoming Party Invites */}
        {isAuthed && pendingPartyInvites.length > 0 && (
          <div className="mt-2.5 space-y-2">
            {pendingPartyInvites.map((inv) => (
              <div
                key={inv.inviteId}
                className="px-3 py-2.5 rounded border border-sky-400/50 bg-sky-950/60 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-100"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-4 h-4 text-sky-300 shrink-0" />
                  <span className="truncate">
                    <strong className="text-white">{inv.fromName}</strong> seni{' '}
                    <span className="font-semibold text-amber-300">{ONLINE_MODE_RULES[inv.mode].label}</span> takımına
                    davet etti.
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRespondPartyInvite(inv.inviteId, true)}
                    className="min-h-[34px] px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                  >
                    Kabul Et
                  </button>
                  <button
                    type="button"
                    onClick={() => onRespondPartyInvite(inv.inviteId, false)}
                    className="min-h-[34px] px-3 rounded bg-red-900/80 hover:bg-red-800 text-white text-[11px] font-semibold"
                  >
                    Reddet
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Resume active match shortcut if somehow still in lobby with live match */}
        {isAuthed && hasLiveMatchReady && (
          <div className="mt-2.5 px-3 py-2.5 rounded border border-emerald-400/50 bg-emerald-950/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-100">
              Aktif maç hazır · Oda <strong className="font-mono text-white">{roomId}</strong> ({players.length} oyuncu)
            </span>
            <button
              type="button"
              onClick={onEnterMatch}
              className="min-h-[34px] px-4 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Maça Gir
            </button>
          </div>
        )}

        {!isAuthed ? (
          <form onSubmit={handleConnectSubmit} className="mt-5 max-w-xl mx-auto space-y-4">
            <p className="text-xs text-white/65 leading-relaxed">
              Gerçek çok oyunculu lobiye bağlanarak arkadaş ekleyebilir, takım kurabilir, özel oda açabilir veya
              gerçek oyuncularla eşleşebilirsiniz. Sahte oyuncu, sahte kuyruk veya bot doldurma yoktur.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-white/75 mb-1">Oyuncu Adı</label>
                <input
                  type="text"
                  maxLength={18}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Örn: Demir"
                  className="w-full min-h-[42px] px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-sm text-white placeholder-white/30 focus:outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-white/75 mb-1">
                  WebSocket Sunucu Adresi
                </label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="ws://localhost:8080/ws"
                  className="w-full min-h-[42px] px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-sm font-mono text-white placeholder-white/30 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {!defaultServerUrl && (
              <div className="flex items-start gap-2 text-[11px] text-amber-200/85 bg-amber-950/35 border border-amber-500/25 rounded px-3 py-2.5">
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
                <span>
                  Genel sunucu adresi (<span className="font-mono">VITE_ONLINE_SERVER_URL</span>) tanımlı değil. Yerel
                  test için <span className="font-mono text-white">npm run online:server</span> komutunu çalıştırıp{' '}
                  <span className="font-mono text-white">ws://localhost:8080/ws</span> adresine bağlanabilirsiniz.
                </span>
              </div>
            )}

            {formError && (
              <div className="px-3 py-2 rounded bg-red-950/75 border border-red-500/45 text-xs text-red-200">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Globe className="w-4 h-4" />
              {isBusy ? 'Sunucuya bağlanılıyor...' : 'Lobiye Bağlan'}
            </button>
          </form>
        ) : (
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-4">
            {/* Left Column: Operator Card, Matchmaking, Party */}
            <div className="space-y-3.5 min-w-0">
              {/* Operator Appearance & Real Stats Card */}
              <div className="rounded border border-white/15 bg-[#0c1117] p-3.5">
                <div className="flex items-center gap-3">
                  {/* Stylized Tactical Operator Emblem */}
                  <div className="w-16 h-20 rounded bg-gradient-to-b from-[#1d2734] to-[#0e141c] border border-amber-500/35 flex flex-col items-center justify-center shrink-0 relative overflow-hidden">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-b from-amber-500/75 to-amber-800/80 border border-white/25 flex items-center justify-center mb-1">
                      <Shield className="w-4 h-4 text-white" />
                    </div>
                    <div className="w-10 h-6 rounded-t-md bg-gradient-to-b from-[#344457] to-[#1b2430] border-t border-x border-white/15" />
                    <div className="absolute bottom-1 text-[8px] font-mono text-amber-300/90 tracking-widest">
                      {selfProfile?.level ? `SV.${selfProfile.level}` : 'OP'}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold tracking-wider text-amber-400">OPERATÖR</span>
                      <button
                        type="button"
                        onClick={() => selfProfile && onViewProfile(selfProfile.accountId)}
                        className="text-[10px] font-semibold text-sky-300 hover:text-sky-200"
                      >
                        Profil
                      </button>
                    </div>
                    <div className="text-sm font-bold text-white truncate mt-0.5">{selfProfile?.name}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-white/60">
                      <Crosshair className="w-3 h-3 text-amber-400 shrink-0" />
                      <span className="truncate">MPT-76K · K9 · Kıyı Deposu</span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div className="rounded bg-[#141b24] py-1">
                        <div className="text-[11px] font-mono font-bold text-white tabular-nums">
                          {selfProfile?.matchesPlayed ?? 0}
                        </div>
                        <div className="text-[9px] text-white/45">Maç</div>
                      </div>
                      <div className="rounded bg-[#141b24] py-1">
                        <div className="text-[11px] font-mono font-bold text-emerald-300 tabular-nums">
                          {selfProfile?.wins ?? 0}
                        </div>
                        <div className="text-[9px] text-white/45">Zafer</div>
                      </div>
                      <div className="rounded bg-[#141b24] py-1">
                        <div className="text-[11px] font-mono font-bold text-amber-300 tabular-nums">{kdRatio}</div>
                        <div className="text-[9px] text-white/45">K/D</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Matchmaking Queue Card */}
              <LobbyMatchmakingCard
                selectedMode={activeModeForParty}
                selectedRegion={selectedRegion}
                matchmaking={matchmaking}
                disabled={matchmakingDisabled}
                onSelectMode={(m) => {
                  setSelectedMode(m);
                  if (party && party.leaderId === accountId) {
                    onSetPartyMode(m);
                  }
                }}
                onSelectRegion={setSelectedRegion}
                onStartQueue={() => onJoinMatchmaking(activeModeForParty, selectedRegion)}
                onCancelQueue={onCancelMatchmaking}
              />

              {/* Party Panel */}
              <LobbyPartyPanel
                accountId={accountId!}
                party={party}
                onCreateParty={onCreateParty}
                onLeaveParty={onLeaveParty}
                onSetReady={onSetPartyReady}
                onSetMode={onSetPartyMode}
                onKickMember={onKickPartyMember}
                onTransferLeader={onTransferPartyLeader}
                onCancelInvite={onCancelPartyInvite}
              />
            </div>

            {/* Right Column: Custom Rooms & Friends */}
            <div className="rounded border border-white/15 bg-[#0e1319] p-3.5 min-w-0 flex flex-col">
              <div className="grid grid-cols-2 gap-1.5 mb-3 bg-[#090d12] p-1 rounded border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setMainTab('rooms');
                    onRefreshRoomList();
                  }}
                  className={`min-h-[38px] rounded text-xs font-semibold transition-colors ${
                    mainTab === 'rooms'
                      ? 'bg-amber-600 text-white'
                      : 'text-white/65 hover:text-white hover:bg-white/5'
                  }`}
                >
                  Özel Odalar{activeCustomRoom ? ` (${activeCustomRoom.roomCode})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setMainTab('friends')}
                  className={`min-h-[38px] rounded text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                    mainTab === 'friends'
                      ? 'bg-amber-600 text-white'
                      : 'text-white/65 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Arkadaşlar</span>
                  {social && social.incomingRequests.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-mono leading-none">
                      {social.incomingRequests.length}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex-1 min-w-0">
                {mainTab === 'rooms' ? (
                  <LobbyCustomRoomTab
                    accountId={accountId!}
                    activeRoom={activeCustomRoom}
                    roomList={roomList}
                    onRefreshList={onRefreshRoomList}
                    onCreateRoom={onCreateCustomRoom}
                    onJoinRoom={onJoinCustomRoom}
                    onLeaveRoom={onLeaveCustomRoom}
                    onSwitchTeam={onSwitchCustomRoomTeam}
                    onSetReady={onSetCustomRoomReady}
                    onKickMember={onKickCustomRoomMember}
                    onStartRoom={onStartCustomRoom}
                  />
                ) : (
                  <LobbyFriendsTab
                    social={social!}
                    searchResults={searchResults}
                    onSearch={onSearchPlayers}
                    onSendFriendRequest={onSendFriendRequest}
                    onRespondRequest={onRespondFriendRequest}
                    onRemoveFriend={onRemoveFriend}
                    onBlock={onBlockPlayer}
                    onUnblock={onUnblockPlayer}
                    onInviteToParty={onSendPartyInvite}
                    onViewProfile={onViewProfile}
                  />
                )}
              </div>

              <div className="mt-3 pt-2.5 border-t border-white/10 text-[10px] text-white/45 flex flex-wrap items-center justify-between gap-2">
                <span>Harita: Kıyı Deposu · Protokol v2</span>
                <span>Kimlik ve istatistikler sunucu oturumuna bağlıdır.</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Player Profile Card Modal */}
      {viewedProfile && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/70">
          <div className="w-full max-w-sm rounded-md border border-white/15 bg-[#121821] p-4 space-y-3.5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold tracking-wider text-amber-400">OYUNCU PROFİLİ</div>
                <div className="text-lg font-bold text-white truncate">{viewedProfile.name}</div>
                <div className="text-[11px] font-mono text-white/55">
                  {viewedProfile.accountId} · {PRESENCE_LABELS[viewedProfile.status]}
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseProfile}
                className="min-w-[34px] min-h-[34px] rounded bg-white/8 hover:bg-white/15 text-white flex items-center justify-center"
                aria-label="Profili kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-white/75">
                <span className="font-semibold text-white">Seviye {viewedProfile.level}</span>
                <span className="font-mono text-white/55">
                  {viewedProfile.xp}/{viewedProfile.xpToNext} XP
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-amber-500"
                  style={{
                    width: `${Math.max(0, Math.min(100, Math.round((viewedProfile.xp / Math.max(1, viewedProfile.xpToNext)) * 100)))}%`,
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded bg-[#0b1016] border border-white/8 py-2">
                <div className="text-sm font-mono font-bold text-white">{viewedProfile.matchesPlayed}</div>
                <div className="text-[10px] text-white/50">Toplam Maç</div>
              </div>
              <div className="rounded bg-[#0b1016] border border-white/8 py-2">
                <div className="text-sm font-mono font-bold text-emerald-300">{viewedProfile.wins}</div>
                <div className="text-[10px] text-white/50">Galibiyet</div>
              </div>
              <div className="rounded bg-[#0b1016] border border-white/8 py-2">
                <div className="text-sm font-mono font-bold text-amber-300">{viewedProfile.kills}</div>
                <div className="text-[10px] text-white/50">Öldürme</div>
              </div>
              <div className="rounded bg-[#0b1016] border border-white/8 py-2">
                <div className="text-sm font-mono font-bold text-white/85">{viewedProfile.deaths}</div>
                <div className="text-[10px] text-white/50">Ölüm</div>
              </div>
            </div>

            {viewedProfile.accountId !== accountId && (
              <div className="flex flex-wrap gap-2 pt-1">
                {!viewedProfile.isFriend && !viewedProfile.pendingOutgoing && (
                  <button
                    type="button"
                    onClick={() => onSendFriendRequest(viewedProfile.accountId)}
                    className="flex-1 min-h-[38px] rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Arkadaş Ekle
                  </button>
                )}
                {viewedProfile.isFriend &&
                  viewedProfile.status !== 'offline' &&
                  viewedProfile.status !== 'in_match' && (
                    <button
                      type="button"
                      onClick={() => {
                        onSendPartyInvite(viewedProfile.accountId);
                        onCloseProfile();
                      }}
                      className="flex-1 min-h-[38px] rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold"
                    >
                      Takıma Davet Et
                    </button>
                  )}
                {!viewedProfile.isBlocked && (
                  <button
                    type="button"
                    onClick={() => {
                      onBlockPlayer(viewedProfile.accountId);
                      onCloseProfile();
                    }}
                    className="min-h-[38px] px-3 rounded bg-red-950/80 hover:bg-red-900 border border-red-500/40 text-red-200 text-xs font-semibold"
                  >
                    Engelle
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
