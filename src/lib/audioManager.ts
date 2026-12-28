export type SfxKey =
  | "DICE_ROLL"
  | "MOVE_TICK"
  | "CARD_POPUP"
  | "CHANCE_OPEN"
  | "CLEAR"
  | "FAIL"
  | "DEFENSE"
  | "TIMER_WARN";

const SFX_PATHS: Record<SfxKey, string> = {
  DICE_ROLL: "/sfx/dice-roll.wav?v=2",
  MOVE_TICK: "/sfx/move-tick.mp3",
  CARD_POPUP: "/sfx/card-popup.mp3",
  CHANCE_OPEN: "/sfx/chance-open.mp3",
  CLEAR: "/sfx/clear.mp3",
  FAIL: "/sfx/fail.mp3",
  DEFENSE: "/sfx/defense.mp3",
  TIMER_WARN: "/sfx/timer-warn.mp3",
};

class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<SfxKey, AudioBuffer>();
  private isMuted = false;
  private volume = 0.8;
  private isLoaded = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** 오버레이 마운트 시 1회 호출하여 /public/sfx/ 파일 프리로딩 */
  public async preloadAll(): Promise<void> {
    if (this.isLoaded) return;
    this.isLoaded = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const enableAllCustom = process.env.NEXT_PUBLIC_ENABLE_CUSTOM_SFX === "true";
    const entries = (Object.entries(SFX_PATHS) as [SfxKey, string][]).filter(
      ([key]) => enableAllCustom || key === "DICE_ROLL"
    );

    await Promise.allSettled(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arrayBuffer = await res.arrayBuffer();
          const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
          this.buffers.set(key, audioBuffer);
        } catch {
          // 파일이 없으면 내장 신스 폴백 사용
        }
      })
    );
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && !this.isMuted) {
      this.masterGain.gain.value = this.volume;
    }
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.masterGain) {
      this.masterGain.gain.value = muted ? 0 : this.volume;
    }
  }

  /**
   * 효과음 재생
   * @param key 효과음 키
   * @param options playbackRate: 피치 조절 (말 이동 시 1.0 + step * 0.05~0.06 추천)
   */
  public play(key: SfxKey, options?: { playbackRate?: number; gain?: number }) {
    if (this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const buffer = this.buffers.get(key);
    if (buffer) {
      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = options?.playbackRate ?? 1.0;
      gainNode.gain.value = options?.gain ?? 1.0;

      source.connect(gainNode);
      gainNode.connect(this.masterGain);
      source.start(0);
    } else {
      this.playSynthFallback(ctx, key, options?.playbackRate ?? 1.0);
    }
  }

  private playSynthFallback(ctx: AudioContext, key: SfxKey, rate: number) {
    if (!this.masterGain) return;
    const now = ctx.currentTime;

    const playTone = (
      freq: number,
      endFreq: number,
      duration: number,
      type: OscillatorType = "sine",
      delay = 0,
      vol = 0.25
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * rate, now + delay);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq * rate),
        now + delay + duration
      );

      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + duration);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + delay);
      osc.stop(now + delay + duration + 0.02);
    };

    switch (key) {
      case "MOVE_TICK":
        playTone(520, 780, 0.07, "triangle", 0, 0.22);
        break;
      case "DICE_ROLL": {
        const hits: [number, number, number][] = [
          [0.015, 0.35, 1.05],
          [0.055, 0.45, 0.96],
          [0.1, 0.65, 1.02],
          [0.145, 0.58, 0.92],
          [0.19, 0.5, 1.1],
          [0.245, 0.52, 0.98],
          [0.305, 0.42, 1.07],
          [0.37, 0.38, 0.95],
          [0.445, 0.3, 1.03],
          [0.54, 0.24, 0.98],
          [0.64, 0.16, 1.02],
        ];
        const noiseLen = Math.floor(ctx.sampleRate * 0.018);
        const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let j = 0; j < noiseLen; j++) {
          data[j] = (Math.random() * 2 - 1) * Math.exp(-j / (ctx.sampleRate * 0.004));
        }

        for (const [delay, amp, pitch] of hits) {
          const src = ctx.createBufferSource();
          src.buffer = noiseBuf;
          const filter = ctx.createBiquadFilter();
          filter.type = "bandpass";
          filter.frequency.value = 1650 * pitch * rate;
          filter.Q.value = 2.2;
          const g = ctx.createGain();
          g.gain.setValueAtTime(amp * 0.55, now + delay);
          g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.022);
          src.connect(filter);
          filter.connect(g);
          g.connect(this.masterGain!);
          src.start(now + delay);

          playTone(190 * pitch, 130 * pitch, 0.025, "triangle", delay, amp * 0.22);
          playTone(1240 * pitch, 980 * pitch, 0.018, "sine", delay, amp * 0.16);
        }
        break;
      }
      case "CARD_POPUP":
        playTone(320, 640, 0.16, "sine", 0, 0.2);
        break;
      case "CHANCE_OPEN":
        playTone(523, 523, 0.12, "triangle", 0, 0.2);
        playTone(659, 659, 0.12, "triangle", 0.09, 0.2);
        playTone(784, 1046, 0.28, "triangle", 0.18, 0.22);
        break;
      case "CLEAR":
        playTone(523.25, 523.25, 0.14, "sine", 0, 0.25);
        playTone(659.25, 659.25, 0.14, "sine", 0.1, 0.25);
        playTone(1046.5, 1046.5, 0.35, "sine", 0.2, 0.28);
        break;
      case "FAIL":
        playTone(240, 170, 0.2, "sawtooth", 0, 0.18);
        playTone(165, 95, 0.35, "sawtooth", 0.18, 0.2);
        break;
      case "DEFENSE":
        playTone(440, 880, 0.12, "triangle", 0, 0.22);
        playTone(880, 1320, 0.28, "sine", 0.1, 0.25);
        break;
      case "TIMER_WARN":
        playTone(880, 880, 0.06, "sine", 0, 0.15);
        break;
    }
  }
}

export const audioManager = new AudioManager();
