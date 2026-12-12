(function (global) {
  'use strict';

  function createAudio() {
    let ctx = null;
    let muted = false;
    let windGain = null;
    let windFilter = null;

    function ensureCtx() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return ctx;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();

      // Continuous subtle wind whoosh for high-speed swinging/diving
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 320;
      windFilter.Q.value = 0.8;

      windGain = ctx.createGain();
      windGain.gain.value = 0;

      noiseSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ctx.destination);
      noiseSrc.start();

      return ctx;
    }

    function unlock() {
      ensureCtx();
    }

    function setMuted(val) {
      muted = !!val;
      if (windGain && ctx) {
        windGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      }
      return muted;
    }

    function toggleMute() {
      return setMuted(!muted);
    }

    function updateWind(speedKmh, airborne) {
      if (!ctx || !windGain || muted) return;
      const t = ctx.currentTime;
      const target = airborne && speedKmh > 35 ? Math.min(0.14, (speedKmh - 35) / 450) : 0;
      windGain.gain.setTargetAtTime(target, t, 0.08);
      windFilter.frequency.setTargetAtTime(260 + Math.min(1200, speedKmh * 7), t, 0.08);
    }

    function playThwip(kind = 'swing') {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;

      // Crisp filtered noise burst + frequency sweep ("thwip!")
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = kind === 'zip' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(kind === 'zip' ? 920 : 780, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.11);

      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    }

    function playJump(wallJump = false) {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(wallJump ? 210 : 155, now);
      osc.frequency.exponentialRampToValueAtTime(wallJump ? 420 : 310, now + 0.14);
      g.gain.setValueAtTime(0.10, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    function playLand(intensity = 0.5) {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
      g.gain.setValueAtTime(Math.min(0.24, 0.08 + intensity * 0.16), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    function playWallAttach() {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.07);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    }

    function playToken() {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      const notes = [587.33, 880.0, 1174.66];
      notes.forEach((freq, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = 'sine';
        const st = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, st);
        g.gain.setValueAtTime(0.11, st);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.20);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(st);
        osc.stop(st + 0.21);
      });
    }

    function playHorn() {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, now);
      g.gain.setValueAtTime(0.035, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    function playMissionSuccess() {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = 'triangle';
        const st = now + i * 0.075;
        osc.frequency.setValueAtTime(f, st);
        g.gain.setValueAtTime(0.12, st);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.28);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(st);
        osc.stop(st + 0.29);
      });
    }

    return {
      unlock,
      toggleMute,
      isMuted: () => muted,
      updateWind,
      playThwip,
      playJump,
      playLand,
      playWallAttach,
      playToken,
      playHorn,
      playMissionSuccess,
    };
  }

  global.SpiderAudio = {
    createAudio,
  };
})(typeof window !== 'undefined' ? window : globalThis);
