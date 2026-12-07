'use strict';
(() => {
  const { Engine, sanitize, defaults, palettes } = GalaxyTimer, store = GalaxyStorage, audio = GalaxyAudio;
  const main = document.querySelector('#main'), sheet = document.querySelector('#sheet'), form = document.querySelector('#edit-form');
  const names = { hiit: '高強度間歇訓練', cycle: '週期', stopwatch: '秒秒錶' };
  const labels = { prepare: '準備', work: '鍛鍊', rest: '休息', cycles: '週期', sets: '循環', between: '循環之間的休息', cool: '冷卻時間', loop: '時間回圈' };
  const kinds = { prepare: 'prepare', work: 'work', rest: 'rest', cool: 'cool', between: 'between' };
  let mode = store.read('mode', 'hiit'); if (typeof mode !== 'string' || !Object.hasOwn(names, mode)) mode = 'hiit';
  const settings = Object.fromEntries(Object.keys(names).map(m => [m, sanitize(m, store.read('settings.' + m, defaults[m]))]));
  const savedPrefs = store.read('preferences', {});
  const preferences = { volume: .65, voice: false, wake: true, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches };
  if (savedPrefs && typeof savedPrefs === 'object') {
    if (Number.isFinite(savedPrefs.volume)) preferences.volume = Math.max(0, Math.min(1, savedPrefs.volume));
    for (const key of ['voice', 'wake', 'reduced']) if (typeof savedPrefs[key] === 'boolean') preferences[key] = savedPrefs[key];
  }
  let presets = store.read('presets', []);
  presets = Array.isArray(presets) ? presets.filter(p => p && typeof p.mode === 'string' && Object.hasOwn(names, p.mode) && typeof p.id === 'string' && typeof p.name === 'string').map(p => ({ ...p, name: p.name.slice(0, 60), settings: sanitize(p.mode, p.settings) })).slice(0, 100) : [];
  let tab = mode, screen = 'setup', engine, wakeLock, wakePending = false, edit, toastTimer;
  const speed = Math.max(.1, Math.min(100, Number(new URLSearchParams(location.search).get('fast')) || 1));
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const time = value => { const n = Math.max(0, Math.ceil(value || 0)); return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };
  function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400); }
  function saveSettings() { if (!store.write('settings.' + mode, settings[mode])) toast('儲存空間無法使用，本次設定仍可使用'); }
  function savePreferences() { store.write('preferences', preferences); configure(); updateWake(); }
  function configure() { audio.configure(preferences.volume, preferences.voice); document.documentElement.classList.toggle('reduced', preferences.reduced); }
  function makeEngine() { engine = new Engine(mode, settings[mode], onEvent); engine.setSpeed(speed); }
  function onEvent(event) {
    if (event.type === 'phase') {
      if (event.state.started && event.state.phaseIndex !== 0) audio.sound(event.state.kind === 'work' ? 'sweepUp' : 'sweepDown');
      const s = event.state;
      const final = s.cycleStart && s.cycleIndex === settings[mode].cycles - 1 && s.setIndex === (mode === 'hiit' ? settings[mode].sets - 1 : 0);
      audio.speak(s.phase + (final ? '，最後一組' : ''));
    } else audio.sound(event.type);
    if (event.type === 'end') { audio.speak('完成'); updateWake(); }
  }
  async function updateWake() {
    const wanted = engine?.running && preferences.wake && !document.hidden;
    if (!wanted) { if (wakeLock) { const old = wakeLock; wakeLock = null; await old.release().catch(() => {}); } return; }
    if (wakeLock || wakePending || !navigator.wakeLock) return;
    wakePending = true;
    try { const lock = await navigator.wakeLock.request('screen'); wakeLock = lock; lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; }); if (!engine?.running || !preferences.wake || document.hidden) { wakeLock = null; await lock.release(); } }
    catch { /* More tab explains browser limits. */ } finally { wakePending = false; }
  }
  function row(key, value) {
    return `<button class="setting-row" data-edit="${key}" aria-label="編輯${labels[key]}"><i class="phase-dot" style="--dot:${palettes[kinds[key]] || '#b694ff'}"></i><span class="row-label">${labels[key]}</span><strong class="row-value">${['cycles', 'sets'].includes(key) ? value : time(value)}</strong><span class="chevron" aria-hidden="true">›</span></button>`;
  }
  function setup() {
    const s = settings[mode];
    main.innerHTML = `<div class="setup-head"><h2>${names[mode]}</h2><button class="text-button" data-action="save-preset">儲存</button></div><p class="subtitle">${mode === 'stopwatch' ? '讓時間繞行，專注此刻的節奏。' : '為下一次出發，設定你的專屬節奏。'}</p><div class="setup-settings"><div class="card">${Object.keys(defaults[mode]).filter(k => k !== 'custom').map(k => row(k, s[k])).join('')}${mode === 'cycle' ? s.custom.map((p, i) => `<div class="custom-row"><button class="setting-row" data-custom="${i}"><i class="phase-dot" style="--dot:${palettes[p.kind]}"></i><span class="row-label">${esc(p.name)}</span><strong class="row-value">${time(p.duration)}</strong></button><div class="reorder"><button data-up="${i}" aria-label="上移${esc(p.name)}" ${i === 0 ? 'disabled' : ''}>↑</button><button data-down="${i}" aria-label="下移${esc(p.name)}" ${i === s.custom.length - 1 ? 'disabled' : ''}>↓</button><button data-delete-segment="${i}" aria-label="刪除${esc(p.name)}">×</button></div></div>`).join('') : ''}</div>${mode === 'cycle' ? '<button class="add-segment" data-action="add-segment">＋ 增加新的計時器</button>' : ''}</div><div class="setup-actions"><div class="total-card"><span>${mode === 'stopwatch' ? '自由回圈' : '總訓練時間'}</span><strong>${mode === 'stopwatch' ? '∞' : time(GalaxyTimer.build(mode, s).reduce((a, p) => a + p.duration, 0))}</strong></div><button class="primary" data-action="open-run">進入星軌 <span class="arrow" aria-hidden="true">→</span></button><p class="footnote">${mode === 'hiit' ? '每個循環的最後一組鍛鍊，直接接續循環休息或冷卻。' : mode === 'cycle' ? '每個週期依序完成鍛鍊、休息與自訂計時器。' : '完成準備後持續計時，直到你按下停止。'}</p></div><button class="setup-cancel" data-action="cancel-settings">取消變更・還原上次進入的設定</button>`;
  }
  function runScreen() {
    main.innerHTML = `<div class="run-top"><button class="back" data-action="back">‹ 返回設定</button><span>${mode === 'stopwatch' ? '已用時間' : '週期'} <strong id="total">00:00</strong></span></div><div class="orbit"><svg viewBox="0 0 320 320" aria-hidden="true"><circle class="orbit-track" cx="160" cy="160" r="146"/><circle class="orbit-track" cx="160" cy="160" r="135"/><circle id="ring" class="orbit-progress" cx="160" cy="160" r="146" stroke-dasharray="917.346"/><circle id="orbit-dot" class="planet-orbit" cx="306" cy="160" r="4"/></svg><div class="count-wrap"><div class="phase-name" id="phase-name"></div><div class="countdown" id="countdown" aria-live="off"></div><div class="phase-caption" id="phase-caption"></div></div></div><div class="next-phase">接下來<strong id="next"></strong></div><div class="cycles"><span id="cycles-label"></span><div class="planets" id="planets" aria-label="已完成週期"></div></div><button class="primary" data-action="toggle" id="toggle">開始</button><div class="secondary-controls"><button data-action="skip">略過</button><button data-action="reset">重設</button>${mode === 'stopwatch' ? '<button data-action="stop">停止</button>' : ''}</div>`;
    updateRun();
  }
  function more() {
    main.innerHTML = `<h2>更多</h2><p class="subtitle">讓星軌更貼近你的習慣。</p><div class="section-label">聲音與顯示</div><div class="card"><label class="preference">音量<input id="volume" aria-label="音量" type="range" min="0" max="1" step="0.01" value="${preferences.volume}"></label><label class="preference">語音提示<input type="checkbox" id="voice" ${preferences.voice ? 'checked' : ''}></label><label class="preference">保持螢幕亮著<input type="checkbox" id="wake" ${preferences.wake ? 'checked' : ''}></label><label class="preference">減少動態<input type="checkbox" id="reduced" ${preferences.reduced ? 'checked' : ''}></label></div><div class="section-label">我的預設</div><div class="card">${presets.length ? presets.map(p => `<div class="preset"><div class="preset-name">${esc(p.name)}<small>${names[p.mode]}</small></div><button data-load="${esc(p.id)}">載入</button><button data-rename="${esc(p.id)}">改名</button><button data-remove="${esc(p.id)}">刪除</button></div>`).join('') : '<div class="empty">還沒有預設。設定好節奏後，按下「儲存」。</div>'}</div><div class="section-label">關於星軌</div><div class="card about">星軌計時器 v1<br>跟著自己的星軌，專注每一次呼吸。<br><br>聲音需要先點一下「開始」。若裝置靜音或系統限制音訊，可能無聲。<br>iOS 鎖定螢幕會暫停網頁執行；返回時會依時間校正，無法保證鎖屏提示音。本程式不提供震動。<br>${navigator.wakeLock ? '螢幕常亮由瀏覽器控制，低耗電模式或系統設定可能拒絕。' : '此瀏覽器不支援螢幕常亮，請自行調整裝置自動鎖定。'}<br>資料保存在此裝置的瀏覽器，清除網站資料也會清除預設。</div>`;
  }
  let entrySettings = JSON.stringify(settings[mode]);
  function render() {
    const isSetup = tab !== 'more' && screen === 'setup';
    main.classList.toggle('setup-screen', isSetup);
    document.querySelector('.app').classList.toggle('is-setup', isSetup);
    updateVisuals();
    document.querySelectorAll('[data-tab]').forEach(b => { b.setAttribute('aria-selected', b.dataset.tab === tab); b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'); });
    if (tab === 'more') more(); else if (screen === 'run') runScreen(); else {
      setup(); const cancel = main.querySelector('.setup-cancel'); cancel.textContent = '取消';
      cancel.setAttribute('aria-label', '取消變更，還原上次進入的設定'); main.querySelector('.setup-head').prepend(cancel);
    }
  }
  let visualColor;
  function updateVisuals() {
    const s = engine.snapshot(), inRun = screen === 'run' && tab !== 'more';
    document.querySelector('.app').classList.toggle('is-running', inRun && s.running);
    const color = inRun && !s.finished ? palettes[s.kind] || palettes.custom : palettes.custom;
    if (color !== visualColor) {
      // UI colors snap to the phase even when the sky canvas is not drawing.
      document.documentElement.style.setProperty('--accent', color);
      document.documentElement.style.setProperty('--accent-rgb', color.match(/[a-f\d]{2}/gi).map(x => parseInt(x, 16)).join(','));
      visualColor = color;
    }
    GalaxySky.update(color, inRun && s.running && s.remaining <= 3, preferences.reduced);
  }
  function updateRun() {
    updateVisuals();
    if (tab === 'more' || screen !== 'run') return;
    const s = engine.snapshot();
    document.querySelector('#total').textContent = time(mode === 'stopwatch' ? s.elapsed : s.totalRemaining);
    document.querySelector('#phase-name').textContent = s.phase;
    document.querySelector('#countdown').textContent = s.finished ? '完成' : time(s.remaining);
    document.querySelector('#phase-caption').textContent = s.finished ? '好好休息' : s.paused ? '已暫停' : '';
    document.querySelector('#next').textContent = s.finished ? '好好休息，準備下一次出發' : s.next ? `${s.next.name} ${time(s.next.duration)}` : '完成';
    document.querySelector('#cycles-label').textContent = mode === 'stopwatch' ? `已完成 ${s.loops} 次回圈` : `剩餘週期 ${Math.max(0, s.totalCycles - s.cyclesDone)} / ${s.totalCycles}`;
    const planets = document.querySelector('#planets'), count = mode === 'stopwatch' ? Math.min(s.loops + 1, 60) : s.totalCycles;
    const planetKey = `${count}:${s.cyclesDone}:${s.loops}`;
    if (planets.dataset.state !== planetKey) {
      // Keep the DOM bounded for the maximum 9,801 cycles; the label retains the exact count.
      planets.innerHTML = Array.from({ length: Math.min(count, 99) }, (_, i) => `<i class="mini-planet ${i < (mode === 'stopwatch' ? s.loops : s.cyclesDone) ? 'done' : ''}"></i>`).join(''); planets.dataset.state = planetKey;
      planets.setAttribute('aria-label', `已完成 ${mode === 'stopwatch' ? s.loops : s.cyclesDone} 個週期`);
    }
    const ratio = s.duration ? s.remaining / s.duration : 0, angle = ratio * Math.PI * 2;
    document.querySelector('#ring').style.strokeDashoffset = 917.346 * (1 - ratio);
    document.querySelector('#orbit-dot').setAttribute('cx', 160 + 146 * Math.cos(angle));
    document.querySelector('#orbit-dot').setAttribute('cy', 160 + 146 * Math.sin(angle));
    document.querySelector('.orbit').classList.toggle('pulse', !preferences.reduced && s.running && s.remaining <= 3 && !s.finished);
    document.querySelector('.orbit').classList.toggle('finished', s.finished);
    document.querySelector('#toggle').textContent = s.finished ? '返回' : s.running ? '暫停' : s.started ? '繼續' : '開始';
    document.querySelector('[data-action=skip]').disabled = s.finished;
  }
  function openEdit(title, body, callback) {
    document.querySelector('#edit-title').textContent = title; document.querySelector('#edit-body').innerHTML = body; edit = callback; sheet.showModal();
  }
  function timeFields(value, count = false) {
    return `<div class="stepper"><button type="button" data-step="-1" aria-label="減少">−</button>${count ? `<input id="edit-count" aria-label="次數" type="number" inputmode="numeric" min="1" max="99" value="${value}" required>` : `<input id="edit-min" aria-label="分鐘" type="number" inputmode="numeric" min="0" max="99" value="${Math.floor(value / 60)}" required><span>:</span><input id="edit-sec" aria-label="秒" type="number" inputmode="numeric" min="0" max="59" value="${value % 60}" required>`}<button type="button" data-step="1" aria-label="增加">＋</button></div><p class="footnote">${count ? '1–99 次' : '分鐘 : 秒 · 最長 99:59'}</p>`;
  }
  const fieldTime = () => Number(document.querySelector('#edit-min').value) * 60 + Number(document.querySelector('#edit-sec').value);
  function editSegment(index) {
    const segment = settings.cycle.custom[index] || { name: '新計時器', duration: 30, kind: 'custom' };
    openEdit('自訂計時器', `<label class="field-label" for="segment-name">名稱</label><input class="text-input" id="segment-name" maxlength="40" value="${esc(segment.name)}" required>${timeFields(segment.duration)}<label class="field-label" for="segment-kind">星雲色彩</label><select id="segment-kind">${Object.keys(palettes).map(k => `<option value="${k}" ${segment.kind === k ? 'selected' : ''}>${{ prepare: '金色星光', work: '青綠極光', rest: '玫紅星雲', cool: '深藍銀河', between: '橙色星環', custom: '紫色星軌' }[k]}</option>`).join('')}</select>`, () => {
      const p = { name: document.querySelector('#segment-name').value.trim() || '新計時器', duration: fieldTime(), kind: document.querySelector('#segment-kind').value };
      if (index < 0) settings.cycle.custom.push(p); else settings.cycle.custom[index] = p;
      settings.cycle = sanitize('cycle', settings.cycle); saveSettings(); render();
    });
  }
  form.addEventListener('submit', event => { if (event.submitter?.value === 'save') edit?.(); });
  sheet.addEventListener('click', event => {
    const button = event.target.closest('[data-step]'); if (!button) return;
    const count = document.querySelector('#edit-count'), min = document.querySelector('#edit-min'), sec = document.querySelector('#edit-sec');
    if (count) count.value = Math.max(1, Math.min(99, (Number(count.value) || 1) + Number(button.dataset.step)));
    else { const total = Math.max(0, Math.min(5999, fieldTime() + Number(button.dataset.step))); min.value = Math.floor(total / 60); sec.value = total % 60; }
  });
  document.querySelector('.tabs').addEventListener('click', event => {
    const next = event.target.closest('[data-tab]')?.dataset.tab; if (!next) return;
    if (next !== 'more' && next !== mode) { if (engine.running) engine.pause(); mode = next; screen = 'setup'; makeEngine(); store.write('mode', mode); entrySettings = JSON.stringify(settings[mode]); updateWake(); }
    tab = next; render();
  });
  main.addEventListener('input', event => {
    const id = event.target.id;
    if (id === 'volume') preferences.volume = Number(event.target.value);
    else if (['voice', 'wake', 'reduced'].includes(id)) preferences[id] = event.target.checked;
    else return; savePreferences();
  });
  main.addEventListener('click', async event => {
    const b = event.target.closest('button'); if (!b) return;
    if (b.dataset.edit) {
      const key = b.dataset.edit, count = ['cycles', 'sets'].includes(key);
      openEdit(labels[key], timeFields(settings[mode][key], count), () => { settings[mode][key] = count ? Number(document.querySelector('#edit-count').value) : fieldTime(); settings[mode] = sanitize(mode, settings[mode]); saveSettings(); render(); }); return;
    }
    if (b.dataset.custom !== undefined) return editSegment(Number(b.dataset.custom));
    for (const operation of ['up', 'down', 'deleteSegment']) if (b.dataset[operation] !== undefined) {
      const i = Number(b.dataset[operation]), list = settings.cycle.custom;
      if (operation === 'deleteSegment') list.splice(i, 1); else { const j = i + (operation === 'up' ? -1 : 1); if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]]; }
      saveSettings(); render(); return;
    }
    if (b.dataset.load) { const p = presets.find(p => p.id === b.dataset.load); if (!p) return; engine.pause(); mode = tab = p.mode; settings[mode] = sanitize(mode, p.settings); screen = 'setup'; saveSettings(); store.write('mode', mode); makeEngine(); entrySettings = JSON.stringify(settings[mode]); updateWake(); render(); toast('已載入預設'); return; }
    if (b.dataset.rename || b.dataset.remove) {
      const p = presets.find(p => p.id === (b.dataset.rename || b.dataset.remove)); if (!p) return;
      if (b.dataset.remove) { presets = presets.filter(x => x.id !== p.id); store.write('presets', presets); render(); }
      else openEdit('重新命名', `<label class="field-label" for="preset-name">預設名稱</label><input id="preset-name" class="text-input" maxlength="60" value="${esc(p.name)}" required>`, () => { p.name = document.querySelector('#preset-name').value.trim() || p.name; store.write('presets', presets); render(); });
      return;
    }
    switch (b.dataset.action) {
      case 'save-preset': openEdit('儲存預設', `<label class="field-label" for="preset-name">預設名稱</label><input id="preset-name" class="text-input" maxlength="60" placeholder="例如：晨間星軌" required>`, () => {
        if (presets.length >= 100) { toast('預設已達 100 個，請先刪除部分預設'); return; }
        presets.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: document.querySelector('#preset-name').value.trim() || names[mode], mode, settings: sanitize(mode, settings[mode]) });
        toast(store.write('presets', presets) ? '已儲存預設' : '儲存失敗，瀏覽器空間可能已滿'); entrySettings = JSON.stringify(settings[mode]);
      }); break;
      case 'cancel-settings': settings[mode] = JSON.parse(entrySettings); saveSettings(); render(); toast('已還原設定'); break;
      case 'add-segment': if (settings.cycle.custom.length < 30) editSegment(-1); else toast('最多 30 個自訂計時器'); break;
      case 'open-run': makeEngine(); screen = 'run'; render(); break;
      case 'toggle':
        if (engine.snapshot().finished) { screen = 'setup'; render(); break; }
        if (engine.running) engine.pause(); else { audio.unlock(); engine.start(); } updateWake(); updateRun(); break;
      case 'skip': engine.skip(); updateRun(); updateWake(); break;
      case 'reset': engine.reset(); updateRun(); updateWake(); break;
      case 'back': engine.pause(); screen = 'setup'; render(); updateWake(); break;
      case 'stop': engine.pause(); screen = 'setup'; render(); updateWake(); break;
    }
  });
  function tick(catchup = false) {
    engine.tick(catchup); updateRun();
  }
  function frame() { if (!document.hidden) tick(); requestAnimationFrame(frame); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(true); if (engine.running) audio.unlock(); } updateWake(); });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', event => { const saved = store.read('preferences', {}); if (typeof saved?.reduced !== 'boolean') { preferences.reduced = event.matches; configure(); } });
  makeEngine(); configure(); render(); requestAnimationFrame(frame); setInterval(() => { if (!document.hidden) tick(); }, 250);
  window.__timerTest.getState = () => engine.snapshot(); window.__timerTest.setSpeed = n => engine.setSpeed(n);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => toast('離線快取目前無法啟用'));
})();
