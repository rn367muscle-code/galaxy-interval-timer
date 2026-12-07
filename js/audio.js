'use strict';
window.__timerTest = { audioEvents: [] };
window.GalaxyAudio = (() => {
  let ctx, gain, volume = .65, voice = false;
  async function unlock() {
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
      if (!ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext; if (!Audio) return;
        ctx = new Audio(); gain = ctx.createGain(); const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -14; limiter.ratio.value = 5; gain.gain.value = volume;
        gain.connect(limiter); limiter.connect(ctx.destination);
        ctx.onstatechange = () => { if (ctx.state === 'interrupted' && !document.hidden) ctx.resume().catch(() => {}); };
      }
      if (ctx.state !== 'running') await ctx.resume();
    } catch { /* Audio may be unavailable until another user gesture. */ }
  }
  function sound(type) {
    window.__timerTest.audioEvents.push({ type, t: performance.now() });
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime, length = { start: 1.3, sweepUp: .55, sweepDown: .65, pulse: .13, end: 2.2, loop: .26 }[type];
    const base = { start: 523.25, sweepUp: 330, sweepDown: 640, pulse: 720, end: 261.63, loop: 880 }[type];
    for (let i = 0; i < (type === 'start' ? 3 : 1); i++) {
      const oscillator = ctx.createOscillator(), envelope = ctx.createGain(), filter = ctx.createBiquadFilter();
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(base * (i ? 2 : 1), now); oscillator.detune.value = i * 5;
      if (type.startsWith('sweep')) oscillator.frequency.exponentialRampToValueAtTime(type === 'sweepUp' ? 720 : 220, now + length);
      filter.type = 'lowpass'; filter.frequency.value = 1800;
      envelope.gain.setValueAtTime(0, now); envelope.gain.linearRampToValueAtTime(.14 / (i + 1), now + .025);
      envelope.gain.exponentialRampToValueAtTime(.0001, now + length);
      oscillator.connect(filter); filter.connect(envelope); envelope.connect(gain); oscillator.start(now); oscillator.stop(now + length + .04);
    }
  }
  function speak(text) {
    if (!voice || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(text); utterance.lang = 'zh-TW'; utterance.volume = volume;
    utterance.voice = speechSynthesis.getVoices().find(v => v.lang.toLowerCase() === 'zh-tw') || null; speechSynthesis.speak(utterance);
  }
  return { unlock, sound, speak, configure(v, enabled) { volume = v; voice = enabled; if (gain) gain.gain.setTargetAtTime(v, ctx.currentTime, .05); } };
})();
