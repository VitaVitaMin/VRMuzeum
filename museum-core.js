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
    settings: 'vrmuseum.settings.v3',
    progress: 'vrmuseum.progress.v2',
    tutorial: 'vrmuseum.tutorial.v3'
  };

  const DEFAULT_SETTINGS = {
    gaze: 1500,
    sound: true,
    labels: true,
    reduceMotion: false,
    // 'first' — обучение только в первый раз (отдельно для обычного и VR),
    // 'always' — показывать при каждом входе в музей и при каждом входе в VR
    tutorialMode: 'first'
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
    tutorialNormalSeen: false,
    tutorialVrSeen: false,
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
        reduceMotion: settings.reduceMotion,
        tutorialMode: settings.tutorialMode === 'always' ? 'always' : 'first'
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
    // Обучение разделено: обычное (HTML) и VR (внутри сцены).
    // Старый формат { seen: true } читается как «обычное пройдено».
    tutorialState() {
      const saved = Storage.loadJSON(STORAGE.tutorial, {});
      return {
        normalSeen: saved.normalSeen === true || saved.seen === true,
        vrSeen: saved.vrSeen === true
      };
    },
    tutorialNormalSeen() { return Storage.tutorialState().normalSeen; },
    tutorialVrSeen() { return Storage.tutorialState().vrSeen; },
    setTutorialNormalSeen(seen) {
      const s = Storage.tutorialState();
      s.normalSeen = Boolean(seen);
      Storage.saveJSON(STORAGE.tutorial, s);
    },
    setTutorialVrSeen(seen) {
      const s = Storage.tutorialState();
      s.vrSeen = Boolean(seen);
      Storage.saveJSON(STORAGE.tutorial, s);
    }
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
  // Картинки в assets/ весят ~40 МБ каждая. Если держать их в памяти, браузер
  // раздувает JPEG до сотен мегабайт и вкладка начинает «жевать» процессор.
  // Поэтому сразу уменьшаем изображение до нужного размера и храним canvas.
  const CARD_MAX = 1200;      // максимальная сторона картинки экспоната
  const CARD_CACHE_MAX = 16;  // сколько уменьшенных картинок держим в памяти
  // Панорамы — максимум качество: ПК использует полный размер исходника
  // (без сжатия), телефон — до 4K (ограничение VRAM). Сжимать мы только
  // картинки экспонатов (см. CARD_MAX).
  const PANO_MAX = Number.MAX_SAFE_INTEGER;
  const PANO_MAX_MOBILE = 4096;
  const PANO_CACHE_MAX = 4;

  const ImageCache = M.image = {
    _pictures: new Map(),   // key -> canvas
    _panos: new Map(),      // url -> { canvas, texture }
    _pending: new Map(),    // key -> Promise
    _preloadToken: 0,

    _remember(store, key, value, limit, onEvict) {
      if (store.has(key)) store.delete(key);
      store.set(key, value);
      while (store.size > limit) {
        const first = store.keys().next().value;
        const old = store.get(first);
        store.delete(first);
        if (onEvict) { try { onEvict(old, first); } catch (e) { /* ignore */ } }
      }
      return value;
    },

    _maxDim() { return State.mode === 'mobile' ? 1024 : CARD_MAX; },

    // Промис на уменьшенный canvas. Оригинал освобождается сразу.
    _decode(url, maxDim) {
      const key = url + '|' + maxDim;
      if (ImageCache._pictures.has(key)) {
        const canvas = ImageCache._pictures.get(key);
        return Promise.resolve(ImageCache._remember(ImageCache._pictures, key, canvas, CARD_CACHE_MAX));
      }
      if (ImageCache._pending.has(key)) return ImageCache._pending.get(key);

      const job = (async function () {
        let source = null;
        let width = 0, height = 0;
        try {
          if (window.createImageBitmap) {
            const res = await fetch(url, { cache: 'force-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            const probe = await createImageBitmap(blob);
            width = probe.width; height = probe.height;
            source = probe;
            const scale = Math.min(1, maxDim / Math.max(width, height));
            if (scale < 0.999) {
              try {
                const bmp = await createImageBitmap(blob, {
                  resizeWidth: Math.max(1, Math.round(width * scale)),
                  resizeHeight: Math.max(1, Math.round(height * scale)),
                  resizeQuality: 'high'
                });
                try { probe.close(); } catch (e) { /* ignore */ }
                source = bmp; width = bmp.width; height = bmp.height;
              } catch (e2) {
                source = probe;
              }
            }
          } else {
            source = await new Promise(function (resolve, reject) {
              const im = new Image();
              im.decoding = 'async';
              im.onload = function () { resolve(im); };
              im.onerror = reject;
              im.src = url;
            });
            width = source.naturalWidth || source.width;
            height = source.naturalHeight || source.height;
          }
          if (!source || !width || !height) return null;
          const scale = Math.min(1, maxDim / Math.max(width, height));
          const w = Math.max(1, Math.round(width * scale));
          const h = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(source, 0, 0, w, h);
          try { if (source.close) source.close(); } catch (e) { /* ignore */ }
          return ImageCache._remember(ImageCache._pictures, key, canvas, CARD_CACHE_MAX);
        } catch (e) {
          return null;
        } finally {
          ImageCache._pending.delete(key);
        }
      })();
      ImageCache._pending.set(key, job);
      return job;
    },

    // Готовый уменьшенный canvas (или null).
    get(url, maxDim) {
      if (!url) return null;
      const key = url + '|' + (maxDim || ImageCache._maxDim());
      const canvas = ImageCache._pictures.get(key);
      if (!canvas) return null;
      return ImageCache._remember(ImageCache._pictures, key, canvas, CARD_CACHE_MAX);
    },

    // Совместимый промис загрузки (возвращает canvas, а не огромный Image).
    load(url, timeout, maxDim) {
      if (!url) return Promise.resolve(null);
      const job = ImageCache._decode(url, maxDim || ImageCache._maxDim());
      if (!timeout) return job;
      return new Promise(function (resolve) {
        const timer = setTimeout(function () { resolve(ImageCache.get(url, maxDim)); }, timeout);
        job.then(function (v) { clearTimeout(timer); resolve(v); });
      });
    },

    // Панорама: отдельный кэш + THREE.CanvasTexture.
    panoramaTexture(url) {
      if (!url) return Promise.resolve(null);
      const cached = ImageCache._panos.get(url);
      if (cached) {
        ImageCache._remember(ImageCache._panos, url, cached, PANO_CACHE_MAX, ImageCache._disposePano);
        return Promise.resolve(cached.texture);
      }
      return ImageCache._decode(url, State.mode === 'mobile' ? PANO_MAX_MOBILE : PANO_MAX).then(function (canvas) {
        if (!canvas) return null;
        let texture = null;
        try {
          texture = new THREE.CanvasTexture(canvas);
          if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
          texture.minFilter = THREE.LinearFilter;
          texture.magFilter = THREE.LinearFilter;
          texture.generateMipmaps = false;
          texture.needsUpdate = true;
        } catch (e) { texture = null; }
        const entry = { canvas: canvas, texture: texture };
        ImageCache._remember(ImageCache._panos, url, entry, PANO_CACHE_MAX, ImageCache._disposePano);
        return texture;
      });
    },

    _disposePano(entry) {
      if (!entry || !entry.texture) return;
      // Не освобождаем текстуру, которая прямо сейчас показана на небе.
      try {
        const sky = State.skyEl;
        const mesh = sky && sky.getObject3D && sky.getObject3D('mesh');
        if (mesh && mesh.material && mesh.material.map === entry.texture) return;
      } catch (e) { /* ignore */ }
      try { entry.texture.dispose(); } catch (e) { /* ignore */ }
    },

    // Предзагрузка всех картинок зала (панорама + экспонаты).
    preloadRoom(room, onProgress) {
      const urls = [];
      if (room && room.panorama) urls.push(room.panorama);
      ((room && room.exhibits) || []).forEach(function (ex) { if (ex.image) urls.push(ex.image); });
      const uniq = [];
      urls.forEach(function (u) { if (u && uniq.indexOf(u) < 0) uniq.push(u); });
      if (!uniq.length) { if (onProgress) onProgress(1); return Promise.resolve(); }

      const myToken = ++ImageCache._preloadToken;
      let done = 0;
      let idx = 0;
      const total = uniq.length;
      const concurrency = State.mode === 'mobile' ? 2 : 3;

      function finishOne() {
        done++;
        if (onProgress) onProgress(Math.min(1, done / total));
      }

      function worker() {
        if (myToken !== ImageCache._preloadToken) return Promise.resolve();
        const i = idx++;
        if (i >= total) return Promise.resolve();
        const url = uniq[i];
        const isPano = room && url === room.panorama;
        const job = isPano ? ImageCache.panoramaTexture(url) : ImageCache._decode(url, ImageCache._maxDim());
        return job.then(function () { finishOne(); return worker(); });
      }

      const workers = [];
      for (let k = 0; k < Math.min(concurrency, total); k++) workers.push(worker());
      return Promise.all(workers).then(function () {});
    },

    // Прервать текущую предзагрузку (быстрый переход в другой зал).
    cancelPreload() { ImageCache._preloadToken++; }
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

  // Вписывает картинку целиком, без обрезки (как фотография в рамке).
  function drawContain(ctx, img, x, y, w, h, radius, bg) {
    const scale = Math.min(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.save();
    roundRect(ctx, x, y, w, h, radius || 0);
    ctx.clip();
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);
    }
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

    // Бесконечный «космический» пол из точек для экрана загрузки зала.
    floorDots() {
      const key = 'floorDots';
      return cacheTexture(key, function () {
        const S = 256, cells = 4, step = S / cells;
        const c = document.createElement('canvas');
        c.width = S; c.height = S;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, S, S);
        for (let y = 0; y < cells; y++) {
          for (let x = 0; x < cells; x++) {
            const cx = x * step + step / 2;
            const cy = y * step + step / 2;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 7);
            g.addColorStop(0, 'rgba(186,230,253,0.95)');
            g.addColorStop(0.35, 'rgba(56,189,248,0.62)');
            g.addColorStop(1, 'rgba(56,189,248,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(cx, cy, 7, 0, Math.PI * 2);
            ctx.fill();
          }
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

    // Страницы VR-обучения: живут в VR-пространстве (не закреплены за взглядом).
    // page: 0..2. Кнопка навигации рисуется на самой текстуре, интерактивная
    // зона создаётся в museum-vr.js поверх неё.
    vrTutorial(page, gazeSeconds) {
      const p = Math.max(0, Math.min(2, page | 0));
      const key = 'vrtut|' + p + '|' + gazeSeconds;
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
        ctx.strokeStyle = 'rgba(56,189,248,0.7)';
        ctx.lineWidth = 6;
        roundRect(ctx, 4, 4, W - 8, H - 8, 50);
        ctx.stroke();

        const pages = [
          {
            tag: '🎓  VR-ОБУЧЕНИЕ · 1 / 3',
            title: 'Добро пожаловать в VR',
            lines: [
              'Поворачивайте голову — обзор зала',
              'следует за вами. Это весь обзор.',
              '',
              'В центре обзора — прицел. Он — единственный',
              'элемент, закреплённый за взглядом:',
              'плашки и кнопки стоят в пространстве.'
            ]
          },
          {
            tag: '🎓  VR-ОБУЧЕНИЕ · 2 / 3',
            title: 'Экспонаты',
            lines: [
              'Янтарные маркеры — экспонаты.',
              'Наведите прицел и удерживайте взгляд',
              (gazeSeconds / 1000).toFixed(1).replace('.', ',') + ' с — откроется 3D-карточка',
              'с фото и описанием рядом с маркером.',
              '',
              'Закрыть — круглая кнопка «✕» на карточке'
            ]
          },
          {
            tag: '🎓  VR-ОБУЧЕНИЕ · 3 / 3',
            title: 'Переходы и выход',
            lines: [
              'Голубые маркеры со стрелкой — переходы',
              'в другие залы: тот же удержанный взгляд.',
              '',
              'Кнопка «Выход» (в пространстве) —',
              'вернуться в обычный режим. Длительность',
              'взгляда меняется в настройках (1,5–3 с).'
            ]
          }
        ];
        const page = pages[p];

        ctx.textAlign = 'center';
        ctx.fillStyle = '#38BDF8';
        ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(page.tag, W / 2, 64);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 58px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.fillText(ellipsize(ctx, page.title, W - 120), W / 2, 150);

        let y = 226;
        page.lines.forEach(function (line) {
          ctx.fillStyle = line === '' ? '#CBD5E1' : '#CBD5E1';
          ctx.font = '500 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          ctx.fillText(line, W / 2, y);
          y += 56;
        });

        // Точки-индикаторы страниц
        for (let i = 0; i < 3; i++) {
          const dx = W / 2 - 60 + i * 60;
          ctx.beginPath();
          ctx.arc(dx, 540, i === p ? 11 : 7, 0, Math.PI * 2);
          ctx.fillStyle = i === p ? '#38BDF8' : 'rgba(148,163,184,0.4)';
          ctx.fill();
        }

        // Кнопка: «Далее» на 0–1, «Готово» на 2 (зона накладывается в VR-коде)
        const bx = 262, by = 606, bw = 500, bh = 96;
        const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
        grad.addColorStop(0, p === 2 ? '#22C55E' : '#38BDF8');
        grad.addColorStop(1, p === 2 ? '#15803D' : '#0284C7');
        ctx.fillStyle = grad;
        roundRect(ctx, bx, by, bw, bh, 48);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 3;
        roundRect(ctx, bx, by, bw, bh, 48);
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(p === 2 ? 'ГОТОВО' : 'ДАЛЬШЕ', W / 2, by + bh / 2 + 2);
        return c.toDataURL('image/png');
      });
    },

    card(exhibit, image, index, total) {
      const canvas = Tex.cardCanvas(exhibit, image, index, total);
      return canvas.toDataURL('image/jpeg', 0.9);
    },

    // Возвращает canvas (без дорогого toDataURL) — используется для 3D-карточки.
    // Высота карточки считается по исходному размеру фотографии (без
    // letterbox-полос и «квадратов»), compact=true — уже карточка для телефона.
    cardCanvas(exhibit, image, index, total, compact) {
      const portrait = Boolean(compact);
      const W = portrait ? 880 : 1080;
      const PAD = portrait ? 40 : 46;
      const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

      // Фото: по всей ширине карточки, высота — по родному соотношению сторон
      let aspect = 16 / 10;
      if (image && image.width > 4 && image.height > 4) aspect = image.width / image.height;
      aspect = Math.min(2.4, Math.max(0.5, aspect));
      const IMG_H = Math.round(W / aspect);

      const F = portrait
        ? { cat: 28, title: 46, meta: 30, desc: 36, foot: 26, titleStep: 56, descStep: 48 }
        : { cat: 27, title: 50, meta: 31, desc: 39, foot: 27, titleStep: 60, descStep: 53 };
      const topPad = portrait ? 32 : 38;
      const chipH = F.cat + 18;

      // Предварительный замер текста — чтобы сразу вычислить точную высоту
      const m = document.createElement('canvas');
      m.width = W; m.height = 8;
      const mc = m.getContext('2d');
      mc.font = '700 ' + F.title + 'px ' + FONT;
      const titleLines = wrapLines(mc, exhibit.title || 'Экспонат', W - PAD * 2, 2);
      mc.font = '400 ' + F.desc + 'px ' + FONT;
      const descLines = wrapLines(mc, M.stripHtml(exhibit.description) || 'Описание не заполнено.', W - PAD * 2, portrait ? 4 : 5);
      const meta = [exhibit.year, exhibit.author].filter(Boolean).join('  ·  ');
      const H = IMG_H + topPad + 26 +
        titleLines.length * F.titleStep + 8 +
        (meta ? F.meta + 40 : 26) +
        descLines.length * F.descStep + 72;

      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Тёмная подложка на ВСЮ область canvas — чтобы скруглённые углы
      // карточки не пропадали и не светились белым через материал плоскости.
      ctx.fillStyle = '#070B15';
      ctx.fillRect(0, 0, W, H);

      // Фон
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#111B31');
      bg.addColorStop(1, '#070B15');
      ctx.fillStyle = bg;
      roundRect(ctx, 0, 0, W, H, 40);
      ctx.fill();

      // Фотография: на всю ширину, без обрезки и без тёмных полос по бокам
      ctx.save();
      roundRect(ctx, 0, 0, W, IMG_H, [40, 40, 0, 0]);
      ctx.clip();
      if (image) {
        drawContain(ctx, image, 0, 0, W, IMG_H, 0, '#0A0F1C');
      } else {
        const g = ctx.createLinearGradient(0, 0, W, IMG_H);
        g.addColorStop(0, '#0E2C5B');
        g.addColorStop(1, '#0E7490');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, IMG_H);
        ctx.font = '700 ' + Math.round(F.title * 2.4) + 'px ' + FONT;
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🏛', W / 2, IMG_H / 2 + 6);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
      // Мягкий градиент снизу фото — плавный переход в текстовую зону
      const shade = ctx.createLinearGradient(0, IMG_H - 120, 0, IMG_H);
      shade.addColorStop(0, 'rgba(7,11,21,0)');
      shade.addColorStop(1, 'rgba(7,11,21,0.95)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, IMG_H - 120, W, 120);
      ctx.restore();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      let y = IMG_H + topPad;
      // «Пиллюля» категории
      const cat = ellipsize(ctx, (exhibit.category || 'ЭКСПОНАТ МУЗЕЯ').toUpperCase(), W - PAD * 2);
      ctx.font = '700 ' + F.cat + 'px ' + FONT;
      const chipW = Math.min(W - PAD * 2, ctx.measureText(cat).width + 40);
      ctx.fillStyle = 'rgba(245,158,11,0.16)';
      ctx.strokeStyle = 'rgba(245,158,11,0.4)';
      ctx.lineWidth = 2;
      roundRect(ctx, PAD, y - chipH + 6, chipW, chipH, chipH / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F5B642';
      ctx.textBaseline = 'middle';
      ctx.fillText(cat, PAD + 20, y - chipH / 2 + 8);
      ctx.textBaseline = 'alphabetic';
      y += 26;

      // Название
      ctx.font = '700 ' + F.title + 'px ' + FONT;
      ctx.fillStyle = '#F8FAFC';
      titleLines.forEach(function (line) {
        ctx.fillText(line, PAD, y);
        y += F.titleStep;
      });
      y += 8;

      // Год · автор
      if (meta) {
        ctx.font = '500 ' + F.meta + 'px ' + FONT;
        ctx.fillStyle = '#8FA3C0';
        ctx.fillText(ellipsize(ctx, meta, W - PAD * 2), PAD, y + 2);
        y += F.meta + 22;
      }

      // Разделитель
      ctx.strokeStyle = 'rgba(245,158,11,0.30)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(PAD, y);
      ctx.lineTo(W - PAD, y);
      ctx.stroke();
      y += F.desc + 18;

      // Описание
      ctx.font = '400 ' + F.desc + 'px ' + FONT;
      ctx.fillStyle = '#C9D5E8';
      descLines.forEach(function (line) {
        ctx.fillText(line, PAD, y);
        y += F.descStep;
      });

      // Подвал
      ctx.font = '500 ' + F.foot + 'px ' + FONT;
      ctx.fillStyle = '#64748B';
      ctx.fillText('Экспонат ' + (index + 1) + ' из ' + total + '  ·  ✓ просмотрено', PAD, H - 40);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(245,158,11,0.85)';
      ctx.fillText('МУЗЕЙ 360°', W - PAD, H - 40);
      ctx.textAlign = 'left';

      // Тонкая янтарная рамка
      ctx.strokeStyle = 'rgba(245,158,11,0.35)';
      ctx.lineWidth = 3;
      roundRect(ctx, 2, 2, W - 4, H - 4, 38);
      ctx.stroke();

      return c;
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
      if (State.loading) return;
      if (State.cardOpen && el.closest && !el.closest('#exhibit-card3d')) return;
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
        meshOpacity: 0,
        labelOpacity: 0,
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
        const reveal = typeof item.wrapEl._reveal === 'number' ? item.wrapEl._reveal : 1;

        let meshTarget = 1;
        if (!item.isHovered) {
          if (d >= item.far) meshTarget = 0.3;
          else if (d > item.near) {
            const f = (d - item.near) / (item.far - item.near);
            meshTarget = 1 - f * 0.7;
          }
        }
        meshTarget *= reveal;
        item.meshOpacity += (meshTarget - item.meshOpacity) * 0.18;
        if (Math.abs(meshTarget - item.meshOpacity) < 0.004) item.meshOpacity = meshTarget;
        item.mats.forEach(function (m) { m.opacity = item.meshOpacity; });

        let labelTarget = this.forceLabelsHidden ? 0 : 0.96;
        if (!this.forceLabelsHidden) {
          if (item.isHovered) labelTarget = 1;
          else if (d >= item.far) labelTarget = 0;
          else if (d > item.near) labelTarget = (1 - (d - item.near) / (item.far - item.near)) * 0.96;
        }
        labelTarget *= reveal;
        item.labelOpacity += (labelTarget - item.labelOpacity) * 0.2;
        if (Math.abs(labelTarget - item.labelOpacity) < 0.004) item.labelOpacity = labelTarget;
        item.labelMats.forEach(function (m) { m.opacity = item.labelOpacity; });
        if (item.labelEl && item.labelEl.object3D) {
          item.labelEl.object3D.visible = item.labelOpacity > 0.02;
        }
      }
    }
  });

  // Плавное появление маркера сверху вниз после загрузки зала
  AFRAME.registerComponent('marker-reveal', {
    schema: {
      delay: { type: 'number', default: 0 },
      duration: { type: 'number', default: 460 }
    },
    init() {
      this._startAt = M.now() + this.data.delay;
      this.el._reveal = 0;
      if (this.el.object3D) this.el.object3D.visible = false;
    },
    tick() {
      const t = M.now() - this._startAt;
      if (t < 0) {
        if (this.el.object3D) this.el.object3D.visible = false;
        return;
      }
      const p = M.clamp(t / Math.max(80, this.data.duration), 0, 1);
      const e = 1 - Math.pow(1 - p, 3);
      this.el._reveal = e;
      if (this.el.object3D) {
        this.el.object3D.visible = true;
        const s = 0.84 + 0.16 * e;
        this.el.object3D.scale.set(s, s, s);
      }
      if (p >= 1) {
        this.el._reveal = 1;
        this.el.removeAttribute('marker-reveal');
      }
    }
  });

  // Управление взглядом: удержание, кольцо прогресса у объекта
  AFRAME.registerComponent('gaze-interactable', {
    schema: {
      duration: { type: 'number', default: 1500 },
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
