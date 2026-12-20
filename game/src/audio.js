// Cinderline Skimmer — every sound synthesised with WebAudio: twin radial
// engines, canyon wind, scoop spray hiss, the drop whoosh, fire crackle
// near a hotspot, warning buzz and a short brass-ish fanfare. No files.
let ctx = null, master = null, engine = null, wind = null, spray = null;
let muted = false;

function noiseBuffer() {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
  catch { return; }
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);

  // Engines: two detuned saws through a lowpass, pitch follows throttle.
  const engGain = ctx.createGain(); engGain.gain.value = 0;
  const engFilter = ctx.createBiquadFilter();
  engFilter.type = 'lowpass'; engFilter.frequency.value = 420;
  const oscA = ctx.createOscillator(); oscA.type = 'sawtooth'; oscA.frequency.value = 55;
  const oscB = ctx.createOscillator(); oscB.type = 'square'; oscB.frequency.value = 82.5;
  oscA.connect(engFilter); oscB.connect(engFilter);
  engFilter.connect(engGain); engGain.connect(master);
  oscA.start(); oscB.start();
  engine = { oscA, oscB, gain: engGain, filter: engFilter };

  // Wind: filtered noise, gain follows airspeed.
  const windSrc = ctx.createBufferSource(); windSrc.buffer = noiseBuffer(); windSrc.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass'; windFilter.frequency.value = 700; windFilter.Q.value = 0.6;
  const windGain = ctx.createGain(); windGain.gain.value = 0;
  windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
  windSrc.start();
  wind = { gain: windGain, filter: windFilter };

  // Spray: bright hiss while the scoop probes are down in the river.
  const spraySrc = ctx.createBufferSource(); spraySrc.buffer = noiseBuffer(); spraySrc.loop = true;
  const sprayFilter = ctx.createBiquadFilter();
  sprayFilter.type = 'highpass'; sprayFilter.frequency.value = 2600;
  const sprayGain = ctx.createGain(); sprayGain.gain.value = 0;
  spraySrc.connect(sprayFilter); sprayFilter.connect(sprayGain); sprayGain.connect(master);
  spraySrc.start();
  spray = { gain: sprayGain };
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.9;
}

// Called every frame with the flight state; smooths all gains.
export function updateAudio({ throttle, speed, scooping, flying }) {
  if (!ctx || !engine) return;
  const t = ctx.currentTime;
  const rpm = flying ? 0.25 + throttle * 0.75 : 0;
  engine.oscA.frequency.setTargetAtTime(48 + rpm * 74, t, 0.08);
  engine.oscB.frequency.setTargetAtTime(72 + rpm * 111, t, 0.08);
  engine.filter.frequency.setTargetAtTime(320 + rpm * 900, t, 0.1);
  engine.gain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, t, 0.12);
  wind.gain.gain.setTargetAtTime(flying ? Math.min(0.16, speed / 900) : 0, t, 0.15);
  wind.filter.frequency.setTargetAtTime(500 + speed * 7, t, 0.15);
  spray.gain.gain.setTargetAtTime(scooping ? 0.14 : 0, t, 0.06);
}

function tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

export const sfx = {
  // Tank full: a bright two-note chime over the spray.
  tankFull() { tone(880, 0.22, 'sine', 0.14); tone(1318, 0.34, 'sine', 0.14, 0.11); },
  // Drop: falling whoosh-whistle as the water leaves the belly.
  drop() { tone(1400, 0.7, 'sine', 0.07, 0, 420); },
  // Fire out: steam hiss chord — three soft descending notes.
  extinguished() { tone(659, 0.3, 'triangle', 0.15); tone(880, 0.3, 'triangle', 0.15, 0.12);
    tone(1174, 0.5, 'triangle', 0.16, 0.24); },
  splashMiss() { tone(392, 0.3, 'triangle', 0.1, 0, 262); },
  warning() { tone(196, 0.16, 'square', 0.055); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.55, 'triangle', 0.16, i * 0.16)); },
  thud() { tone(72, 0.5, 'sine', 0.3, 0, 38); },
};
