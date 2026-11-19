/* =============================================================================
   museum-core.js — ядро музея: состояние, утилиты, текстуры, звук, компоненты
   ============================================================================= */
(function () {
  'use strict';

  const AFRAME = window.AFRAME;
  const THREE = window.THREE;
  if (!AFRAME || !THREE) {
    console.error('[Музей] A-Frame не загрузился. Проверьте vendor/aframe.min.js');
    return;
  }

  const M = window.MuseumApp = window.MuseumApp || {};

  // ── Константы ─────────────────────────────────────────────────────────────
  const STORAGE = {
    settings: 'vrmuseum.settings.v2',
    progress: 'vrmuseum.progress.v2',
    tutorial: 'vrmuseum.tutorial.v2'
  };

  const DEFAULT_SETTINGS = {
    gaze: 2000,
    sound: true,
    labels: true,
    reduceMotion: false
  };

  const MARKER_NEAR = 4.5;
  const MARKER_FAR = 10.5;
  const TEXTURE_CACHE_LIMIT = 160;

  // ── Состояние ─────────────────────────────────────────────────────────────
  const State = M.State = {
    mode: 'pc',
    initialized: false,
    sceneEl: null,
    cameraEl: null,
    camera: null,
    rigEl: null,
    skyEl: null,
    hudEl: null,
    prox: null,
    roomId: '',
    room: null,
    isVRMode: false,
    stereo: false,
    xr: false,
    stereoPatched: false,
    sensorGranted: true,
    hadFullscreen: false,
    transitioning: false,
    transitionToken: 0,
    cardOpen: false,
    cardExhibitId: null,
    cardRoomId: '',
    cardIndex: 0,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    progress: { visited: {}, rooms: {}, celebrated: false },
    tutorialOpen: false,
    tutorialStep: 0,
    tutorialSeen: false,
    vrGuideShown: false,
    panel: null,
    soundCtx: null,
    hintDismissed: false,
    lastActivate: 0,
    suppressClickUntil: 0,
    fps: 60,
    stats: { calls: 0, triangles: 0, points: 0 },
    debugActive: false,
    lastError: ''
  };

  // ── DOM-утилиты ───────────────────────────────────────────────────────────
  const $ = M.$ = (sel, root) => (root || document).querySelector(sel);
  const $$ = M.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  M.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  M.now = () => performance.now();
  M.escapeHtml = function (str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  M.stripHtml = (str) => String(str || '').replace(/<[^>]*>/g, '');

  // ── Хранилище ─────────────────────────────────────────────────────────────
  const Storage = M.storage = {
    loadJSON(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : fallback;
      } catch (e) { return fallback; }
    },
    saveJSON(key, value) {
      try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* приватный режим */ }
    },
    loadSettings() {
      const saved = Storage.loadJSON(STORAGE.settings, {});
      return Object.assign({}, DEFAULT_SETTINGS, saved);
    },
    saveSettings(settings) {
      Storage.saveJSON(STORAGE.settings, {
        gaze: settings.gaze, sound: settings.sound, labels: settings.labels,
        reduceMotion: settings.reduceMotion
      });
    },
    loadProgress() {
      const saved = Storage.loadJSON(STORAGE.progress, {});
      return {
        visited: saved.visited && typeof saved.visited === 'object' ? saved.visited : {},
        rooms: saved.rooms && typeof saved.rooms === 'object' ? saved.rooms : {},
        celebrated: Boolean(saved.celebrated)
      };
    },
    saveProgress(progress) { Storage.saveJSON(STORAGE.progress, progress); },
    tutorialSeen() { return Storage.loadJSON(STORAGE.tutorial, {}).seen === true; },
    setTutorialSeen(seen) { Storage.saveJSON(STORAGE.tutorial, { seen: Boolean(seen) }); }
  };

  // ── Звук интерфейса (WebAudio, без файлов) ─────────────────────────────────
  const Sfx = M.sfx = {
    ensure() {
      if (!State.settings.sound) return null;
      try {
        if (!State.soundCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (!Ctx) return null;
          State.soundCtx = new Ctx();
        }
        if (State.soundCtx.state === 'suspended') State.soundCtx.resume();
        return State.soundCtx;
      } catch (e) { return null; }
    },
    play(type) {
      if (!State.settings.sound) return;
      const ctx = Sfx.ensure();
      if (!ctx) return;
      const presets = {
        tap: { f1: 680, f2: 680, dur: 0.055, vol: 0.045, type: 'sine' },
        open: { f1: 430, f2: 760, dur: 0.16, vol: 0.06, type: 'sine' },
        close: { f1: 560, f2: 320, dur: 0.12, vol: 0.045, type: 'sine' },
        enter: { f1: 420, f2: 880, dur: 0.3, vol: 0.075, type: 'sine' },
        done: { f1: 660, f2: 1040, dur: 0.34, vol: 0.075, type: 'sine' },
        error: { f1: 240, f2: 180, dur: 0.22, vol: 0.06, type: 'triangle' }
      };
      const p = presets[type] || presets.tap;
      try {
        const t = ctx.currentTime + 0.01;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(p.f1, t);
        if (p.f2 !== p.f1) osc.frequency.exponentialRampToValueAtTime(p.f2, t + p.dur);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(p.vol, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + p.dur);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(t); osc.stop(t + p.dur + 0.03);
      } catch (e) { /* не критично */ }
    }
  };
  // Разблокировка AudioContext первым жестом пользователя
  ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function unlock() {
      Sfx.ensure();
      document.removeEventListener(ev, unlock);
    }, { passive: true, once: true });
  });

  // ── Загрузка изображений ──────────────────────────────────────────────────
  const ImageCache = M.image = {
    cache: new Map(),
    get(url) { return url ? ImageCache.cache.get(url) : null; },
    load(url, timeout) {
      if (!url) return Promise.resolve(null);
      if (ImageCache.cache.has(url)) return Promise.resolve(ImageCache.cache.get(url));
      return new Promise(function (resolve) {
        const img = new Image();
        let done = false;
        const finish = function (result) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (result) ImageCache.cache.set(url, result);
          resolve(result);
        };
        const timer = setTimeout(() => finish(null), timeout || 6000);
        img.onload = () => {
          const decode = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
          decode.then(() => finish(img));
        };
        img.onerror = () => finish(null);
        img.decoding = 'async';
        img.src = url;
      });
    }
  };

  // ── Общие помощники Canvas ────────────────────────────────────────────────
  function roundRect(ctx, x, y, w, h, r) {
    const rad = Array.isArray(r) ? r : [r, r, r, r];
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, rad);
      return;
    }
    const [tl, tr, br, bl] = rad;
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
    ctx.lineTo(x + w, y + h - br);
    ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    ctx.lineTo(x + bl, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
    ctx.lineTo(x, y + tl);
    ctx.quadraticCurveTo(x, y, x + tl, y);
    ctx.closePath();
  }

  function ellipsize(ctx, text, maxWidth) {
    let value = String(text == null ? '' : text);
    if (ctx.measureText(value).width <= maxWidth) return value;
    while (value.length > 1 && ctx.measureText(value + '…').width > maxWidth) {
      value = value.slice(0, -1);
    }
    return value.trimEnd() + '…';
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = words[i];
        if (maxLines && lines.length === maxLines) { line = ''; break; }
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) lines.length = maxLines;
    if (maxLines && lines.length === maxLines) {
      const last = lines[maxLines - 1];
      if (ctx.measureText(last).width > maxWidth - 30) {
        lines[maxLines - 1] = ellipsize(ctx, last, maxWidth);
      }
    }
    return lines;
  }

  function drawCover(ctx, img, x, y, w, h, radius) {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.save();
    roundRect(ctx, x, y, w, h, radius || 0);
    ctx.clip();
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
  }

  // ── Фабрика текстур ───────────────────────────────────────────────────────
  const _texCache = new Map();
  function cacheTexture(key, factory) {
    if (_texCache.has(key)) return _texCache.get(key);
    if (_texCache.size > TEXTURE_CACHE_LIMIT) {
      const first = _texCache.keys().next().value;
      _texCache.delete(first);
    }
    const value = factory();
    _texCache.set(key, value);
    return value;
  }

  const Tex = M.tex = {
    label(text, kind) {
      const key = 'label|' + kind + '|' + text;
      return cacheTexture(key, function () {
        const W = 640, H = 140;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d');
        const isExhibit = kind === 'exhibit';
        const accent = isExhibit ? 'rgba(245,158,11,0.9)'
          : kind === 'link' ? 'rgba(56,189,248,0.9)' : 'rgba(148,163,184,0.75)';
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, isExhibit ? 'rgba(28,17,4,0.94)' : kind === 'link' ? 'rgba(4,18,32,0.94)' : 'rgba(15,23,42,0.92)');
        bg.addColorStop(1, isExhibit ? 'rgba(12,8,2,0.9)' : kind === 'link' ? 'rgba(3,12,22,0.9)' : 'rgba(8,13,25,0.9)');
        ctx.fillStyle = bg;
        roundRect(ctx, 6, 6, W - 12, H - 12, 26);
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 3.5;
        roundRect(ctx, 6, 6, W - 12, H - 12, 26);
        ctx.stroke();

        ctx.font = '700 50px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Длинные названия уменьшаем, чтобы они помещались в плашку
        let fontSize = 50;
        while (fontSize > 28 && ctx.measureText(text).width > W - 52) {
          fontSize -= 2;
          ctx.font = '700 ' + fontSize + 'px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        }
        const value = ellipsize(ctx, text, W - 52);
        ctx.fillText(value, W / 2, H / 2 + 1);
        return c.toDataURL('image/png');
      });
    },

    icon(kind) {
      const key = 'icon|' + kind;
      return cacheTexture(key, function () {
        const S = 256, C = 128;
        const c = document.createElement('canvas');
        c.width = S; c.height = S;
        const ctx = c.getContext('2d');
        const palettes = {
          link: ['#38BDF8', '#0369A1'],
          close: ['#F87171', '#B91C1C'],
          exit: ['#F87171', '#991B1B'],
          prev: ['#334155', '#0F172A'],
          next: ['#334155', '#0F172A'],
          neutral: ['#475569', '#1E293B']
        };
        const pal = palettes[kind] || palettes.neutral;
        const grad = ctx.createRadialGradient(C - 24, C - 30, 16, C, C, 122);
        grad.addColorStop(0, pal[0]);
        grad.addColorStop(1, pal[1]);
        ctx.beginPath();
        ctx.arc(C, C, 118, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineWidth = 8;
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.fillStyle = '#FFFFFF';
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (kind === 'link') {
          ctx.beginPath();
          ctx.moveTo(C, 62);
          ctx.lineTo(C + 44, 118);
          ctx.lineTo(C + 17, 118);
          ctx.lineTo(C + 17, 188);
          ctx.lineTo(C - 17, 188);
          ctx.lineTo(C - 17, 118);
          ctx.lineTo(C - 44, 118);
          ctx.closePath();
          ctx.fill();
        } else if (kind === 'close' || kind === 'exit') {
          ctx.beginPath();
          ctx.moveTo(88, 88); ctx.lineTo(168, 168);
          ctx.moveTo(168, 88); ctx.lineTo(88, 168);
          ctx.stroke();
        } else if (kind === 'prev' || kind === 'next') {
          const dir = kind === 'prev' ? -1 : 1;
          ctx.beginPath();
          ctx.moveTo(C + 22 * dir, 68);
          ctx.lineTo(C - 22 * dir, 128);
          ctx.lineTo(C + 22 * dir, 188);
          ctx.stroke();
        }
        return c.toDataURL('image/png');
      });
    },

    hud(roomName, subtitle, progressText) {
      const key = 'hud|' + roomName + '|' + subtitle + '|' + progressText;
      return cacheTexture(key, function () {
        const W = 1024, H = 256;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d');
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, 'rgba(8,11,20,0.9)');
        bg.addColorStop(1, 'rgba(8,11,20,0.72)');
        ctx.fillStyle = bg;
        roundRect(ctx, 6, 6, W - 12, H - 12, 30);
        ctx.fill();
        ctx.strokeStyle = 'rgba(245,158,11,0.55)';
        ctx.lineWidth = 3;
        roundRect(ctx, 6, 6, W - 12, H - 12, 30);
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#F59E0B';
        ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText('🏛  ВИРТУАЛЬНЫЙ МУЗЕЙ · VR', 42, 46);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 52px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(ellipsize(ctx, roomName, W - 84), 42, 112);

        ctx.fillStyle = '#94A3B8';
        ctx.font = '500 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(ellipsize(ctx, subtitle || '', W - 84), 42, 166);

        ctx.fillStyle = '#38BDF8';
        ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(progressText, 42, 214);
        return c.toDataURL('image/png');
      });
    },

    guide(gazeSeconds) {
      const key = 'guide|' + gazeSeconds;
      return cacheTexture(key, function () {
        const W = 1024, H = 760;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d');
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, 'rgba(13,17,29,0.98)');
        bg.addColorStop(1, 'rgba(8,11,20,0.98)');
        ctx.fillStyle = bg;
        roundRect(ctx, 0, 0, W, H, 52);
        ctx.fill();
        ctx.strokeStyle = 'rgba(245,158,11,0.7)';
        ctx.lineWidth = 6;
        roundRect(ctx, 4, 4, W - 8, H - 8, 50);
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#F59E0B';
        ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText('РЕЖИМ ВИРТУАЛЬНОЙ РЕАЛЬНОСТИ', W / 2, 64);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 60px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText('Управление взглядом', W / 2, 146);

        ctx.fillStyle = '#94A3B8';
        ctx.font = '500 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText('Поворачивайте голову — обзор следует за вами', W / 2, 202);

        const items = [
          ['1', 'Наведите прицел в центре на маркер или кнопку'],
          ['2', 'Удерживайте взгляд ' + (gazeSeconds / 1000).toFixed(1).replace('.', ',') + ' секунды'],
          ['3', 'Кольцо вокруг объекта покажет прогресс'],
          ['4', 'Кнопка «Выход» — в правом нижнем углу обзора']
        ];
        let y = 282;
        items.forEach(function (item) {
          ctx.textAlign = 'left';
          ctx.fillStyle = 'rgba(56,189,248,0.16)';
          ctx.beginPath();
          ctx.arc(112, y - 8, 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(56,189,248,0.65)';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = '#38BDF8';
          ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(item[0], 112, y + 2);

          ctx.textAlign = 'left';
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '500 31px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          ctx.fillText(item[1], 158, y + 2);
          y += 82;
        });

        // Кнопка «Понятно» (интерактивная зона создаётся отдельно)
        const bx = 262, by = 626, bw = 500, bh = 92;
        const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
        grad.addColorStop(0, '#22C55E');
        grad.addColorStop(1, '#15803D');
        ctx.fillStyle = grad;
        roundRect(ctx, bx, by, bw, bh, 44);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 3;
        roundRect(ctx, bx, by, bw, bh, 44);
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ПОНЯТНО', bx + bw / 2, by + bh / 2 + 2);
        return c.toDataURL('image/png');
      });
    },

    card(exhibit, image, index, total) {
      const W = 1320, H = 1000;
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#111A2E');
      bg.addColorStop(1, '#080C17');
      ctx.fillStyle = bg;
      roundRect(ctx, 0, 0, W, H, 52);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245,158,11,0.5)';
      ctx.lineWidth = 5;
      roundRect(ctx, 3, 3, W - 6, H - 6, 50);
      ctx.stroke();

      const imgH = 408;
      let y = 44;
      if (image) {
        drawCover(ctx, image, 0, 0, W, imgH, [52, 52, 0, 0]);
        const shade = ctx.createLinearGradient(0, imgH - 110, 0, imgH);
        shade.addColorStop(0, 'rgba(8,12,23,0)');
        shade.addColorStop(1, 'rgba(8,12,23,0.85)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, imgH - 110, W, 110);
        y = imgH + 46;
      } else {
        const g = ctx.createLinearGradient(0, 0, W, imgH);
        g.addColorStop(0, '#0B2A5B');
        g.addColorStop(1, '#0E7490');
        ctx.fillStyle = g;
        roundRect(ctx, 0, 0, W, imgH, [52, 52, 0, 0]);
        ctx.fill();
        ctx.font = '700 96px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.textAlign = 'center';
        ctx.fillText('🏛', W / 2, 250);
        y = imgH + 46;
      }

      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(0, 0, W, 12);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#F59E0B';
      ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(ellipsize(ctx, (exhibit.category || 'ЭКСПОНАТ МУЗЕЯ').toUpperCase(), 760), 66, y);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 58px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const titleLines = wrapLines(ctx, exhibit.title || 'Экспонат', W - 132, 2);
      let ty = y + 68;
      titleLines.forEach(function (line) {
        ctx.fillText(line, 66, ty);
        ty += 64;
      });

      const meta = [exhibit.year, exhibit.author].filter(Boolean).join('  ·  ');
      if (meta) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = '500 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(ellipsize(ctx, meta, W - 132), 66, ty + 6);
        ty += 38;
      }

      ctx.strokeStyle = 'rgba(245,158,11,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(66, ty + 18);
      ctx.lineTo(W - 66, ty + 18);
      ctx.stroke();

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '400 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const descLines = wrapLines(ctx, M.stripHtml(exhibit.description), W - 132, 4);
      let dy = ty + 66;
      descLines.forEach(function (line) {
        ctx.fillText(line, 66, dy);
        dy += 42;
      });

      ctx.fillStyle = '#475569';
      ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('Экспонат ' + (index + 1) + ' из ' + total + '  ·  ✓ просмотрено', 66, H - 38);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#F59E0B';
      ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('ВИРТУАЛЬНЫЙ МУЗЕЙ 360°', W - 66, H - 38);

      return c.toDataURL('image/jpeg', 0.9);
    }
  };

  // Освобождение текстур, созданных для конкретной 3D-карточки
  Tex.disposeTree = function (rootEl) {
    if (!rootEl || !rootEl.object3D) return;
    rootEl.object3D.traverse(function (obj) {
      const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
      mats.forEach(function (mat) {
        if (mat.map) {
          try { mat.map.dispose(); } catch (e) { /* ignore */ }
          mat.map = null;
          mat.needsUpdate = true;
        }
      });
    });
  };

  // ── Универсальная активация (защита от двойного срабатывания) ──────────────
  M.bindActivate = function (el, fn) {
    const run = function () {
      const t = M.now();
      if (t < State.suppressClickUntil) return;
      if (el._lastActivate && t - el._lastActivate < 360) return;
      el._lastActivate = t;
      fn();
    };
    el.addEventListener('click', run);
    el.addEventListener('action-trigger', run);
  };

  // ===========================================================================
  // A-Frame компоненты
  // ===========================================================================

  // Маркеры всегда развёрнуты к камере
  AFRAME.registerComponent('billboard', {
    init() {
      this._camPos = new THREE.Vector3();
      this._frame = 0;
    },
    tick() {
      this._frame++;
      if (this._frame % 2 !== 0) return;
      const cam = this.el.sceneEl && this.el.sceneEl.camera;
      if (!cam) return;
      cam.getWorldPosition(this._camPos);
      this.el.object3D.lookAt(this._camPos);
    }
  });

  // Прозрачность маркеров по расстоянию — без needsUpdate каждый кадр
  AFRAME.registerComponent('proximity-manager', {
    init() {
      this.items = [];
      this._cp = new THREE.Vector3();
      this._ep = new THREE.Vector3();
      this._frame = 0;
      this.forceLabelsHidden = false;
    },
    add(wrapEl, meshEl, labelEl, near, far) {
      const item = {
        wrapEl, meshEl, labelEl,
        near: near || MARKER_NEAR,
        far: far || MARKER_FAR,
        isHovered: false,
        meshOpacity: 1,
        labelOpacity: 1,
        mats: null,
        labelMats: null,
        collectTries: 0
      };
      this.items.push(item);
      return item;
    },
    collect(item) {
      item.mats = [];
      item.labelMats = [];
      const collectFrom = function (el, bucket) {
        if (!el || !el.object3D) return;
        el.object3D.traverse(function (obj) {
          if (obj.userData && obj.userData.__gazeRing) return;
          if (obj.material) bucket.push(obj.material);
        });
      };
      collectFrom(item.meshEl, item.mats);
      collectFrom(item.labelEl, item.labelMats);
      item.mats.forEach(function (m) { m.transparent = true; });
      item.labelMats.forEach(function (m) { m.transparent = true; });
    },
    clear() { this.items = []; },
    tick() {
      if (!this.items.length) return;
      this._frame++;
      if (this._frame % 3 !== 0) return;
      const cam = this.el.sceneEl && this.el.sceneEl.camera;
      if (!cam) return;
      cam.getWorldPosition(this._cp);

      for (let i = 0; i < this.items.length; i++) {
        const item = this.items[i];
        if (!item.wrapEl || !item.wrapEl.object3D) continue;
        if (item.wrapEl.dataset.isModalOpen === 'true') continue;

        if (!item.mats) {
          this.collect(item);
          item.collectTries++;
          if ((!item.mats.length || !item.labelMats.length) && item.collectTries < 8) {
            item.mats = null;
            continue;
          }
        }

        item.wrapEl.object3D.getWorldPosition(this._ep);
        const d = this._cp.distanceTo(this._ep);

        let meshTarget = 1;
        if (!item.isHovered) {
          if (d >= item.far) meshTarget = 0.3;
          else if (d > item.near) {
            const f = (d - item.near) / (item.far - item.near);
            meshTarget = 1 - f * 0.7;
          }
        }
        item.meshOpacity += (meshTarget - item.meshOpacity) * 0.18;
        if (Math.abs(meshTarget - item.meshOpacity) < 0.004) item.meshOpacity = meshTarget;
        item.mats.forEach(function (m) { m.opacity = item.meshOpacity; });

        let labelTarget = this.forceLabelsHidden ? 0 : 0.96;
        if (!this.forceLabelsHidden) {
          if (item.isHovered) labelTarget = 1;
          else if (d >= item.far) labelTarget = 0;
          else if (d > item.near) labelTarget = (1 - (d - item.near) / (item.far - item.near)) * 0.96;
        }
        item.labelOpacity += (labelTarget - item.labelOpacity) * 0.2;
        if (Math.abs(labelTarget - item.labelOpacity) < 0.004) item.labelOpacity = labelTarget;
        item.labelMats.forEach(function (m) { m.opacity = item.labelOpacity; });
        if (item.labelEl && item.labelEl.object3D) {
          item.labelEl.object3D.visible = item.labelOpacity > 0.02;
        }
      }
    }
  });

  // Управление взглядом: удержание 2 секунды, кольцо прогресса у объекта
  AFRAME.registerComponent('gaze-interactable', {
    schema: {
      duration: { type: 'number', default: 2000 },
      color: { type: 'color', default: '#38BDF8' },
      size: { type: 'number', default: 0.34 },
      enabled: { type: 'boolean', default: true }
    },
    init() {
      this._active = false;
      this._start = 0;
      this._textureReady = false;

      this._canvas = document.createElement('canvas');
      this._canvas.width = this._canvas.height = 256;
      this._ctx = this._canvas.getContext('2d');
      this._texture = new THREE.CanvasTexture(this._canvas);

      const plane = document.createElement('a-plane');
      plane.setAttribute('width', this.data.size);
      plane.setAttribute('height', this.data.size);
      // Кольцо рисуется позади маркера и не участвует в raycast,
      // иначе оно перехватывает взгляд и сбрасывает прогресс.
      plane.setAttribute('position', '0 0 -0.02');
      plane.setAttribute('material', {
        shader: 'flat',
        transparent: true,
        opacity: 1,
        depthWrite: false,
        depthTest: false,
        side: 'double'
      });
      plane.setAttribute('visible', 'false');
      this._plane = plane;

      const markRing = function () {
        if (plane.object3D) plane.object3D.userData.__gazeRing = true;
        plane.object3D && plane.object3D.traverse(function (o) {
          o.userData.__gazeRing = true;
          // Raycast-заглушка: кольцо — только визуальная подсказка
          o.raycast = function () {};
        });
        const mat = plane.components && plane.components.material;
        if (mat && mat.material) {
          mat.material.map = this._texture;
          mat.material.transparent = true;
          mat.material.needsUpdate = true;
          this._textureReady = true;
          this._clear();
        }
      }.bind(this);

      if (plane.hasLoaded) markRing();
      else plane.addEventListener('loaded', markRing);
      this.el.appendChild(plane);

      this._onEnter = function () {
        if (!State.isVRMode || !this.data.enabled) return;
        this._active = true;
        this._start = M.now();
        plane.setAttribute('visible', 'true');
        this.el.emit('gaze-start');
      }.bind(this);

      this._onLeave = function () { this._reset(true); }.bind(this);

      this.el.addEventListener('mouseenter', this._onEnter);
      this.el.addEventListener('mouseleave', this._onLeave);
    },
    _clear() {
      if (!this._ctx) return;
      this._ctx.clearRect(0, 0, 256, 256);
      if (this._texture) this._texture.needsUpdate = true;
    },
    _reset(notify) {
      const wasActive = this._active;
      this._active = false;
      this._start = 0;
      if (this._plane) this._plane.setAttribute('visible', 'false');
      this._clear();
      if (notify && wasActive) this.el.emit('gaze-end');
    },
    _complete() {
      this._reset(false);
      this.el.emit('gaze-end');
      this.el.emit('action-trigger');
      Sfx.play('tap');
    },
    tick() {
      if (!this._active || !this._textureReady) return;
      const elapsed = M.now() - this._start;
      const duration = Math.max(500, this.data.duration);
      const progress = M.clamp(elapsed / duration, 0, 1);
      const ctx = this._ctx;
      const CX = 128, CY = 128, R = 104, LW = 20;
      ctx.clearRect(0, 0, 256, 256);

      ctx.beginPath();
      ctx.arc(CX, CY, R, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = LW;
      ctx.stroke();

      if (progress > 0.004) {
        ctx.beginPath();
        ctx.arc(CX, CY, R, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2, false);
        ctx.strokeStyle = this.data.color;
        ctx.lineWidth = LW;
        ctx.lineCap = 'round';
        ctx.shadowColor = this.data.color;
        ctx.shadowBlur = 14;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      this._texture.needsUpdate = true;

      if (progress >= 1) this._complete();
    },
    remove() {
      if (this.el.removeEventListener) {
        this.el.removeEventListener('mouseenter', this._onEnter);
        this.el.removeEventListener('mouseleave', this._onLeave);
      }
      if (this._plane && this._plane.parentNode) this._plane.parentNode.removeChild(this._plane);
      try { this._texture.dispose(); } catch (e) { /* ignore */ }
    }
  });

  // Полезно для отладки из консоли
  M.STORAGE = STORAGE;
  M.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  M.MARKER_NEAR = MARKER_NEAR;
  M.MARKER_FAR = MARKER_FAR;
})();
