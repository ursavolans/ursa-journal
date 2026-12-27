// Procedural ambient soundscapes via Web Audio API: zero external files, 100% offline.
export type AmbientKind = "off" | "rain" | "wind" | "warmth";

class AmbientPlayer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private nodes: AudioNode[] = [];
  private kind: AmbientKind = "off";
  private level = 0.25;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  get current(): AmbientKind {
    return this.kind;
  }
  get volume(): number {
    return this.level;
  }

  setVolume(v: number) {
    this.level = Math.max(0.02, Math.min(1, v));
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(this.level * 0.28, this.ctx.currentTime, 0.15);
    }
  }

  play(next: AmbientKind) {
    if (next === this.kind) return;
    this.stopNodes();
    this.kind = next;
    this.listeners.forEach((fn) => fn());
    if (next === "off" || typeof window === "undefined") return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx ??= new AudioCtx();
    if (this.ctx.state === "suspended") void this.ctx.resume();

    const ctx = this.ctx;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(
      Math.max(0.001, this.level * 0.28),
      ctx.currentTime + 0.8,
    );
    master.connect(ctx.destination);
    this.gain = master;

    // 4-second seamless noise buffer
    const size = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < size; i++) {
      const white = Math.random() * 2 - 1;
      if (next === "warmth") {
        b0 = (b0 + 0.02 * white) / 1.02;
        data[i] = b0 * 3.2;
      } else {
        // Pink noise approximation
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
        b6 = white * 0.115926;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (next === "rain") {
      filter.type = "bandpass";
      filter.frequency.value = 1100;
      filter.Q.value = 0.45;
    } else if (next === "wind") {
      filter.type = "bandpass";
      filter.frequency.value = 420;
      filter.Q.value = 1.6;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 190;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.nodes.push(lfo, lfoGain);
    } else {
      filter.type = "lowpass";
      filter.frequency.value = 260;
      filter.Q.value = 0.7;
    }

    src.connect(filter);
    filter.connect(master);
    src.start();
    this.nodes.push(src, filter, master);
  }

  private stopNodes() {
    if (this.gain && this.ctx) {
      try {
        this.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      } catch {}
    }
    const old = this.nodes;
    this.nodes = [];
    this.gain = null;
    setTimeout(() => {
      for (const n of old) {
        try {
          if ("stop" in n && typeof (n as OscillatorNode).stop === "function")
            (n as OscillatorNode).stop();
          n.disconnect();
        } catch {}
      }
    }, 180);
  }
}

export const ambient = new AmbientPlayer();
