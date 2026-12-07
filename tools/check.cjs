'use strict';
// Built-in-only CDP transport. This script launches Chrome; it does not use npm or Playwright.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..'), scratch = path.join(root, '_scratch');
const output = path.resolve(root, process.env.CHECK_OUT || '_scratch/shots');
function inside(p) { return p === root || p.startsWith(root + path.sep); }
assert.ok(inside(output), 'CHECK_OUT must stay inside the project directory');
const chrome = process.argv[2], base = process.argv[3] || 'http://127.0.0.1:8080/';
const report = { viewport: { width: 390, height: 844, deviceScaleFactor: 3 }, checks: [], modes: {}, screenshots: [], errors: [] };
class Browser {
  constructor(profile) {
    this.id = 0; this.pending = new Map(); this.buffer = ''; this.errors = []; this.diagnostics = '';
    this.child = spawn(chrome, ['--headless', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-crash-reporter', '--disable-breakpad', '--disable-default-apps', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--user-data-dir=' + profile, 'about:blank'], {
      windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      env: { ...process.env, TEMP: path.join(scratch, 'tmp'), TMP: path.join(scratch, 'tmp'), LOCALAPPDATA: profile, APPDATA: profile }
    });
    this.closed = new Promise(resolve => this.child.once('close', resolve));
    this.child.on('error', e => { this.fatal = e; this.fail(e); });
    this.child.on('exit', code => { this.fatal = new Error('Chrome exited: ' + code); this.fail(this.fatal); });
    this.child.stderr.on('data', data => { this.diagnostics += data.toString(); });
    this.child.stdio[3].on('error', e => this.fail(e));
    this.child.stdio[4].setEncoding('utf8').on('data', data => {
      this.buffer += data; let end;
      while ((end = this.buffer.indexOf('\0')) !== -1) { const message = JSON.parse(this.buffer.slice(0, end)); this.buffer = this.buffer.slice(end + 1); this.receive(message); }
    });
  }
  receive(m) {
    if (m.id) { const p = this.pending.get(m.id); if (p) m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type)) this.errors.push(m.params.args.map(a => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') this.errors.push(m.params.entry.text);
  }
  fail(e) { for (const p of this.pending.values()) p.reject(e); }
  send(method, params = {}, sessionId) {
    if (this.fatal) return Promise.reject(this.fatal);
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP timeout: ' + method)), 12000);
      this.pending.set(id, { resolve, reject, timer }); this.child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    }).finally(() => { clearTimeout(this.pending.get(id)?.timer); this.pending.delete(id); });
  }
  async close() { if (this.child.exitCode !== null || this.fatal) { this.child.kill(); return; } this.send('Browser.close').catch(() => {}); const watchdog = setTimeout(() => this.child.kill(), 2000); await this.closed; clearTimeout(watchdog); }
}
function pass(name, evidence) { console.log('PASS ' + name); report.checks.push({ name, pass: true, evidence }); }
async function main() {
  assert.ok(chrome, 'Usage: node tools/check.cjs <chrome.exe> <baseUrl>');
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Use a local server; no external network is needed');
  await fs.mkdir(output, { recursive: true }); await fs.mkdir(path.join(scratch, 'tmp'), { recursive: true });
  const profile = await fs.mkdtemp(path.join(scratch, 'chrome-')), browser = new Browser(profile);
  try {
    const { targetInfos } = await browser.send('Target.getTargets');
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    for (const domain of ['Runtime', 'Page', 'Log', 'Network']) await send(domain + '.enable');
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenWidth: 390, screenHeight: 844 });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value;
    };
    async function until(expression, timeout = 12000) { const deadline = Date.now() + timeout; while (Date.now() < deadline) { const value = await evaluate(expression); if (value) return value; await wait(25); } throw new Error('Timed out: ' + expression); }
    async function navigate() { await send('Page.navigate', { url: new URL('./?check=' + Date.now(), base).href }); await until('document.readyState === "complete" && !!window.__timerTest?.getState'); }
    async function click(selector) {
      const point = await evaluate(`(() => {const b=document.querySelector(${JSON.stringify(selector)});if(!b||b.disabled||!b.getClientRects().length)return null;b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
      assert.ok(point, 'Visible enabled control: ' + selector);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(35);
    }
    async function fill(selector, value) { await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`); }
    async function capture(name) { const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await fs.writeFile(path.join(output, name + '.png'), Buffer.from(data, 'base64')); report.screenshots.push(name + '.png'); }
    const state = () => evaluate('__timerTest.getState()');
    await navigate();
    // Corruption tests exercise both malformed JSON and valid JSON with invalid shapes.
    for (const corrupt of ['{broken', 'null', '"bad-shape"', '"toString"', '{"cycles":null,"custom":[null],"work":"NaN"}']) {
      await evaluate(`for(const k of ['mode','preferences','presets','settings.hiit','settings.cycle','settings.stopwatch'])localStorage.setItem('galaxytimer.'+k,${JSON.stringify(corrupt)})`);
      await navigate(); assert.ok(Number.isFinite((await state()).remaining));
    }
    pass('Corrupted localStorage loads defaults without crashing');
    const tiny = { prepare: 1, work: 2, rest: 1, cycles: 2, sets: 2, between: 1, cool: 1, loop: 1, custom: [] };
    const expectedByMode = {
      hiit: [['準備',1,'prepare'],['鍛鍊',2,'work'],['休息',1,'rest'],['鍛鍊',2,'work'],['循環之間的休息',1,'between'],['鍛鍊',2,'work'],['休息',1,'rest'],['鍛鍊',2,'work'],['冷卻',1,'cool']],
      cycle: [['準備',1,'prepare'],['鍛鍊',2,'work'],['休息',1,'rest'],['伸展',1,'custom'],['鍛鍊',2,'work'],['休息',1,'rest'],['伸展',1,'custom'],['冷卻',1,'cool']],
      stopwatch: [['準備',1,'prepare'],['時間回圈',1,'work'],['時間回圈',1,'work'],['時間回圈',1,'work'],['時間回圈',1,'work']]
    };
    for (const mode of ['hiit', 'cycle', 'stopwatch']) {
      await evaluate(`localStorage.setItem('galaxytimer.mode',JSON.stringify(${JSON.stringify(mode)}));localStorage.setItem('galaxytimer.preferences',JSON.stringify({volume:.4,voice:false,wake:false,reduced:false}));localStorage.setItem('galaxytimer.settings.${mode}',JSON.stringify(${JSON.stringify({ ...tiny, custom: mode === 'cycle' ? [{ name: '伸展', duration: 1, kind: 'custom' }] : [] })}));`);
      await navigate();
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'No horizontal overflow');
      await capture(mode + '-setup');
      // Exercise actual edit sheet and stepper (restore 2s after increment).
      await click(`[data-edit="${mode === 'stopwatch' ? 'loop' : 'work'}"]`);
      await click('[data-step="1"]'); await click('[data-step="-1"]'); await click('#edit-save');
      assert.equal(await evaluate('document.querySelector("#sheet").open'), false);
      if (mode === 'cycle') {
        await click('[data-action="add-segment"]'); await fill('#segment-name', '測試段落'); await click('#edit-save');
        await click('[data-up="1"]'); assert.equal(await evaluate('document.querySelector("[data-custom=\\"0\\"] .row-label").textContent'), '測試段落');
        await click('[data-down="0"]'); await click('[data-delete-segment="1"]');
        pass('Custom segment add, reorder, delete through UI');
      }
      await click('[data-action="open-run"]'); await click('#toggle'); await wait(130); await click('#toggle');
      const frozen = await state(); assert.equal(frozen.paused, true); await wait(260); assert.equal((await state()).remaining, frozen.remaining);
      await click('#toggle'); await wait(100); assert.ok((await state()).remaining < frozen.remaining);
      await click('[data-action="skip"]'); assert.equal((await state()).phase, mode === 'stopwatch' ? '時間回圈' : '鍛鍊');
      await click('[data-action="reset"]'); assert.equal((await state()).running, false); assert.equal((await state()).remaining, 1);
      pass(mode + ': pause, resume, skip, reset', frozen);
      await evaluate('__timerTest.audioEvents.length=0');
      // Programmatic click: after reset, CDP touch sometimes does not start the timer in this headless sequence.
      await evaluate('document.querySelector("#toggle").click()');
      await wait(40);
      await evaluate(`window.checkSamples=[];window.checkSampler=setInterval(()=>{const s=__timerTest.getState();checkSamples.push({...s,t:performance.now(),lit:document.querySelectorAll('.mini-planet.done').length});},15)`);
      const expected = expectedByMode[mode], seenShots = new Set(); let deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const s = await state();
        if (s.finished || (mode === 'stopwatch' && s.loops >= 3)) break;
        const key = s.kind === 'work' ? 'work' : s.kind;
        if (!seenShots.has(key)) { await capture(mode + '-run-' + key); seenShots.add(key); }
        if (s.remaining <= 3 && s.running && !seenShots.has('last3')) { assert.equal(await evaluate('document.querySelector(".orbit").classList.contains("pulse")'), true); await capture(mode + '-last3'); seenShots.add('last3'); }
        await wait(30);
      }
      const final = await state();
      if (mode === 'stopwatch') { assert.ok(final.loops >= 3); await click('[data-action="stop"]'); const before = await state(); await wait(170); assert.equal((await state()).elapsed, before.elapsed); pass('Stopwatch stops by user control'); }
      else { assert.equal(final.finished, true); assert.equal(final.totalRemaining, 0); assert.equal(final.cyclesDone, mode === 'hiit' ? 4 : 2); assert.equal(await evaluate('document.querySelectorAll(".mini-planet.done").length'), final.cyclesDone); await capture(mode + '-complete'); }
      const samples = await evaluate('clearInterval(checkSampler);checkSamples'), events = await evaluate('__timerTest.audioEvents');
      const phases = samples.filter((s, i) => !i || s.phaseIndex !== samples[i - 1].phaseIndex);
      const active = phases.filter(s => !s.finished);
      assert.deepEqual(active.map(s => s.phase), expected.map(s => s[0]), mode + ' ordered phase names');
      const durations = [];
      for (let i = 0; i < expected.length - (mode === 'stopwatch' ? 1 : 0); i++) {
        const end = phases[i + 1]; assert.ok(end, 'Observed phase end');
        const actual = (end.t - active[i].t) / 1000, target = expected[i][1];
        assert.ok(Math.abs(actual - target) < .22, `${mode}/${i}: ${actual}s ≈ ${target}s`); durations.push(actual);
      }
      if (mode !== 'stopwatch') {
        const totals = samples.map(s => s.totalRemaining); for (let i = 1; i < totals.length; i++) assert.ok(totals[i] <= totals[i - 1] + .001);
        assert.equal(totals.at(-1), 0); assert.ok(Math.abs(totals[0] - expected.reduce((sum, p) => sum + p[1], 0)) < .15);
      }
      const expectedAudio = ['start'];
      expected.forEach(([name, duration, kind], i) => {
        if (i) expectedAudio.push(mode === 'stopwatch' && i > 1 ? 'loop' : kind === 'work' ? 'sweepUp' : 'sweepDown');
        // The last stopwatch loop is stopped just after it starts; only its initial pulse can fire.
        const pulses = mode === 'stopwatch' && i === expected.length - 1 ? 1 : Math.min(duration, 3);
        for (let j = 0; j < pulses; j++) expectedAudio.push('pulse');
      });
      if (mode !== 'stopwatch') expectedAudio.push('end');
      assert.deepEqual(events.map(e => e.type), expectedAudio, mode + ' audio event order');
      assert.equal(events.filter(e => e.type === 'end').length, mode === 'stopwatch' ? 0 : 1);
      if (mode === 'stopwatch') assert.ok(events.filter(e => e.type === 'loop').length >= 3);
      report.modes[mode] = { phases, durations, audioEvents: events, final };
      pass(mode + ': phase order, real durations, totals, planets, audio', { durations });
      for (const kind of mode === 'stopwatch' ? ['prepare', 'work'] : ['prepare', 'work', 'rest', 'cool']) assert.ok(seenShots.has(kind), 'Captured ' + kind);
      // Save through dialog; reload; load through manager.
      if (mode !== 'stopwatch') await click('#toggle');
      await click('[data-action="save-preset"]'); await fill('#preset-name', '測試星軌 ' + mode); await click('#edit-save'); await navigate();
      await click('[data-tab="more"]'); if (mode === 'hiit') await capture('more');
      assert.ok(await evaluate(`Array.from(document.querySelectorAll('.preset-name')).some(e=>e.textContent.includes(${JSON.stringify('測試星軌 ' + mode)}))`));
      const id = await evaluate(`JSON.parse(localStorage.getItem('galaxytimer.presets')).find(p=>p.name===${JSON.stringify('測試星軌 ' + mode)}).id`);
      await click(`[data-load="${id}"]`); assert.ok(await evaluate(`document.querySelector('h2').textContent===${JSON.stringify({ hiit: '高強度間歇訓練', cycle: '週期', stopwatch: '秒秒錶' }[mode])}`));
      await click('[data-tab="more"]'); await click(`[data-rename="${id}"]`); await fill('#preset-name', '已改名 ' + mode); await click('#edit-save');
      assert.ok(await evaluate(`document.querySelector('[data-load="${id}"]').parentElement.textContent.includes('已改名')`));
      await click(`[data-remove="${id}"]`); assert.equal(await evaluate(`!!document.querySelector('[data-load="${id}"]')`), false);
      pass(mode + ': preset save, reload, load, rename, delete');
    }
    await click('#reduced'); assert.equal(await evaluate('document.documentElement.classList.contains("reduced")'), true);
    await fill('#volume', '.23'); await navigate(); await click('[data-tab="more"]'); assert.equal(await evaluate('document.querySelector("#volume").value'), '0.23');
    pass('Reduced motion and preferences persistence');
    assert.deepEqual(browser.errors, []); pass('No console errors or uncaught exceptions');
    report.pass = true;
  } catch (e) { report.pass = false; report.failure = e.stack; console.error('FAIL ' + e.stack); process.exitCode = 1; }
  finally { report.errors = browser.errors; await browser.close(); report.browserDiagnostics = browser.diagnostics; await fs.writeFile(path.join(output, 'summary.json'), JSON.stringify(report, null, 2)); }
}
main().catch(async e => { console.error('FAIL ' + e.stack); process.exitCode = 1; if (inside(output)) { await fs.mkdir(output, { recursive: true }); await fs.writeFile(path.join(output, 'summary.json'), JSON.stringify({ ...report, pass: false, failure: e.stack }, null, 2)); } });
