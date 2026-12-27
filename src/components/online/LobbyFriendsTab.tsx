import React, { useState } from 'react';
import {
  Ban,
  Check,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  PRESENCE_LABELS,
  PresenceStatus,
  PublicPlayerProfile,
  SocialStateSnapshot,
} from '../../game/online/protocol';

interface LobbyFriendsTabProps {
  social: SocialStateSnapshot;
  searchResults: PublicPlayerProfile[];
  onSearch: (query: string) => void;
  onSendFriendRequest: (accountId: string) => void;
  onRespondRequest: (requestId: string, accept: boolean) => void;
  onRemoveFriend: (accountId: string) => void;
  onBlock: (accountId: string) => void;
  onUnblock: (accountId: string) => void;
  onInviteToParty: (accountId: string) => void;
  onViewProfile: (accountId: string) => void;
}

const STATUS_DOT: Record<PresenceStatus, string> = {
  online: 'bg-emerald-400',
  in_party: 'bg-sky-400',
  in_room: 'bg-amber-400',
  matchmaking: 'bg-amber-300',
  in_match: 'bg-red-400',
  offline: 'bg-white/25',
};

export const LobbyFriendsTab: React.FC<LobbyFriendsTabProps> = ({
  social,
  searchResults,
  onSearch,
  onSendFriendRequest,
  onRespondRequest,
  onRemoveFriend,
  onBlock,
  onUnblock,
  onInviteToParty,
  onViewProfile,
}) => {
  const [subTab, setSubTab] = useState<'list' | 'search' | 'requests' | 'blocked'>('list');
  const [query, setQuery] = useState('');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length >= 2) onSearch(query.trim());
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Compact sub-tabs */}
      <div className="grid grid-cols-4 gap-1 bg-[#0b0f14] p-1 rounded border border-white/10">
        {[
          { id: 'list', label: `Liste (${social.friends.length})` },
          { id: 'search', label: 'Ara' },
          { id: 'requests', label: `İstek (${social.incomingRequests.length})` },
          { id: 'blocked', label: `Engel (${social.blocked.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`min-h-[34px] px-1.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap truncate ${
              subTab === t.id
                ? 'bg-amber-600 text-white'
                : 'text-white/65 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'list' && (
        <div className="space-y-1.5 max-h-[270px] overflow-y-auto pr-0.5">
          {social.friends.length === 0 ? (
            <div className="text-center py-8 text-xs text-white/45 border border-dashed border-white/12 rounded">
              Henüz arkadaşın yok. “Ara” sekmesinden oyuncu adı veya <span className="font-mono text-white/70">TB-XXXXXX</span> ID ile ekleyebilirsin.
            </div>
          ) : (
            social.friends.map((f) => (
              <div
                key={f.accountId}
                className="flex items-center justify-between gap-2 p-2.5 rounded bg-[#0c1117] border border-white/10"
              >
                <button
                  type="button"
                  onClick={() => onViewProfile(f.accountId)}
                  className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                >
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${STATUS_DOT[f.status]}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {f.name} <span className="text-[10px] text-white/45 font-mono">Sv.{f.level}</span>
                    </div>
                    <div className="text-[10px] text-white/55 truncate">
                      {PRESENCE_LABELS[f.status]} · <span className="font-mono">{f.accountId}</span>
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {f.status !== 'offline' && f.status !== 'in_match' && (
                    <button
                      type="button"
                      onClick={() => onInviteToParty(f.accountId)}
                      title="Takıma davet et"
                      aria-label="Takıma davet et"
                      className="min-w-[34px] min-h-[34px] rounded bg-emerald-700/80 hover:bg-emerald-600 text-white flex items-center justify-center"
                    >
                      <Users className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveFriend(f.accountId)}
                    title="Arkadaşlıktan çıkar"
                    aria-label="Arkadaşlıktan çıkar"
                    className="min-w-[34px] min-h-[34px] rounded bg-white/8 hover:bg-white/15 text-white/75 flex items-center justify-center"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onBlock(f.accountId)}
                    title="Engelle"
                    aria-label="Engelle"
                    className="min-w-[34px] min-h-[34px] rounded bg-red-950/70 hover:bg-red-900/70 text-red-300 flex items-center justify-center"
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'search' && (
        <div className="space-y-2.5">
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ad veya TB-XXXXXX ID"
              maxLength={24}
              className="flex-1 min-w-0 px-3 py-2 rounded bg-[#0c1015] border border-white/15 text-xs text-white placeholder-white/35 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-3.5 min-h-[38px] rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              Ara
            </button>
          </form>
          <div className="space-y-1.5 max-h-[225px] overflow-y-auto">
            {searchResults.length === 0 ? (
              <div className="text-center py-6 text-xs text-white/45">
                Sonuç göstermek için çevrim içi/kayıtlı oyuncu adı veya ID arayın.
              </div>
            ) : (
              searchResults.map((p) => (
                <div
                  key={p.accountId}
                  className="flex items-center justify-between gap-2 p-2.5 rounded bg-[#0c1117] border border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => onViewProfile(p.accountId)}
                    className="min-w-0 text-left flex-1"
                  >
                    <div className="text-xs font-semibold text-white truncate">
                      {p.name} <span className="text-[10px] text-white/45 font-mono">Sv.{p.level}</span>
                    </div>
                    <div className="text-[10px] text-white/50 font-mono truncate">
                      {p.accountId} · {PRESENCE_LABELS[p.status]}
                    </div>
                  </button>
                  {p.isFriend ? (
                    <span className="text-[10px] text-emerald-300 font-semibold px-2">Arkadaş</span>
                  ) : p.pendingOutgoing ? (
                    <span className="text-[10px] text-amber-300 font-semibold px-2">Bekliyor</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSendFriendRequest(p.accountId)}
                      className="min-h-[34px] px-2.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Ekle
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'requests' && (
        <div className="space-y-3 max-h-[270px] overflow-y-auto">
          <div>
            <div className="text-[10px] font-semibold text-white/55 tracking-wider mb-1.5">
              GELEN İSTEKLER ({social.incomingRequests.length})
            </div>
            {social.incomingRequests.length === 0 ? (
              <div className="text-xs text-white/40 py-2">Bekleyen gelen istek yok.</div>
            ) : (
              <div className="space-y-1.5">
                {social.incomingRequests.map((r) => (
                  <div
                    key={r.requestId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded bg-[#0c1117] border border-white/10"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{r.fromName}</div>
                      <div className="text-[10px] text-white/45 font-mono">
                        {r.fromId} · Sv.{r.fromLevel}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRespondRequest(r.requestId, true)}
                        className="min-w-[36px] min-h-[36px] rounded bg-emerald-700 hover:bg-emerald-600 text-white flex items-center justify-center"
                        aria-label="Kabul et"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespondRequest(r.requestId, false)}
                        className="min-w-[36px] min-h-[36px] rounded bg-red-900/75 hover:bg-red-800 text-white flex items-center justify-center"
                        aria-label="Reddet"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {social.outgoingRequests.length > 0 && (
            <div>
              <div className="text-[10px] font-semibold text-white/55 tracking-wider mb-1.5">
                GİDEN İSTEKLER ({social.outgoingRequests.length})
              </div>
              <div className="space-y-1">
                {social.outgoingRequests.map((r) => (
                  <div
                    key={r.requestId}
                    className="flex items-center justify-between p-2 rounded bg-[#0c1117]/70 border border-white/8 text-xs text-white/75"
                  >
                    <span>{r.toName}</span>
                    <span className="text-[10px] text-amber-300">Yanıt bekleniyor</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'blocked' && (
        <div className="space-y-1.5 max-h-[270px] overflow-y-auto">
          {social.blocked.length === 0 ? (
            <div className="text-center py-6 text-xs text-white/45">Engellenen oyuncu yok.</div>
          ) : (
            social.blocked.map((b) => (
              <div
                key={b.accountId}
                className="flex items-center justify-between gap-2 p-2.5 rounded bg-[#0c1117] border border-white/10"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{b.name}</div>
                  <div className="text-[10px] text-white/45 font-mono">{b.accountId}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUnblock(b.accountId)}
                  className="min-h-[34px] px-2.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white shrink-0"
                >
                  Engeli Kaldır
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
