/**
 * Procedural Web Audio API synthesizer for Turkish BATTLEGROUNDS.
 * Zero external audio files — all gunfire, reload, footsteps, hits, and round cues
 * are synthesized cleanly in code with per-event rate limiting to avoid clipping.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.7;
  private muted = false;
  private lastPlayed = new Map<string, number>();

  unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
        this.createNoiseBuffer();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // Browser autoplay policy may reject until direct user gesture
        });
      }
    } catch {
      // Fail gracefully if Web Audio is unavailable
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.2);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  private canPlay(key: string, minIntervalMs: number): boolean {
    if (this.muted || this.volume <= 0.001) return false;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return false;
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  playShot(weaponId: 'mpt76k' | 'k9', distanceAttenuation = 1): void {
    const key = distanceAttenuation < 0.99 ? `bot_shot_${weaponId}` : `shot_${weaponId}`;
    if (!this.canPlay(key, distanceAttenuation < 0.99 ? 90 : 45)) return;
    const ctx = this.ctx!;
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const gainScale = Math.max(0.08, Math.min(1, distanceAttenuation));

    // Punchy low-end body oscillator
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = weaponId === 'mpt76k' ? 'triangle' : 'sine';
    const startFreq = weaponId === 'mpt76k' ? 165 : 220;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (weaponId === 'mpt76k' ? 0.11 : 0.08));
    oscGain.gain.setValueAtTime((weaponId === 'mpt76k' ? 0.42 : 0.28) * gainScale, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (weaponId === 'mpt76k' ? 0.14 : 0.1));
    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.16);

    // Noise crack + outdoor slap tail
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(weaponId === 'mpt76k' ? 1350 : 1800, now);
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.18);
      filter.Q.value = weaponId === 'mpt76k' ? 0.65 : 0.9;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime((weaponId === 'mpt76k' ? 0.48 : 0.3) * gainScale, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + (weaponId === 'mpt76k' ? 0.21 : 0.13));

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      noise.start(now, Math.random() * 0.3, 0.24);
    }
  }

  playEmptyClick(): void {
    if (!this.canPlay('empty', 140)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playReloadStep(stage: 'out' | 'in' | 'bolt'): void {
    if (!this.canPlay(`reload_${stage}`, 80)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    if (stage === 'out') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.09);
      g.gain.setValueAtTime(0.14, now);
    } else if (stage === 'in') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(410, now + 0.07);
      g.gain.setValueAtTime(0.18, now);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.055);
      g.gain.setValueAtTime(0.11, now);
    }
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playSwitchWeapon(): void {
    if (!this.canPlay('switch', 120)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.06);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playHitMarker(kind: 'normal' | 'headshot' | 'kill'): void {
    if (!this.canPlay(`hit_${kind}`, 35)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    if (kind === 'headshot') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1420, now);
      osc.frequency.exponentialRampToValueAtTime(1880, now + 0.07);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    } else if (kind === 'kill') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.11);
      g.gain.setValueAtTime(0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.035);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    }
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playFootstep(sprinting: boolean): void {
    if (!this.canPlay('step', sprinting ? 260 : 390)) return;
    if (!this.noiseBuffer) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = sprinting ? 480 : 340;

    const g = ctx.createGain();
    g.gain.setValueAtTime(sprinting ? 0.095 : 0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    noise.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain!);
    noise.start(now, Math.random() * 0.4, 0.08);
  }

  playJump(): void {
    if (!this.canPlay('jump', 180)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.08);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playLand(intensity: number): void {
    if (!this.canPlay('land', 180)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const scale = Math.max(0.3, Math.min(1, intensity));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.1);
    g.gain.setValueAtTime(0.14 * scale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playRoundCue(kind: 'start' | 'win' | 'lose' | 'buy_ok' | 'buy_fail' | 'side_swap' | 'score' | 'match_win' | 'match_lose'): void {
    if (!this.canPlay(`round_${kind}`, kind === 'buy_ok' || kind === 'buy_fail' ? 80 : 350)) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noteMap: Record<typeof kind, number[]> = {
      start: [330, 440],
      win: [392, 494, 587],
      lose: [311, 277, 233],
      buy_ok: [523, 659],
      buy_fail: [220, 175],
      side_swap: [392, 523, 392, 587],
      score: [440, 554],
      match_win: [392, 494, 587, 784],
      match_lose: [311, 261, 220, 175],
    };
    const notes = noteMap[kind];
    const oscType: OscillatorType = kind === 'buy_fail' ? 'sawtooth' : 'triangle';
    const noteDur = kind === 'buy_ok' || kind === 'buy_fail' ? 0.08 : 0.22;
    const step = kind === 'buy_ok' || kind === 'buy_fail' ? 0.055 : 0.09;
    const vol = kind === 'buy_ok' || kind === 'buy_fail' ? 0.09 : 0.12;

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = oscType;
      const t = now + i * step;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + noteDur);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + noteDur + 0.02);
    });
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
    this.lastPlayed.clear();
  }
}
