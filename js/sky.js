'use strict';
window.GalaxySky = (() => {
  const canvas = document.querySelector('#sky'), ctx = canvas.getContext('2d');
  const nebula = document.createElement('canvas'); nebula.width = 160; nebula.height = 240;
  const cloud = nebula.getContext('2d');
  let width, height, reduced = false, urgent = false, frame, last = 0, color = [182, 148, 255], target = [...color], cached = '', convergence = 0, shooting = null, nextShot = 0;
  const stars = Array.from({ length: 135 }, (_, i) => ({ x: Math.random(), y: Math.random(), z: i % 3 + 1, phase: Math.random() * 7 }));
  function resize() { width = innerWidth; height = innerHeight; const dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = width * dpr; canvas.height = height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function clouds() {
    const key = color.map(Math.round).join(','); if (cached === key) return; cached = key;
    cloud.clearRect(0, 0, 160, 240);
    [[35, 60, 95], [140, 125, 90], [60, 230, 80]].forEach(([x, y, r]) => {
      const g = cloud.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${key},.16)`); g.addColorStop(1, `rgba(${key},0)`); cloud.fillStyle = g; cloud.fillRect(0, 0, 160, 240);
    });
  }
  function draw(t) {
    if (document.hidden) { frame = null; return; }
    const dt = Math.min(.05, (t - (last || t)) / 1000); last = t;
    color = color.map((c, i) => c + (target[i] - c) * (1 - Math.exp(-dt * 4)));
    document.documentElement.style.setProperty('--accent', `rgb(${color.join(',')})`);
    document.documentElement.style.setProperty('--accent-rgb', color.join(','));
    ctx.clearRect(0, 0, width, height); clouds();
    const drift = reduced ? 0 : Math.sin(t / 22000) * 15;
    ctx.drawImage(nebula, -20 + drift, -20, width + 40, height + 40);
    convergence += ((urgent && !reduced ? .13 : 0) - convergence) * (1 - Math.exp(-dt * 4));
    for (const star of stars) {
      if (!reduced) { star.y = (star.y - dt * .0013 * star.z + 1) % 1; star.x = (star.x + dt * .0008 * star.z) % 1; }
      const x = star.x * width, y = star.y * height;
      ctx.globalAlpha = reduced ? .48 : .22 + (Math.sin(t / 1700 + star.phase) + 1) * .2;
      ctx.fillStyle = '#d7ddff'; ctx.beginPath(); ctx.arc(x + (width / 2 - x) * convergence, y + (height * .45 - y) * convergence, star.z * .42, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (!reduced) {
      if (t > nextShot) { shooting = { start: t, x: Math.random() * width, y: Math.random() * height * .35 }; nextShot = t + 6000 + Math.random() * 6000; }
      if (shooting) {
        const age = (t - shooting.start) / 900;
        if (age > 1) shooting = null;
        else { const x = shooting.x + age * 220, y = shooting.y + age * 130; const g = ctx.createLinearGradient(x - 65, y - 38, x, y); g.addColorStop(0, '#ffffff00'); g.addColorStop(1, `rgba(230,230,255,${1 - age})`); ctx.strokeStyle = g; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 65, y - 38); ctx.lineTo(x, y); ctx.stroke(); }
      }
    }
    frame = requestAnimationFrame(draw);
  }
  resize(); addEventListener('resize', resize); frame = requestAnimationFrame(draw);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(frame); frame = null; } else if (!frame) { last = 0; frame = requestAnimationFrame(draw); } });
  return { update(hex, pulse, reduce) { target = hex.match(/[a-f\d]{2}/gi).map(x => parseInt(x, 16)); urgent = pulse; reduced = reduce; } };
})();
