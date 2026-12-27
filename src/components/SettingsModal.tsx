import React from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import { BotDifficulty, GameSettings, GraphicsQuality } from '../game/types';

interface SettingsModalProps {
  settings: GameSettings;
  onUpdate: (patch: Partial<GameSettings>) => void;
  onReset: () => void;
  onClose: () => void;
}

const QUALITY_OPTIONS: Array<{ value: GraphicsQuality; label: string }> = [
  { value: 'low', label: 'Düşük' },
  { value: 'medium', label: 'Orta' },
  { value: 'high', label: 'Yüksek' },
];

const TOUCH_OPTIONS: Array<{ value: 'auto' | 'always' | 'off'; label: string }> = [
  { value: 'auto', label: 'Otomatik' },
  { value: 'always', label: 'Açık' },
  { value: 'off', label: 'Kapalı' },
];

const DIFFICULTY_OPTIONS: Array<{ value: BotDifficulty; label: string }> = [
  { value: 'easy', label: 'Kolay' },
  { value: 'medium', label: 'Orta' },
  { value: 'hard', label: 'Zor' },
];

const TEAM_SIZE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 2, label: '3v3' },
  { value: 3, label: '4v4' },
  { value: 4, label: '5v5' },
];

const ROUNDS_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 3, label: 'İlk 3' },
  { value: 5, label: 'İlk 5' },
  { value: 7, label: 'İlk 7' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdate,
  onReset,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/68 p-4">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-[#12161c] border border-white/15 rounded-md p-6 text-[#eef1f3]">
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <h2 className="font-display text-2xl font-bold tracking-wide">Ayarlar</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Ayarları Kapat"
            className="w-9 h-9 rounded hover:bg-white/10 flex items-center justify-center text-white/75"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm">
          {/* Bot Difficulty */}
          <div>
            <div className="text-xs text-white/65 mb-2 font-medium">Bot Zorluğu</div>
            <div className="grid grid-cols-3 gap-1.5 bg-[#0b0e12] p-1 rounded">
              {DIFFICULTY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdate({ botDifficulty: opt.value })}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    settings.botDifficulty === opt.value
                      ? 'bg-amber-600 text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Match Team Size */}
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-white/65 font-medium">Maç Boyutu</span>
              <span className="text-[10px] text-white/45">Sonraki maçta geçerli</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 bg-[#0b0e12] p-1 rounded">
              {TEAM_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdate({ botsPerTeam: opt.value })}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    settings.botsPerTeam === opt.value
                      ? 'bg-amber-600 text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Rounds to Win */}
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-white/65 font-medium">Raund Hedefi</span>
              <span className="text-[10px] text-white/45">Sonraki maçta geçerli</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 bg-[#0b0e12] p-1 rounded">
              {ROUNDS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdate({ roundsToWin: opt.value })}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    settings.roundsToWin === opt.value
                      ? 'bg-amber-600 text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Halftime Side Swap */}
          <div className="flex items-center justify-between gap-3 py-1">
            <div>
              <div className="text-xs text-white/75 font-medium">Taraf Değiştirme</div>
              <div className="text-[10px] text-white/45">Yarıda takımlar doğma alanlarını değiştirir</div>
            </div>
            <button
              type="button"
              onClick={() => onUpdate({ enableSideSwap: !settings.enableSideSwap })}
              className={`px-3.5 py-1.5 rounded text-xs font-semibold transition-colors shrink-0 ${
                settings.enableSideSwap
                  ? 'bg-amber-600 text-white'
                  : 'bg-[#0b0e12] border border-white/15 text-white/65'
              }`}
            >
              {settings.enableSideSwap ? 'Açık' : 'Kapalı'}
            </button>
          </div>

          {/* Graphics Quality */}
          <div>
            <div className="text-xs text-white/65 mb-2 font-medium">Grafik Kalitesi</div>
            <div className="grid grid-cols-3 gap-1.5 bg-[#0b0e12] p-1 rounded">
              {QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdate({ graphicsQuality: opt.value })}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    settings.graphicsQuality === opt.value
                      ? 'bg-amber-600 text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Touch Controls Visibility */}
          <div>
            <div className="text-xs text-white/65 mb-2 font-medium">Mobil Dokunmatik Kontroller</div>
            <div className="grid grid-cols-3 gap-1.5 bg-[#0b0e12] p-1 rounded">
              {TOUCH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdate({ showTouchControls: opt.value })}
                  className={`py-2 text-xs font-semibold rounded transition-colors ${
                    settings.showTouchControls === opt.value
                      ? 'bg-amber-600 text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Mouse Sensitivity */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-white/65 font-medium">Fare Hassasiyeti</span>
              <span className="font-mono tabular-nums text-white">{settings.sensitivity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.25}
              max={3.0}
              step={0.05}
              value={settings.sensitivity}
              onChange={(e) => onUpdate({ sensitivity: parseFloat(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          {/* Touch Look Sensitivity */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-white/65 font-medium">Dokunmatik Kamera Hassasiyeti</span>
              <span className="font-mono tabular-nums text-white">{settings.touchSensitivity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={3.0}
              step={0.05}
              value={settings.touchSensitivity}
              onChange={(e) => onUpdate({ touchSensitivity: parseFloat(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          {/* Camera Motion Effects */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-white/65 font-medium">Kamera Hareket Efektleri</span>
              <span className="font-mono tabular-nums text-white">{Math.round(settings.motionEffects * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.motionEffects}
              onChange={(e) => onUpdate({ motionEffects: parseFloat(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          {/* Master Audio */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-white/65 font-medium">Ses Düzeyi</span>
              <button
                type="button"
                onClick={() => onUpdate({ muted: !settings.muted })}
                className="flex items-center gap-1.5 text-white/80 hover:text-white"
              >
                {settings.muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
                <span className="font-mono tabular-nums">
                  {settings.muted ? 'Sessiz' : `${Math.round(settings.masterVolume * 100)}%`}
                </span>
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.masterVolume}
              onChange={(e) => onUpdate({ masterVolume: parseFloat(e.target.value), muted: false })}
              className="w-full accent-amber-500"
            />
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between">
          <button
            type="button"
            onClick={onReset}
            className="text-xs text-white/65 hover:text-white underline underline-offset-4"
          >
            Varsayılanlara Dön
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition-colors"
          >
            Kaydet ve Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
