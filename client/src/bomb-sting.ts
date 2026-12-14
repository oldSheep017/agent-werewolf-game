let audio: AudioContext | null = null;

// 一声短促的低响：正弦下落加一小段噪声，不依赖音频文件。
export function playBombSting(level = 1, muteAway = true) {
  if (typeof window === "undefined" || !level || (muteAway && (document.hidden || !document.hasFocus()))) return;
  if (!window.AudioContext) return;
  if (!audio) audio = new AudioContext();
  const ctx = audio;
  void ctx.resume().then(() => {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.28 * level, now + 0.02);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    master.connect(ctx.destination);

    const tone = ctx.createOscillator();
    tone.type = "sine";
    tone.frequency.setValueAtTime(150, now);
    tone.frequency.exponentialRampToValueAtTime(40, now + 0.42);
    tone.connect(master);
    tone.start(now);
    tone.stop(now + 0.46);

    const length = Math.floor(ctx.sampleRate * 0.22);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(720, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.2);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.22 * level, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.22);
  }).catch(() => {});
}
