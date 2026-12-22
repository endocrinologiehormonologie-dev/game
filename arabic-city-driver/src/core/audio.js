// Sahra City Driver — WebAudio synthesis engine (no audio files).
// Everything is synthesised: engine with gear shifts, tyre noise, impacts,
// horn, UI blips, ambient desert wind and checkpoint chimes.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.master = null;
    this.gainGroups = {};
    this.engine = null;
    this.settings = { masterVol: 0.8, engineVol: 0.8, sfxVol: 0.8, muted: false };
  }

  /** Must be called from a user gesture (click / keydown). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.settings.muted ? 0 : this.settings.masterVol;
      this.master.connect(this.ctx.destination);
      // buses
      for (const name of ['engine', 'sfx', 'ambient']) {
        const g = this.ctx.createGain();
        g.gain.value = name === 'engine' ? this.settings.engineVol : this.settings.sfxVol;
        g.connect(this.master);
        this.gainGroups[name] = g;
      }
      this._buildEngine();
      this._buildAmbient();
      this.ready = true;
    } catch (e) {
      this.ctx = null;
    }
  }

  applySettings(s) {
    this.settings = { masterVol: s.masterVol, engineVol: s.engineVol, sfxVol: s.sfxVol, muted: s.muted };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.masterVol, t, 0.05);
    this.gainGroups.engine.gain.setTargetAtTime(s.engineVol, t, 0.05);
    this.gainGroups.sfx.gain.setTargetAtTime(s.sfxVol, t, 0.05);
    this.gainGroups.ambient.gain.setTargetAtTime(s.sfxVol, t, 0.05);
  }

  _buildEngine() {
    const ctx = this.ctx;
    const osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 55;
    const osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 82;
    const sub = ctx.createOscillator(); sub.type = 'triangle'; sub.frequency.value = 27;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 380; filter.Q.value = 1.2;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const g1 = ctx.createGain(); g1.gain.value = 0.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.28;
    const g3 = ctx.createGain(); g3.gain.value = 0.55;
    osc1.connect(g1); osc2.connect(g2); sub.connect(g3);
    g1.connect(filter); g2.connect(filter); g3.connect(filter);
    filter.connect(gain); gain.connect(this.gainGroups.engine);
    osc1.start(); osc2.start(); sub.start();

    // tyre / road noise (band-passed noise)
    const noiseBuf = this._noiseBuffer(2);
    const noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.7;
    const ng = ctx.createGain(); ng.gain.value = 0;
    noise.connect(nf); nf.connect(ng); ng.connect(this.gainGroups.engine);
    noise.start();

    // skid screech (high bandpass noise)
    const skid = ctx.createBufferSource(); skid.buffer = noiseBuf; skid.loop = true;
    skid.playbackRate.value = 1.7;
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 2400; sf.Q.value = 5;
    const sg = ctx.createGain(); sg.gain.value = 0;
    skid.connect(sf); sf.connect(sg); sg.connect(this.gainGroups.sfx);
    skid.start();

    this.engine = { osc1, osc2, sub, filter, gain, noise, nf, ng, skid, sf, sg };
  }

  _buildAmbient() {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(4); noise.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0.12;
    // slow LFO to make the wind breathe
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.06;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    noise.connect(f); f.connect(g); g.connect(this.gainGroups.ambient);
    noise.start(); lfo.start();
    this.ambient = { noise, f, g, lfo };
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
    return buf;
  }

  /** Per-frame engine update. speed m/s, throttle 0..1, slip m/s, offroad, active. */
  updateEngine(speed, throttle, slip, offroad, active) {
    if (!this.ready) return;
    const e = this.engine, t = this.ctx.currentTime;
    // fake 5-speed gearbox: rpm rises and drops at shift points
    const ratios = [0.16, 0.30, 0.46, 0.66, 0.9];
    const v = Math.abs(speed);
    let gear = 0;
    for (let i = 0; i < ratios.length; i++) if (v >= ratios[i] * 44) gear = i;
    const lo = ratios[gear] * 44, hi = (gear < ratios.length - 1 ? ratios[gear + 1] * 44 : 46);
    const rev = Math.min(1, Math.max(0.08, (v - lo) / Math.max(1, hi - lo)));
    const rpm = 0.18 + rev * 0.82;
    const base = 38 + rpm * 92 + (active ? throttle * 18 : 0);
    e.osc1.frequency.setTargetAtTime(base, t, 0.04);
    e.osc2.frequency.setTargetAtTime(base * 1.503, t, 0.04);
    e.sub.frequency.setTargetAtTime(base * 0.5, t, 0.04);
    e.filter.frequency.setTargetAtTime(260 + rpm * 900 + throttle * 500, t, 0.06);
    const targetGain = active ? (0.09 + throttle * 0.17 + rpm * 0.10) : 0;
    e.gain.gain.setTargetAtTime(targetGain, t, 0.07);
    const roadTarget = active ? Math.min(0.11, v / 44 * 0.075 + (offroad ? 0.03 : 0)) + (offroad ? 0.03 : 0) : 0;
    e.ng.gain.setTargetAtTime(roadTarget, t, 0.08);
    e.nf.frequency.setTargetAtTime(offroad ? 520 : 900 + v * 12, t, 0.1);
    const skidTarget = active ? Math.min(0.16, Math.max(0, slip - 3) * 0.022) : 0;
    e.sg.gain.setTargetAtTime(skidTarget, t, 0.05);
  }

  // ------------------------------------------------------------ one-shots
  _blip(freq, dur, type = 'sine', gain = 0.2, slideTo = null, bus = 'sfx') {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.gainGroups[bus]);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _noiseBurst(dur, freq, q, gain) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(Math.max(0.06, dur));
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.gainGroups.sfx);
    src.start(t); src.stop(t + dur + 0.02);
  }

  uiClick() { this._blip(880, 0.05, 'triangle', 0.12, 660); }
  uiBack() { this._blip(520, 0.06, 'triangle', 0.1, 380); }
  checkpoint() { this._blip(880, 0.12, 'sine', 0.18); setTimeout(() => this._blip(1320, 0.22, 'sine', 0.16), 90); }
  lapComplete(isBest) {
    const notes = isBest ? [660, 880, 1100, 1320] : [660, 880];
    notes.forEach((f, i) => setTimeout(() => this._blip(f, 0.2, 'triangle', 0.17), i * 110));
  }
  lantern() { this._blip(990, 0.18, 'sine', 0.16, 1480); setTimeout(() => this._blip(1980, 0.25, 'sine', 0.1), 120); }
  wrongWay() { this._blip(220, 0.18, 'square', 0.08, 180); }
  impact(strength) {
    const s = Math.min(1, strength / 16);
    this._noiseBurst(0.18 + s * 0.15, 180 + s * 120, 0.8, 0.25 + s * 0.35);
    this._blip(90, 0.16, 'sine', 0.3 * s + 0.1, 40);
  }
  horn() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [392, 494]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
      g.gain.setValueAtTime(0.12, t + 0.28);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 1800;
      o.connect(flt); flt.connect(g); g.connect(this.gainGroups.sfx);
      o.start(t); o.stop(t + 0.45);
    }
  }
  trafficHorn(vol = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [330, 415]) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05 * vol, t + 0.02);
      g.gain.setValueAtTime(0.05 * vol, t + 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 1200;
      o.connect(flt); flt.connect(g); g.connect(this.gainGroups.sfx);
      o.start(t); o.stop(t + 0.36);
    }
  }
  /** Two-tone police siren wail; `vol` 0..1 scales with distance. */
  sirenPulse(vol = 0.5, high = false) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const f0 = high ? 990 : 760, f1 = high ? 760 : 990;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f1, t + 0.42);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.085 * Math.max(0.05, vol), t + 0.05);
    g.gain.setValueAtTime(0.085 * Math.max(0.05, vol), t + 0.30);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
    const flt = ctx.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = 1050; flt.Q.value = 2.2;
    o.connect(flt); flt.connect(g); g.connect(this.gainGroups.sfx);
    o.start(t); o.stop(t + 0.48);
  }
  /** Body impact: duller, heavier crunch (pedestrian / side swipe) than a wall hit. */
  thud(strength = 0.5) {
    const s = Math.min(1, Math.max(0.1, strength));
    this._noiseBurst(0.14, 95 + s * 60, 0.6, 0.18 + s * 0.30);
    this._blip(58, 0.20, 'sine', 0.26 * s + 0.08, 34);
  }
  /** Short glass-and-metal crunch for a car-to-car crash. */
  crunch(strength = 0.5) {
    const s = Math.min(1, Math.max(0.1, strength));
    this._noiseBurst(0.10, 2600, 1.4, 0.10 + s * 0.22);
    this._noiseBurst(0.22, 420 + s * 180, 0.7, 0.20 + s * 0.30);
    this._blip(70, 0.20, 'triangle', 0.24 * s + 0.06, 38);
  }
  /** Twin-blast electric horn for the police push bar ("pull over"). */
  policeHorn() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [618, 740]) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
      g.gain.setValueAtTime(0.07, t + 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 1500;
      o.connect(flt); flt.connect(g); g.connect(this.gainGroups.sfx);
      o.start(t); o.stop(t + 0.32);
    }
  }
  /** Indicator relay tick ("tic … toc") for turn-signal feedback. */
  blinkerTick(high = false) {
    this._blip(high ? 1250 : 900, 0.022, 'square', 0.035, high ? 880 : 640);
  }
  /** Wanted-level stinger (one low–high pair per star). */
  wanted(level = 1) {
    for (let i = 0; i < Math.min(3, level); i++) {
      setTimeout(() => this._blip(330 + i * 70, 0.16, 'square', 0.07, 250), i * 150);
    }
  }
  /** Positive chime when the police lose you / after being busted. */
  cleared() {
    this._blip(520, 0.14, 'sine', 0.12);
    setTimeout(() => this._blip(780, 0.24, 'sine', 0.1), 110);
  }
  /** Low-fuel-like warning beep: fault light (damage / wrong way / red light). */
  warnBeep() { this._blip(300, 0.09, 'square', 0.055, 270); }
  /** Engine knock / metal rattle at heavy damage (called on impact over a threshold). */
  metalRattle(strength = 0.4) {
    this._noiseBurst(0.10, 3800, 2.0, 0.05 + 0.12 * Math.min(1, strength));
  }
  setPaused(paused) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const v = paused ? 0 : this.settings.masterVol;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : v, t, 0.08);
    if (paused) this.updateEngine(0, 0, 0, false, false);
  }
}
