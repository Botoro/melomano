let ctx: AudioContext | null = null;

// Debe llamarse desde un toque del usuario: Safari/iOS bloquea el audio hasta que hay gesto.
export function unlockSound() {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

function tone(freq: number, start: number, duration: number, type: OscillatorType, volume: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration);
}

export function playTick() {
  if (!ctx) return;
  tone(880, ctx.currentTime, 0.05, "square", 0.08);
}

export function playStop() {
  if (!ctx) return;
  const t = ctx.currentTime;
  tone(660, t, 0.15, "triangle", 0.2);
  tone(990, t + 0.12, 0.35, "triangle", 0.2);
}
