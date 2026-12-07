// audio.js — a generated soundscape (Web Audio API, no audio files).
// Every sound reports something about the colony:
//   drone      : activity → loudness, convergence → dissonant cluster slides into a clean chord
//   noise hiss : random exploring (fades out as trails form)
//   chimes     : food delivered; their rhythm speeds up as the route gets better
//   thud       : a wall was placed
//   tension    : the best path was blocked; it resolves as the colony re-routes
// Classic script (no modules) so index.html also works when opened straight from disk.
(function () {
'use strict';
window.AntPath = window.AntPath || {};

const ROOT = 98; // G2
// voice ratios: a crunchy cluster while exploring → a major chord when converged
const CHAOS = [1, 1.059, 1.414, 1.888, 2.12];
const ORDER = [1, 1.5, 2, 2.52, 3];
// pentatonic chime notes (ratios over ROOT * 4)
const PENTA = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2];

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.muted = false;
    this._lastThud = 0;
    this._lastChime = 0;
    this._chimeStep = 0;
  }

  get ready() { return !!this.ctx; }

  // must be called from a user gesture (the Start button)
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // simple echo send, gives chimes some space
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.28;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const echoTone = ctx.createBiquadFilter(); echoTone.type = 'lowpass'; echoTone.frequency.value = 2200;
    this.echo.connect(echoTone).connect(fb).connect(this.echo);
    this.echoOut = ctx.createGain(); this.echoOut.gain.value = 0.35;
    echoTone.connect(this.echoOut).connect(this.master);

    // ---- drone ----
    this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0;
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass'; this.droneFilter.frequency.value = 600; this.droneFilter.Q.value = 0.7;
    this.droneFilter.connect(this.droneGain).connect(this.master);
    this.voices = CHAOS.map((r, k) => {
      const o = ctx.createOscillator();
      o.type = k === 0 ? 'sine' : 'triangle';
      o.frequency.value = ROOT * r;
      const g = ctx.createGain(); g.gain.value = k === 0 ? 0.5 : 0.22 / (1 + k * 0.3);
      o.connect(g).connect(this.droneFilter);
      o.start();
      return o;
    });

    // ---- exploration hiss ----
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
    this.noiseFilter = ctx.createBiquadFilter(); this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 1800; this.noiseFilter.Q.value = 3;
    this.noiseGain = ctx.createGain(); this.noiseGain.gain.value = 0;
    noise.connect(this.noiseFilter).connect(this.noiseGain).connect(this.master);
    noise.start();

    // ---- tension layer (path blocked) ----
    this.tensionGain = ctx.createGain(); this.tensionGain.gain.value = 0;
    const tf = ctx.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 900;
    this.tensionFilter = tf;
    tf.connect(this.tensionGain).connect(this.master);
    this.tensionOsc = [ROOT * 2, ROOT * 2 * 1.414, ROOT * 2 * 1.06].map((f) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = 0.18;
      o.connect(g).connect(tf); o.start(); return o;
    });
    // tremolo on tension
    const lfo = ctx.createOscillator(); lfo.frequency.value = 6.5;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0;
    this.tremAmt = lfoAmt;
    lfo.connect(lfoAmt).connect(this.tensionGain.gain); lfo.start();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  // called ~10x a second with the colony's state (all 0..1)
  update({ activity, order, tension, running }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const live = running ? 1 : 0;
    const o = Math.max(0, Math.min(1, order * (1 - tension * 0.85)));
    const chaos = 1 - o;

    // voices glide from the cluster to the chord; chaos adds random wobble
    this.voices.forEach((osc, k) => {
      const ratio = CHAOS[k] + (ORDER[k] - CHAOS[k]) * o;
      const wobble = 1 + (Math.random() - 0.5) * 0.05 * chaos * (k ? 1 : 0.2);
      const lift = 1 + activity * 0.06;
      osc.frequency.setTargetAtTime(ROOT * ratio * wobble * lift, t, chaos > 0.5 ? 0.04 : 0.35);
    });
    this.droneGain.gain.setTargetAtTime(live * (0.05 + activity * 0.16), t, 0.4);
    this.droneFilter.frequency.setTargetAtTime(380 + o * 900 + activity * 300, t, 0.3);

    // jittery hiss while ants are still exploring at random
    this.noiseGain.gain.setTargetAtTime(live * chaos * chaos * (0.02 + activity * 0.07), t, 0.2);
    this.noiseFilter.frequency.setTargetAtTime(900 + Math.random() * 2600 * chaos, t, 0.03);

    // tension layer
    this.tensionGain.gain.setTargetAtTime(live * tension * 0.11, t, 0.25);
    this.tremAmt.gain.setTargetAtTime(live * tension * 0.06, t, 0.25);
    this.tensionFilter.frequency.setTargetAtTime(500 + tension * 1400, t, 0.3);
    this.tensionOsc.forEach((osc, k) => {
      const base = [ROOT * 2, ROOT * 2 * 1.414, ROOT * 2 * 1.06][k];
      osc.frequency.setTargetAtTime(base * (1 + (1 - tension) * 0.03), t, 0.3);
    });
  }

  // food delivered (main.js decides how often to call this)
  chime(order = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - this._lastChime < 0.06) return;
    this._lastChime = t;
    // a more organised colony walks up the scale in steps; a chaotic one jumps around
    this._chimeStep = order > 0.6 ? (this._chimeStep + 1) % 5 : (Math.random() * PENTA.length) | 0;
    const idx = order > 0.6 ? [0, 2, 3, 5, 3][this._chimeStep] + 2 : this._chimeStep;
    const f = ROOT * 4 * PENTA[Math.min(PENTA.length - 1, idx)];
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    const o1 = this.ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = f;
    const o2 = this.ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.76;
    const g2 = this.ctx.createGain(); g2.gain.value = 0.18;
    o1.connect(g); o2.connect(g2).connect(g);
    g.connect(this.master); g.connect(this.echo);
    o1.start(t); o2.start(t); o1.stop(t + 1); o2.stop(t + 1);
  }

  thud() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - this._lastThud < 0.09) return;
    this._lastThud = t;
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.25);
  }

  // short rising stinger when the best path gets blocked
  blocked() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [ROOT * 4, ROOT * 4 * 1.414].forEach((f, k) => {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.94, t);
      o.frequency.linearRampToValueAtTime(f, t + 0.6);
      const flt = this.ctx.createBiquadFilter(); flt.type = 'lowpass';
      flt.frequency.setValueAtTime(400, t); flt.frequency.exponentialRampToValueAtTime(2600, t + 0.6);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.08 - k * 0.02, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(flt).connect(g).connect(this.master);
      o.start(t); o.stop(t + 1.5);
    });
  }
}

  Object.assign(window.AntPath, { SoundEngine });
})();
