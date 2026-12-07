'use strict';
window.GalaxyStorage = {
  read(key, fallback) { try { const value = JSON.parse(localStorage.getItem('galaxytimer.' + key)); return value ?? fallback; } catch { return fallback; } },
  write(key, value) { try { localStorage.setItem('galaxytimer.' + key, JSON.stringify(value)); return true; } catch { return false; } }
};
