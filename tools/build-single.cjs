'use strict';
// Dependency-free bundler. The multi-file application remains the source of truth.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const data = (name, mime) => `data:${mime};base64,${fs.readFileSync(path.join(root, name)).toString('base64')}`;
function replaceOnce(text, from, to, label) {
  assert.equal(text.split(from).length, 2, `Expected exactly one ${label}; review updated sources`);
  return text.replace(from, () => to);
}

let html = read('index.html');
const css = read('css/style.css');
assert.ok(!/<\/style/i.test(css), 'CSS must not close its inline style element');
assert.ok(!/@import\b|url\(\s*["']?(?!data:|#)/i.test(css), 'CSS must be self-contained');
html = replaceOnce(html, '<link rel="stylesheet" href="./css/style.css">', `<style>\n${css}\n</style>`, 'stylesheet');
// A file:// manifest is inconsistently supported; all four icons remain embedded.
html = replaceOnce(html, '<link rel="manifest" href="./manifest.webmanifest">', '', 'manifest');
html = replaceOnce(html, 'href="./icons/icon.svg"', `href="${data('icons/icon.svg', 'image/svg+xml')}"`, 'SVG icon');
html = replaceOnce(html, 'href="./icons/apple-touch-icon.png"', `href="${data('icons/apple-touch-icon.png', 'image/png')}"`, 'Apple icon');
html = replaceOnce(html, '</head>', `  <link rel="icon" type="image/png" sizes="192x192" href="${data('icons/icon-192.png', 'image/png')}">\n  <link rel="icon" type="image/png" sizes="512x512" href="${data('icons/icon-512.png', 'image/png')}">\n</head>`, 'head end');

const files = ['timer', 'storage', 'audio', 'sky', 'app'].map(name => `js/${name}.js`);
const scripts = files.map(file => {
  let source = read(file);
  assert.ok(!/^\s*(?:import\s|export\s)/m.test(source), `${file}: ES modules require a reviewed conversion`);
  if (file === 'js/storage.js') {
    // Keep the original JSON API and failure return values. Cache failed writes
    // for this document, without replacing or accessing the browser global early.
    source = `(function (localStorage) {\n${source}\n})((() => {
  const memory = new Map();
  return {
    getItem(key) {
      if (memory.has(key)) return memory.get(key);
      try { return window.localStorage.getItem(key); } catch { return null; }
    },
    setItem(key, value) {
      memory.set(key, value);
      // Let GalaxyStorage.write report failed persistence honestly to the UI.
      window.localStorage.setItem(key, value);
    }
  };
})());`;
  }
  if (file === 'js/app.js') {
    source = replaceOnce(source,
      "  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => toast('離線快取目前無法啟用'));",
      '  // Standalone: no service worker registration, even when served over HTTP.', 'service worker registration');
    source = replaceOnce(source, 'await old.release().catch(() => {});',
      'try { await old.release(); } catch { /* Restricted or already released. */ }', 'wake lock release');
  }
  return `// Source: ${file}\n${source}`;
});
const bundle = `'use strict';\n(() => {\n${scripts.join('\n;\n')}\n})();\n`;
new vm.Script(bundle, { filename: 'standalone.js' });
// Escaping the HTML end-tag sentinel does not change JavaScript string values.
const inlineScript = `<script>\n${bundle.replace(/<\/script/gi, '<\\/script')}\n</script>`;
const originalScripts = files.map(file => `<script src="./${file}"></script>`).join('');
html = replaceOnce(html, originalScripts, inlineScript, 'ordered script block');
assert.ok(!/\b(?:src|href)\s*=\s*["'](?!data:|#)[^"']+["']/i.test(html), 'Unexpected external resource attribute');
assert.ok(!/\b(?:fetch|importScripts)\s*\(|serviceWorker\s*\.\s*register\s*\(/.test(bundle), 'Unexpected runtime request');
const output = path.join(root, 'single-file', '星軌計時器.html');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, html, 'utf8');
console.log(`${output}\n${Buffer.byteLength(html, 'utf8')} bytes`);
