(function (root) {
  'use strict';
  const palettes = { prepare: '#ffda45', work: '#15f5cf', rest: '#ff427f', cool: '#4775ff', between: '#ff8a36', custom: '#b694ff' };
  const defaults = {
    hiit: { prepare: 10, work: 30, rest: 30, cycles: 4, sets: 1, between: 0, cool: 50, custom: [] },
    cycle: { prepare: 10, work: 30, rest: 30, cycles: 4, cool: 50, custom: [] },
    stopwatch: { prepare: 10, loop: 30 }
  };
  const number = (n, fallback, min, max) => Number.isFinite(Number(n)) ? Math.min(max, Math.max(min, Math.round(Number(n)))) : fallback;
  function sanitize(mode, data = {}) {
    const d = Object.hasOwn(defaults, mode) ? defaults[mode] : defaults.hiit, out = {};
    if (!data || typeof data !== 'object') data = {};
    for (const key of Object.keys(d)) {
      if (key === 'custom') continue;
      out[key] = number(data[key] ?? d[key], d[key], ['cycles', 'sets', 'loop'].includes(key) ? 1 : 0, ['cycles', 'sets'].includes(key) ? 99 : 5999);
    }
    if ('custom' in d) out.custom = (Array.isArray(data.custom) ? data.custom : []).slice(0, 30).map((s, i) => ({
      name: String(s?.name || `計時器 ${i + 1}`).slice(0, 40), duration: number(s?.duration, 30, 0, 5999),
      kind: Object.hasOwn(palettes, s?.kind) ? s.kind : 'custom'
    }));
    return out;
  }
  function build(mode, data) {
    const s = sanitize(mode, data), list = [];
    const add = (name, duration, kind, cycleIndex = -1, setIndex = -1, cycleStart = false) => {
      if (duration > 0) list.push({ name, duration, kind, cycleIndex, setIndex, cycleStart });
    };
    add('準備', s.prepare, 'prepare');
    if (mode === 'stopwatch') return list;
    for (let set = 0; set < (mode === 'hiit' ? s.sets : 1); set++) {
      for (let cycle = 0; cycle < s.cycles; cycle++) {
        const before = list.length;
        add('鍛鍊', s.work, 'work', cycle, set);
        if (mode === 'cycle' || cycle < s.cycles - 1) add('休息', s.rest, 'rest', cycle, set);
        if (mode === 'cycle') for (const segment of s.custom) add(segment.name, segment.duration, segment.kind, cycle, set);
        if (list.length > before) list[before].cycleStart = true;
      }
      if (mode === 'hiit' && set < s.sets - 1) add('循環之間的休息', s.between, 'between', -1, set);
    }
    add('冷卻', s.cool, 'cool');
    return list;
  }
  class Engine {
    constructor(mode, settings, emit = () => {}, now = () => performance.now()) {
      this.mode = mode; this.settings = sanitize(mode, settings); this.schedule = build(mode, settings);
      this.ends = []; this.total = 0; const cycleEnds = new Map();
      for (const p of this.schedule) {
        this.total += p.duration; this.ends.push(this.total);
        if (p.cycleIndex >= 0) cycleEnds.set(`${p.setIndex}:${p.cycleIndex}`, this.total);
      }
      this.cycleEnds = [...cycleEnds.values()].sort((a, b) => a - b);
      this.emit = emit; this.now = now; this.speed = 1; this.reset();
    }
    reset() { this.elapsed = 0; this.anchor = this.now(); this.running = false; this.started = false; this.previous = null; this.lastPulse = null; return this.snapshot(); }
    active(now = this.now()) { return this.elapsed + (this.running ? (now - this.anchor) / 1000 * this.speed : 0); }
    setSpeed(value) { this.elapsed = this.active(); this.anchor = this.now(); this.speed = Math.max(.1, Math.min(100, Number(value) || 1)); }
    start() {
      if (this.snapshot().finished) return;
      const first = !this.started; this.started = true; this.running = true; this.anchor = this.now();
      if (first) { this.emit({ type: 'start' }); const s = this.snapshot(); this.previous = s.phaseIndex; this.emit({ type: 'phase', state: s }); }
    }
    pause() { this.tick(); this.elapsed = this.active(); this.anchor = this.now(); this.running = false; }
    skip() {
      const s = this.snapshot(); if (s.finished) return;
      this.elapsed = this.active() + s.remaining; this.anchor = this.now(); this.tick();
    }
    snapshot() {
      const t = Math.max(0, this.active()), total = this.total;
      const upperBound = array => {
        let lo = 0, hi = array.length;
        while (lo < hi) { const mid = (lo + hi) >>> 1; if (array[mid] <= t + 1e-8) lo = mid + 1; else hi = mid; }
        return lo;
      };
      let index = upperBound(this.ends), start = index ? this.ends[index - 1] : 0;
      let phase = this.schedule[index], loops = 0;
      if (this.mode === 'stopwatch' && index >= this.schedule.length) {
        const after = Math.max(0, t - total); loops = Math.floor((after + 1e-8) / this.settings.loop);
        index = this.schedule.length + loops; start = total + loops * this.settings.loop;
        phase = { name: '時間回圈', duration: this.settings.loop, kind: 'work', cycleIndex: loops, setIndex: 0, cycleStart: true };
      }
      const finished = !phase;
      const totalCycles = this.mode === 'stopwatch' ? 0 : this.settings.cycles * (this.mode === 'hiit' ? this.settings.sets : 1);
      let cyclesDone = finished ? totalCycles : 0;
      if (!finished && this.mode !== 'stopwatch') {
        // A cycle is complete once its final scheduled segment ends, including its rest.
        cyclesDone = upperBound(this.cycleEnds);
        // Zero-length cycles are already complete.
        cyclesDone += totalCycles - this.cycleEnds.length;
      }
      const remaining = phase ? Math.max(0, phase.duration - (t - start)) : 0;
      let next = this.schedule[index + 1];
      if (this.mode === 'stopwatch') next = { name: '時間回圈', duration: this.settings.loop };
      return { phase: phase?.name || '完成', kind: phase?.kind || 'idle', phaseIndex: index, remaining, duration: phase?.duration || 0,
        totalRemaining: this.mode === 'stopwatch' ? null : Math.max(0, total - t), elapsed: this.mode === 'stopwatch' ? Math.max(0, t - total) : Math.min(t, total),
        running: this.running && !finished, paused: this.started && !this.running && !finished, started: this.started, finished,
        cyclesDone, totalCycles, loops, next: next || null, cycleIndex: phase?.cycleIndex ?? -1, setIndex: phase?.setIndex ?? -1, cycleStart: phase?.cycleStart || false };
    }
    tick(catchup = false) {
      let s = this.snapshot(); if (!this.running) return s;
      if (s.finished) {
        this.elapsed = this.active(); this.running = false; this.emit({ type: 'end', state: s }); this.previous = s.phaseIndex;
      } else if (s.phaseIndex !== this.previous) {
        const isLoop = this.mode === 'stopwatch' && s.phaseIndex > this.schedule.length;
        this.emit({ type: isLoop ? 'loop' : 'phase', state: s, catchup }); this.previous = s.phaseIndex; this.lastPulse = null;
      }
      const pulse = Math.ceil(s.remaining);
      if (catchup) this.lastPulse = `${s.phaseIndex}:${pulse}`;
      if (!catchup && !s.finished && pulse >= 1 && pulse <= 3 && this.lastPulse !== `${s.phaseIndex}:${pulse}`) {
        this.lastPulse = `${s.phaseIndex}:${pulse}`; this.emit({ type: 'pulse', state: s });
      }
      return this.snapshot();
    }
  }
  const api = { Engine, build, sanitize, defaults, palettes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GalaxyTimer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
