'use strict';
// Synthesised sound (no audio files): engine with gear changes, tyre screech,
// crashes, checkpoint chimes and a horn.

const Sound = (() => {
  let ctx = null, engine = null, skid = null, horn = null, master = null, noise = null;
  let muted = false;

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);

    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const osc = (type, gain) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      g.gain.value = gain;
      o.connect(g);
      o.start();
      return { o, g };
    };
    const filter = (type, freq, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      if (q) f.Q.value = q;
      return f;
    };
    const output = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(master);
      return g;
    };

    const a = osc('sawtooth', 0.6), b = osc('square', 0.35), c = osc('triangle', 0.8);
    const lp = filter('lowpass', 420, 1.5), out = output();
    for (const x of [a, b, c]) x.g.connect(lp);
    lp.connect(out);
    engine = { a: a.o, b: b.o, c: c.o, lp, out };

    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const bp = filter('bandpass', 1350, 6), sg = output();
    src.connect(bp);
    bp.connect(sg);
    src.start();
    skid = sg;

    const h1 = osc('square', 0.5), h2 = osc('square', 0.5);
    h1.o.frequency.value = 392;
    h2.o.frequency.value = 494;
    const hl = filter('lowpass', 1800), hg = output();
    h1.g.connect(hl);
    h2.g.connect(hl);
    hl.connect(hg);
    horn = hg;
  }

  const ramp = (param, value, rate) => param.setTargetAtTime(value, ctx.currentTime, rate || 0.05);

  // speed in m/s, throttle -1..1, slip in m/s of sideways motion.
  function update(speed, throttle, slip, boosting, paused, honking) {
    if (!ctx) return;
    const v = Math.abs(speed);
    const gear = Math.min(5, Math.floor(v / 9));
    const rev = v / 9 - gear;
    const f = 42 + gear * 7 + Math.min(rev, 1.6) * 48 + (boosting ? 14 : 0);
    ramp(engine.a.frequency, f, 0.04);
    ramp(engine.b.frequency, f * 1.5, 0.04);
    ramp(engine.c.frequency, f * 0.5, 0.04);
    ramp(engine.lp.frequency, 300 + Math.max(0, throttle) * 500 + v * 12);
    ramp(engine.out.gain, paused ? 0 : 0.035 + Math.max(0, throttle) * 0.03 + Math.min(v / 40, 1) * 0.02);
    ramp(skid.gain, paused ? 0 : clamp((Math.abs(slip) - 3) / 14, 0, 1) * 0.09);
    ramp(horn.gain, !paused && honking ? 0.08 : 0, 0.01);
  }

  function burst(freq, dur, level, type) {
    if (!ctx || muted) return;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise;
    f.type = type || 'lowpass';
    f.frequency.value = freq;
    g.gain.setValueAtTime(level, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(ctx.currentTime, Math.random() * 0.5, dur);
  }

  function crash(strength) {
    const s = clamp(strength / 20, 0.15, 1);
    burst(500 + s * 900, 0.25 + s * 0.3, s * 0.6);
  }

  function chime(notes) {
    if (!ctx || muted) return;
    notes.forEach((n, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.1;
      o.type = 'triangle';
      o.frequency.value = n;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 0.5);
    });
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.value = m ? 0 : 1;
  }

  return { init, update, crash, chime, setMuted };
})();
