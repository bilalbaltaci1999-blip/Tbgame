/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, Settings, LogOut } from 'lucide-react';
import { BuyMenuModal } from './components/BuyMenuModal';
import { MainMenu } from './components/MainMenu';
import { MatchEndModal } from './components/MatchEndModal';
import { OnlineLobbyModal } from './components/OnlineLobbyModal';
import { ScoreboardModal } from './components/ScoreboardModal';
import { SettingsModal } from './components/SettingsModal';
import { SquadCommandBar } from './components/SquadCommandBar';
import { TacticalHUD } from './components/TacticalHUD';
import { TeamSelectModal } from './components/TeamSelectModal';
import { TouchControls } from './components/TouchControls';
import { GameEngine } from './game/GameEngine';
import { SettingsManager } from './game/SettingsManager';
import { GameMode, GameSettings, HudSnapshot, ShopItemId, SquadCommandId, TeamId } from './game/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const settingsManager = useMemo(() => new SettingsManager(), []);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [settings, setSettings] = useState<GameSettings>(() => settingsManager.get());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [squadBarOpen, setSquadBarOpen] = useState(false);
  const [buyMenuOpen, setBuyMenuOpen] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = settingsManager.subscribe(setSettings);
    return unsub;
  }, [settingsManager]);

  // Keep engine input lock synchronized with modal overlays
  useEffect(() => {
    engineRef.current?.setOverlayOpen(buyMenuOpen || scoreboardOpen);
  }, [buyMenuOpen, scoreboardOpen]);

  // Close transient match overlays on match end or leaving playing screen
  useEffect(() => {
    if (!hud || hud.screen !== 'playing' || hud.roundPhase === 'match_end') {
      setBuyMenuOpen(false);
      setScoreboardOpen(false);
      setSquadBarOpen(false);
    }
  }, [hud?.screen, hud?.roundPhase]);

  // Auto-close buy menu immediately when buy window closes (e.g. timer expires -> live)
  useEffect(() => {
    if (buyMenuOpen && !hud?.canBuy) {
      setBuyMenuOpen(false);
    }
  }, [buyMenuOpen, hud?.canBuy]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (hud?.screen !== 'playing' || hud.roundPhase === 'match_end') {
        return;
      }
      if (hud.mode === 'online' && e.code === 'Tab') {
        e.preventDefault();
        setScoreboardOpen((prev) => !prev);
        return;
      }
      if (hud.mode !== 'tactical5v5') {
        return;
      }
      if (e.code === 'KeyV' && hud.player.alive && !buyMenuOpen && !scoreboardOpen) {
        setSquadBarOpen((prev) => !prev);
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        if (buyMenuOpen) {
          setBuyMenuOpen(false);
        } else if (hud.canBuy) {
          setScoreboardOpen(false);
          setSquadBarOpen(false);
          setBuyMenuOpen(true);
        }
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setBuyMenuOpen(false);
        setSquadBarOpen(false);
        setScoreboardOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud?.screen, hud?.mode, hud?.player.alive, hud?.roundPhase, hud?.canBuy, buyMenuOpen, scoreboardOpen]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let engine: GameEngine | null = null;
    try {
      engine = new GameEngine(el, settingsManager, (snapshot) => {
        setHud(snapshot);
      });
      engineRef.current = engine;
      setInitError(null);
    } catch (err) {
      setInitError(
        err instanceof Error && err.message
          ? `3D motoru başlatılamadı: ${err.message}`
          : 'Bu cihaz veya tarayıcı WebGL 3D grafik desteğini etkinleştiremiyor.',
      );
    }

    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, [settingsManager]);

  const anyOverlayOpen = buyMenuOpen || scoreboardOpen;
  const showTouchControls =
    hud?.screen === 'playing' &&
    !anyOverlayOpen &&
    hud.roundPhase !== 'match_end' &&
    (settings.showTouchControls === 'always' ||
      (settings.showTouchControls === 'auto' && !!hud.isTouchDevice));

  const handleOpenTeamSelect = () => {
    setSettingsOpen(false);
    engineRef.current?.openTeamSelect();
  };

  const handleSelectTeam = (team: TeamId) => {
    engineRef.current?.setPlayerTeam(team);
  };

  const handleStartMode = (mode: GameMode) => {
    setSettingsOpen(false);
    setSquadBarOpen(false);
    setBuyMenuOpen(false);
    setScoreboardOpen(false);
    engineRef.current?.startMode(mode);
  };

  const handlePause = () => {
    setSquadBarOpen(false);
    setBuyMenuOpen(false);
    setScoreboardOpen(false);
    engineRef.current?.pause();
  };

  const handleResume = () => {
    setSettingsOpen(false);
    engineRef.current?.resume();
  };

  const handleRestart = () => {
    setSettingsOpen(false);
    setSquadBarOpen(false);
    setBuyMenuOpen(false);
    setScoreboardOpen(false);
    engineRef.current?.restartMatch();
  };

  const handleReturnMenu = () => {
    setSettingsOpen(false);
    setSquadBarOpen(false);
    setBuyMenuOpen(false);
    setScoreboardOpen(false);
    engineRef.current?.returnToMenu();
  };

  const handleIssueSquadCommand = (cmd: SquadCommandId) => {
    engineRef.current?.issueSquadCommand(cmd);
  };

  const handlePurchaseItem = (itemId: ShopItemId) => {
    engineRef.current?.purchaseItem(itemId);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0e1114]">
      {/* Isolated WebGL canvas container — React HUD overlays never unmount it */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Graceful WebGL initialization failure notice */}
      {initError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1114]/95 p-6 text-center">
          <div className="max-w-md bg-[#12161c] border border-white/15 rounded-md p-6">
            <h2 className="font-display text-2xl font-bold text-white">3D Görüntü Başlatılamadı</h2>
            <p className="mt-2 text-sm text-white/75">{initError}</p>
          </div>
        </div>
      )}

      {/* Graceful WebGL context-lost notice */}
      {hud?.contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1114]/92 p-6 text-center">
          <div className="max-w-sm">
            <h2 className="font-display text-2xl font-bold text-white">Grafik Bağlantısı Kesildi</h2>
            <p className="mt-2 text-sm text-white/70">
              WebGL bağlamı geçici olarak kayboldu. Sayfa geri yüklendiğinde oyun devam edecektir.
            </p>
          </div>
        </div>
      )}

      {/* Main Menu Overlay */}
      {hud?.screen === 'menu' && (
        <MainMenu
          onStartMode={handleStartMode}
          onOpenTeamSelect={handleOpenTeamSelect}
          onOpenOnlineLobby={() => {
            setSettingsOpen(false);
            engineRef.current?.openOnlineLobby();
          }}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {/* Online Multiplayer Lobby */}
      {hud?.screen === 'online_lobby' && engineRef.current && (() => {
        const engine = engineRef.current;
        const lobby = engine.getOnlineLobbyData();
        const defaultUrl = (import.meta.env.VITE_ONLINE_SERVER_URL as string | undefined) ?? '';
        return (
          <OnlineLobbyModal
            connectionState={lobby.connectionState}
            connectionLabel={lobby.connectionLabel}
            connectionDetail={lobby.connectionDetail}
            rttMs={lobby.rttMs}
            accountId={lobby.accountId}
            roomId={lobby.roomId}
            matchId={lobby.matchId}
            players={lobby.players}
            localPlayerId={lobby.localPlayerId}
            defaultServerUrl={defaultUrl}
            social={lobby.social}
            searchResults={lobby.searchResults}
            viewedProfile={lobby.viewedProfile}
            party={lobby.party}
            pendingPartyInvites={lobby.pendingPartyInvites}
            roomList={lobby.roomList}
            activeCustomRoom={lobby.activeCustomRoom}
            matchmaking={lobby.matchmaking}
            notice={lobby.notice}
            onConnectLobby={(url, name) => engine.connectOnlineLobby(url, name)}
            onDisconnect={() => engine.disconnectOnline()}
            onEnterMatch={() => engine.enterOnlineMatch()}
            onOpenSettings={() => setSettingsOpen(true)}
            onBack={handleReturnMenu}
            onDismissNotice={() => engine.dismissOnlineNotice()}
            onCloseProfile={() => engine.closeOnlineProfile()}
            onSearchPlayers={(q) => engine.onlineSearchPlayers(q)}
            onViewProfile={(id) => engine.onlineViewProfile(id)}
            onSendFriendRequest={(id) => engine.onlineSendFriendRequest(id)}
            onRespondFriendRequest={(reqId, accept) => engine.onlineRespondFriendRequest(reqId, accept)}
            onRemoveFriend={(id) => engine.onlineRemoveFriend(id)}
            onBlockPlayer={(id) => engine.onlineBlockPlayer(id)}
            onUnblockPlayer={(id) => engine.onlineUnblockPlayer(id)}
            onCreateParty={(mode) => engine.onlineCreateParty(mode)}
            onSendPartyInvite={(id) => engine.onlineSendPartyInvite(id)}
            onRespondPartyInvite={(invId, accept) => engine.onlineRespondPartyInvite(invId, accept)}
            onCancelPartyInvite={(invId) => engine.onlineCancelPartyInvite(invId)}
            onLeaveParty={() => engine.onlineLeaveParty()}
            onKickPartyMember={(id) => engine.onlineKickPartyMember(id)}
            onTransferPartyLeader={(id) => engine.onlineTransferPartyLeader(id)}
            onSetPartyReady={(ready) => engine.onlineSetPartyReady(ready)}
            onSetPartyMode={(mode) => engine.onlineSetPartyMode(mode)}
            onRefreshRoomList={() => engine.onlineRefreshRoomList()}
            onCreateCustomRoom={(params) => engine.onlineCreateCustomRoom(params)}
            onJoinCustomRoom={(code, pw) => engine.onlineJoinCustomRoom(code, pw)}
            onLeaveCustomRoom={() => engine.onlineLeaveCustomRoom()}
            onSwitchCustomRoomTeam={(team) => engine.onlineSwitchCustomRoomTeam(team)}
            onSetCustomRoomReady={(ready) => engine.onlineSetCustomRoomReady(ready)}
            onKickCustomRoomMember={(id) => engine.onlineKickCustomRoomMember(id)}
            onStartCustomRoom={() => engine.onlineStartCustomRoom()}
            onJoinMatchmaking={(mode, region) => engine.onlineJoinMatchmaking(mode, region)}
            onCancelMatchmaking={() => engine.onlineCancelMatchmaking()}
          />
        );
      })()}

      {/* Team Select Screen */}
      {hud?.screen === 'team_select' && (
        <TeamSelectModal
          selectedTeam={hud.playerTeam}
          botsPerTeam={settings.botsPerTeam}
          roundsToWin={settings.roundsToWin}
          enableSideSwap={settings.enableSideSwap}
          onSelectTeam={handleSelectTeam}
          onStartMatch={() => handleStartMode('tactical5v5')}
          onBack={handleReturnMenu}
        />
      )}

      {/* In-Game HUD */}
      {hud?.screen === 'playing' && (
        <>
          <TacticalHUD
            hud={hud}
            radarLayout={engineRef.current?.getRadarLayout()}
            showTouchControls={showTouchControls}
            overlayOpen={anyOverlayOpen}
            onPause={handlePause}
            onRestart={handleRestart}
            onRequestLock={() => engineRef.current?.requestPointerLock()}
            onOpenBuyMenu={() => {
              if (!hud.canBuy) return;
              setScoreboardOpen(false);
              setSquadBarOpen(false);
              setBuyMenuOpen(true);
            }}
            onOpenScoreboard={() => {
              setBuyMenuOpen(false);
              setSquadBarOpen(false);
              setScoreboardOpen(true);
            }}
          />
          {hud.mode === 'tactical5v5' && hud.roundPhase !== 'match_end' && !anyOverlayOpen && (
            <SquadCommandBar
              open={squadBarOpen}
              onToggleOpen={() => setSquadBarOpen((prev) => !prev)}
              activeCommand={hud.activeSquadCommand}
              onIssueCommand={handleIssueSquadCommand}
              disabled={!hud.player.alive}
              showTouchControls={showTouchControls}
            />
          )}
          {engineRef.current && (
            <TouchControls
              touchInput={engineRef.current.touchInput}
              visible={showTouchControls}
              crouching={hud.player.crouching}
              adsActive={hud.player.adsProgress > 0.25}
              sprintLockEnabled={settings.autoSprintLock}
              fireMode={hud.weapon.fireMode}
              canToggleFireMode={hud.weapon.category === 'rifle'}
              reloading={hud.weapon.reloading}
            />
          )}

          {/* Equipment Buy Menu */}
          {buyMenuOpen && hud.mode === 'tactical5v5' && hud.canBuy && hud.roundPhase !== 'match_end' && (
            <BuyMenuModal
              money={hud.playerMoney}
              timerSec={hud.roundTimerSec}
              canBuy={hud.canBuy}
              ownedWeapons={hud.ownedWeapons}
              activeWeaponId={hud.weapon.id}
              currentArmor={hud.player.armor}
              hasHelmet={hud.player.hasHelmet}
              needsAmmo={engineRef.current?.needsAmmoRefill() ?? false}
              feedback={hud.shopFeedback}
              onPurchase={handlePurchaseItem}
              onSkipBuy={() => engineRef.current?.skipBuyPhase()}
              onClose={() => setBuyMenuOpen(false)}
            />
          )}

          {/* Live Scoreboard Overlay */}
          {scoreboardOpen && (hud.mode === 'tactical5v5' || hud.mode === 'online') && hud.roundPhase !== 'match_end' && (
            <ScoreboardModal
              scores={hud.scores}
              entries={hud.scoreboard}
              roundNumber={hud.roundNumber}
              maxRoundsToWin={hud.maxRoundsToWin}
              playerTeam={hud.playerTeam}
              onClose={() => setScoreboardOpen(false)}
            />
          )}

          {/* Match End Summary Screen */}
          {hud.roundPhase === 'match_end' && hud.matchSummary && (
            <MatchEndModal
              summary={hud.matchSummary}
              onRestart={handleRestart}
              onReturnMenu={handleReturnMenu}
            />
          )}
        </>
      )}

      {/* Pause Overlay */}
      {hud?.screen === 'paused' && !settingsOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/62 p-4">
          <div className="w-full max-w-xs bg-[#12161c] border border-white/15 rounded-md p-6 text-center">
            <h2 className="font-display text-3xl font-bold tracking-wide text-white">DURAKLATILDI</h2>
            <div className="mt-2 text-xs text-white/60 tabular-nums">
              {hud.mode === 'online'
                ? `Online Oda ${hud.online?.roomId ?? ''} · Kırmızı ${hud.scores.gunes} - ${hud.scores.ay} Mavi`
                : hud.mode === 'tactical5v5'
                  ? `${hud.botsPerTeam + 1}v${hud.botsPerTeam + 1} · Kırmızı ${hud.scores.gunes} - ${hud.scores.ay} Mavi`
                  : `Eğitim Poligonu · ${hud.player.kills} İsabet`}
            </div>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleResume}
                className="w-full py-2.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4" />
                Devam Et
              </button>
              {hud.mode !== 'online' && (
                <button
                  type="button"
                  onClick={handleRestart}
                  className="w-full py-2.5 rounded bg-[#1b222b] hover:bg-[#242d38] border border-white/15 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  Yeniden Başlat
                </button>
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="w-full py-2.5 rounded bg-[#1b222b] hover:bg-[#242d38] border border-white/15 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Settings className="w-4 h-4" />
                Ayarlar
              </button>
              <button
                type="button"
                onClick={handleReturnMenu}
                className="w-full py-2.5 rounded hover:bg-white/10 text-white/75 text-sm font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Ana Menü
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onUpdate={(patch) => settingsManager.update(patch)}
          onReset={() => settingsManager.reset()}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
