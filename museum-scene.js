/* =============================================================================
   museum-scene.js — сцена: залы, маркеры, переходы, камера, отладка
   ============================================================================= */
(function () {
  'use strict';

  const M = window.MuseumApp;
  if (!M) return;
  const State = M.State;
  const $ = M.$, $$ = M.$$;
  const Scene = M.Scene = {};

  let fadeOpacity = 0;
  let debugBound = false;

  // ── Загрузочный экран ─────────────────────────────────────────────────────
  Scene.setLoading = function (pct, hint) {
    const bar = document.getElementById('loading-bar');
    const hintEl = document.getElementById('loading-hint');
    if (bar) bar.style.width = M.clamp(pct, 0, 100) + '%';
    if (hintEl && hint) hintEl.textContent = hint;
  };

  Scene.hideLoading = function () {
    const ls = document.getElementById('loading-screen');
    if (!ls || ls.dataset.hidden === '1') return;
    ls.dataset.hidden = '1';
    ls.classList.add('hidden');
    document.body.classList.add('museum-ready');
    setTimeout(function () { if (ls.parentNode) ls.parentNode.removeChild(ls); }, 700);
  };

  // ── Панорама ──────────────────────────────────────────────────────────────
  Scene.setSky = function (room) {
    if (!room || !State.skyEl) return;
    State.skyEl.setAttribute('src', room.panorama);
    State.skyEl.setAttribute('rotation', room.panoramaRotation || '0 -90 0');
    State.skyEl.setAttribute('material', 'opacity', 1);
  };

  // ── Затемнение переходов ─────────────────────────────────────────────────
  function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  Scene.fadeTo = function (target, duration) {
    const el = document.getElementById('fade-sphere');
    if (!el) return Promise.resolve();
    el.removeAttribute('animation__fade');
    el.setAttribute('material', 'opacity', fadeOpacity);
    if (Math.abs(target - fadeOpacity) < 0.01) {
      fadeOpacity = target;
      return Promise.resolve();
    }
    const from = fadeOpacity;
    fadeOpacity = target;
    el.setAttribute('animation__fade', {
      property: 'material.opacity',
      from: from,
      to: target,
      dur: duration || 300,
      easing: 'easeInOutQuad'
    });
    return delay((duration || 300) + 30);
  };

  // ── Камера ────────────────────────────────────────────────────────────────
  Scene.setupCameraNormal = function () {
    if (!State.cameraEl) return;
    if (State.mode === 'mobile') {
      State.cameraEl.setAttribute('look-controls', {
        enabled: true,
        touchEnabled: true,
        mouseEnabled: false,
        magicWindowTrackingEnabled: false,
        reverseTouchDrag: false
      });
    } else {
      State.cameraEl.setAttribute('look-controls', {
        enabled: true,
        touchEnabled: false,
        mouseEnabled: true,
        magicWindowTrackingEnabled: false,
        reverseMouseDrag: false
      });
    }
  };

  // ── Маркеры ───────────────────────────────────────────────────────────────
  function markerScale() {
    const s = (window.CONFIG && CONFIG.settings) || {};
    return State.mode === 'mobile'
      ? (s.markerScaleMobile || 1.15)
      : (s.markerScalePC || 1);
  }

  Scene.createMarker = function (kind, data, roomId, index) {
    const scale = markerScale();
    const radius = 0.135 * scale;
    const isExhibit = kind === 'exhibit';
    const color = isExhibit ? '#F59E0B' : '#38BDF8';

    const wrap = document.createElement('a-entity');
    wrap.setAttribute('position', data.position || '0 0 -3');
    wrap.setAttribute('billboard', '');
    wrap.dataset.markerId = data.id || kind + '-' + index;
    wrap.dataset.markerKind = kind;

    const mesh = document.createElement('a-entity');
    mesh.classList.add('marker-mesh');

    const hit = document.createElement('a-circle');
    hit.classList.add('clickable');
    hit.dataset.markerId = data.id || '';
    hit.setAttribute('radius', radius.toFixed(3));
    if (isExhibit) {
      hit.setAttribute('material', {
        color: '#F59E0B', shader: 'flat', transparent: true, opacity: 0.95
      });
    } else {
      hit.setAttribute('material', {
        src: M.tex.icon('link'), shader: 'flat', transparent: true, opacity: 0.95
      });
    }

    const pulseAnim = 'property: scale; dir: alternate; dur: 1600; loop: true; to: 1.16 1.16 1.16; easing: easeInOutSine';
    hit.dataset.pulse = '1';
    hit.dataset.pulseAnim = pulseAnim;
    if (!State.settings.reduceMotion) hit.setAttribute('animation__pulse', pulseAnim);

    if (isExhibit) {
      const dot = document.createElement('a-circle');
      dot.setAttribute('radius', (0.045 * scale).toFixed(3));
      dot.setAttribute('position', '0 0 0.012');
      dot.setAttribute('material', 'color: #FFFFFF; shader: flat');
      hit.appendChild(dot);
    }

    hit.setAttribute('gaze-interactable', {
      duration: State.settings.gaze,
      color: color,
      size: (radius * 2.4).toFixed(3)
    });

    mesh.appendChild(hit);

    const label = document.createElement('a-image');
    label.classList.add('marker-label');
    label.setAttribute('src', M.tex.label(isExhibit ? data.title : data.label, kind));
    label.setAttribute('width', (0.98 * scale).toFixed(3));
    label.setAttribute('height', (0.224 * scale).toFixed(3));
    label.setAttribute('position', '0 ' + (radius * 1.85 + 0.03).toFixed(3) + ' 0.02');
    label.setAttribute('material', 'shader: flat; transparent: true; opacity: 0.95');
    if (!State.settings.labels) label.setAttribute('visible', 'false');

    wrap.appendChild(mesh);
    wrap.appendChild(label);

    const container = isExhibit
      ? document.getElementById('exhibits-container')
      : document.getElementById('links-container');
    container.appendChild(wrap);

    const item = State.prox ? State.prox.add(wrap, mesh, label, M.MARKER_NEAR, M.MARKER_FAR) : null;

    function setHovered(on) {
      if (item) item.isHovered = on;
      mesh.setAttribute('animation__hover', {
        property: 'scale',
        to: on ? '1.2 1.2 1.2' : '1 1 1',
        dur: 150,
        easing: 'easeOutBack'
      });
      if (isExhibit) {
        hit.setAttribute('animation__color', {
          property: 'material.color',
          to: on ? '#FCD34D' : '#F59E0B',
          dur: 150
        });
      }
    }

    hit.addEventListener('mouseenter', function () { setHovered(true); });
    hit.addEventListener('mouseleave', function () { setHovered(false); });
    hit.addEventListener('gaze-start', function () { setHovered(true); });
    hit.addEventListener('gaze-end', function () { setHovered(false); });

    M.bindActivate(hit, function () {
      if (isExhibit) {
        M.UI.openExhibitAt(index);
      } else {
        M.sfx.play('open');
        Scene.goToRoom(data.target, data.position);
      }
    });

    return wrap;
  };

  // ── Рендер зала ───────────────────────────────────────────────────────────
  Scene.renderRoom = function (roomId) {
    const room = window.CONFIG && CONFIG.rooms && CONFIG.rooms[roomId];
    if (!room) {
      console.warn('[Музей] Зал не найден:', roomId);
      return false;
    }

    if (State.cardOpen) M.UI.closeExhibit();

    State.roomId = roomId;
    State.room = room;
    State.progress.rooms[roomId] = true;
    M.storage.saveProgress(State.progress);

    try { window.history.replaceState(null, null, '#' + roomId); } catch (e) { /* ignore */ }

    if (State.prox) State.prox.clear();
    const linksContainer = document.getElementById('links-container');
    const exhibitsContainer = document.getElementById('exhibits-container');
    const modalContainer = document.getElementById('modal-container');
    if (linksContainer) { linksContainer.innerHTML = ''; linksContainer.setAttribute('visible', 'true'); }
    if (exhibitsContainer) { exhibitsContainer.innerHTML = ''; exhibitsContainer.setAttribute('visible', 'true'); }
    if (modalContainer) modalContainer.innerHTML = '';

    const titleEl = document.getElementById('room-title');
    if (titleEl) titleEl.textContent = room.name || 'Зал музея';
    const subEl = document.getElementById('room-subtitle');
    if (subEl) subEl.textContent = room.subtitle || 'Экспозиция музея';
    document.title = (room.name || 'Зал музея') + ' — ' + ((window.CONFIG.meta && CONFIG.meta.title) || 'Виртуальный Музей 360');

    (room.links || []).forEach(function (link, i) {
      Scene.createMarker('link', link, roomId, i);
    });
    (room.exhibits || []).forEach(function (exhibit, i) {
      Scene.createMarker('exhibit', exhibit, roomId, i);
    });

    M.UI.updateProgress();
    M.UI.buildRoomsPanel();
    M.UI.applySettings();
    if (M.VR && M.VR.updateHUD) M.VR.updateHUD();

    const dbRoom = document.getElementById('debug-current-room');
    if (dbRoom) dbRoom.textContent = roomId;
    const dbSel = document.getElementById('debug-room-select');
    if (dbSel && dbSel.value !== roomId) dbSel.value = roomId;

    Scene.hideLoading();
    return true;
  };

  // ── Переход между залами ─────────────────────────────────────────────────
  Scene.goToRoom = async function (targetId, linkPos) {
    if (State.transitioning) return false;
    if (!targetId || targetId === State.roomId) return false;
    const next = window.CONFIG && CONFIG.rooms && CONFIG.rooms[targetId];
    if (!next) {
      if (M.UI) M.UI.toast('Зал «' + targetId + '» не найден в config.js', 'error');
      return false;
    }

    State.transitioning = true;
    const token = ++State.transitionToken;

    if (State.cardOpen) M.UI.closeExhibit();
    M.sfx.play('open');

    await Scene.fadeTo(1, 240);
    if (token !== State.transitionToken) { State.transitioning = false; return false; }

    await M.image.load(next.panorama, 7000);
    if (token !== State.transitionToken) { State.transitioning = false; return false; }

    Scene.setSky(next);
    Scene.renderRoom(targetId);

    await delay(70);
    await Scene.fadeTo(0, 380);
    State.transitioning = false;

    if (M.VR && M.VR.showGuideIfNeeded) M.VR.showGuideIfNeeded();
    Scene.preloadNeighbors(targetId);
    return true;
  };

  // ── Предзагрузка ──────────────────────────────────────────────────────────
  Scene.preloadNeighbors = function (roomId) {
    const room = window.CONFIG && CONFIG.rooms && CONFIG.rooms[roomId];
    if (!room) return;
    const urls = [];
    (room.links || []).forEach(function (link) {
      const target = window.CONFIG.rooms[link.target];
      if (target && target.panorama) urls.push(target.panorama);
    });
    (room.exhibits || []).forEach(function (ex) {
      if (ex.image) urls.push(ex.image);
    });
    urls.forEach(function (url, i) {
      setTimeout(function () { M.image.load(url, 8000); }, 700 + i * 450);
    });
  };

  // ── Тап/клик по 3D-объектам на телефоне ──────────────────────────────────
  Scene.setupPointer = function () {
    const sceneEl = State.sceneEl;
    if (!sceneEl || !sceneEl.canvas) return;
    const canvas = sceneEl.canvas;

    function visibleInScene(obj) {
      let node = obj;
      while (node) {
        if (node.visible === false) return false;
        node = node.parent;
      }
      return true;
    }

    function pick(clientX, clientY) {
      if (State.isVRMode || !State.camera || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, State.camera);
      const roots = [];
      const map = new Map();
      $$('.clickable').forEach(function (el) {
        if (el.object3D && visibleInScene(el.object3D)) {
          roots.push(el.object3D);
          map.set(el.object3D, el);
        }
      });
      if (!roots.length) return;
      const hits = raycaster.intersectObjects(roots, true);
      for (let i = 0; i < hits.length; i++) {
        let obj = hits[i].object;
        while (obj) {
          if (map.has(obj)) {
            const el = map.get(obj);
            el.emit('click');
            return;
          }
          obj = obj.parent;
        }
      }
    }

    let touchStart = null;
    canvas.addEventListener('touchstart', function (e) {
      if (State.isVRMode) return;
      const t = e.changedTouches[0];
      if (!t) return;
      touchStart = { x: t.clientX, y: t.clientY, time: M.now(), moved: false };
    }, { passive: true });

    canvas.addEventListener('touchmove', function (e) {
      if (!touchStart) return;
      const t = e.changedTouches[0];
      if (!t) return;
      if (Math.abs(t.clientX - touchStart.x) > 10 || Math.abs(t.clientY - touchStart.y) > 10) {
        touchStart.moved = true;
        State.suppressClickUntil = M.now() + 380;
      }
    }, { passive: true });

    canvas.addEventListener('touchend', function (e) {
      if (State.isVRMode || !touchStart) { touchStart = null; return; }
      const t = e.changedTouches[0];
      const elapsed = M.now() - touchStart.time;
      const moved = touchStart.moved;
      touchStart = null;
      if (!t || moved || elapsed > 700) return;
      if (e.cancelable) e.preventDefault();
      pick(t.clientX, t.clientY);
    }, { passive: false });

    // Не открывать маркер после вращения мышью
    let mouseDown = null;
    window.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      mouseDown = { x: e.clientX, y: e.clientY, drag: false };
    }, true);
    window.addEventListener('mousemove', function (e) {
      if (!mouseDown) return;
      if (Math.abs(e.clientX - mouseDown.x) > 7 || Math.abs(e.clientY - mouseDown.y) > 7) {
        mouseDown.drag = true;
      }
    }, true);
    window.addEventListener('mouseup', function () {
      if (mouseDown && mouseDown.drag) State.suppressClickUntil = M.now() + 320;
      mouseDown = null;
    }, true);
  };

  // ── Рендерер ──────────────────────────────────────────────────────────────
  Scene.setupRenderer = function () {
    const sceneEl = State.sceneEl;
    if (!sceneEl || !sceneEl.renderer) return;
    try {
      const maxDpr = State.mode === 'mobile' ? 2 : 2.25;
      sceneEl.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      sceneEl.renderer.sortObjects = true;
    } catch (e) { /* ignore */ }
  };

  // ── Отладка ───────────────────────────────────────────────────────────────
  Scene.toggleDebug = function () {
    const panel = document.getElementById('debug-panel');
    if (!panel) return;
    State.debugActive = !State.debugActive;
    panel.style.display = State.debugActive ? 'block' : 'none';
    M.sfx.play('tap');
  };

  Scene.setupDebug = function () {
    if (debugBound) return;
    debugBound = true;

    const toggleBtn = document.getElementById('debug-toggle-btn');
    const closeBtn = document.getElementById('debug-close-btn');
    if (toggleBtn) toggleBtn.addEventListener('click', Scene.toggleDebug);
    if (closeBtn) closeBtn.addEventListener('click', Scene.toggleDebug);

    window.addEventListener('keydown', function (e) {
      if (e.key === '`' || e.key === 'ё' || e.key === 'Ё' || e.code === 'Backquote') Scene.toggleDebug();
    });

    const roomSel = document.getElementById('debug-room-select');
    if (roomSel && window.CONFIG) {
      roomSel.innerHTML = '';
      Object.keys(CONFIG.rooms).forEach(function (id) {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = (CONFIG.rooms[id].name || id) + ' [' + id + ']';
        roomSel.appendChild(option);
      });
      roomSel.addEventListener('change', function () { Scene.goToRoom(roomSel.value); });
    }

    const copyBtn = document.getElementById('debug-copy-coords-btn');
    const coordVal = document.getElementById('debug-coord-val');
    if (copyBtn && coordVal) {
      copyBtn.addEventListener('click', function () {
        const text = coordVal.textContent.trim();
        const done = function () {
          copyBtn.textContent = '✅ Скопировано!';
          copyBtn.classList.add('copied');
          setTimeout(function () {
            copyBtn.textContent = '📋 Скопировать для config.js';
            copyBtn.classList.remove('copied');
          }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () { M.UI.toast('Скопируйте координаты вручную', 'error'); });
        } else {
          M.UI.toast('Буфер обмена недоступен', 'error');
        }
      });
    }

    const resetCam = document.getElementById('debug-reset-cam-btn');
    if (resetCam) {
      resetCam.addEventListener('click', function () {
        if (State.cameraEl) State.cameraEl.setAttribute('rotation', '0 0 0');
        if (State.rigEl) State.rigEl.setAttribute('position', '0 0 0');
      });
    }

    const vrTest = document.getElementById('debug-test-vr-btn');
    if (vrTest) {
      vrTest.addEventListener('click', function () {
        if (State.isVRMode) M.VR.exit(); else M.VR.enter();
      });
    }

    const tutBtn = document.getElementById('debug-tutorial-btn');
    if (tutBtn) tutBtn.addEventListener('click', function () { M.UI.openTutorial(true); });

    const progBtn = document.getElementById('debug-progress-btn');
    if (progBtn) progBtn.addEventListener('click', function () { M.UI.resetProgress(); });

    // Трекер FPS/координат/рендера
    if (!AFRAME.components['museum-debug']) {
      AFRAME.registerComponent('museum-debug', {
        init() {
          this._dir = new THREE.Vector3();
          this._pos = new THREE.Vector3();
          this._rot = new THREE.Euler();
          this._frames = 0;
          this._last = performance.now();
        },
        tick() {
          this._frames++;
          const now = performance.now();
          if (now - this._last >= 500) {
            State.fps = Math.round((this._frames * 1000) / (now - this._last));
            this._frames = 0;
            this._last = now;
            const renderer = this.el.sceneEl && this.el.sceneEl.renderer;
            if (renderer && renderer.info) {
              State.stats.calls = renderer.info.render.calls;
              State.stats.triangles = renderer.info.render.triangles;
            }
            const fpsEl = document.getElementById('debug-fps-val');
            if (fpsEl) {
              fpsEl.textContent = State.fps + ' FPS · ' + State.stats.calls + ' calls · ' +
                Math.round(State.stats.triangles / 1000) + 'k tris';
            }
            const vrEl = document.getElementById('debug-vr-val');
            if (vrEl) {
              vrEl.textContent = State.isVRMode
                ? (State.xr ? 'WebXR' : State.stereo ? 'Cardboard (стерео)' : 'VR')
                : 'выкл';
            }
            const dbGaze = document.getElementById('debug-gaze-val');
            if (dbGaze) dbGaze.textContent = State.settings.gaze + ' мс';
          }

          const anglesEl = document.getElementById('debug-angles-val');
          if (!State.debugActive) return;
          const cam = this.el.sceneEl && this.el.sceneEl.camera;
          if (!cam) return;
          cam.getWorldDirection(this._dir);
          this._dir.multiplyScalar(3);
          cam.getWorldPosition(this._pos);
          this._pos.add(this._dir);
          const coordVal = document.getElementById('debug-coord-val');
          if (coordVal) {
            coordVal.textContent = this._pos.x.toFixed(2) + ' ' + this._pos.y.toFixed(2) + ' ' + this._pos.z.toFixed(2);
          }
          if (anglesEl) {
            this._rot.setFromRotationMatrix(cam.matrixWorld, 'YXZ');
            anglesEl.textContent = 'Y:' + Math.round(THREE.MathUtils.radToDeg(this._rot.y)) +
              '° P:' + Math.round(THREE.MathUtils.radToDeg(this._rot.x)) + '°';
          }
        }
      });
    }
    State.sceneEl.setAttribute('museum-debug', '');
  };

  // ── События сцены ────────────────────────────────────────────────────────
  Scene.setupEvents = function () {
    window.addEventListener('error', function (event) {
      State.lastError = (event && event.message) || 'unknown';
    });

    window.addEventListener('hashchange', function () {
      const id = window.location.hash.replace('#', '');
      if (id && window.CONFIG.rooms[id] && id !== State.roomId && !State.transitioning) {
        Scene.goToRoom(id);
      }
    });

    window.addEventListener('resize', function () {
      // A-Frame сам меняет размер канваса; здесь только переустанавливаем DPR
      if (State.sceneEl && State.sceneEl.renderer && !State.stereo && !State.xr) {
        try {
          const maxDpr = State.mode === 'mobile' ? 2 : 2.25;
          State.sceneEl.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
        } catch (e) { /* ignore */ }
      }
    });
  };

  // ── Старт ─────────────────────────────────────────────────────────────────
  function startRoomId() {
    const fromHash = window.location.hash.replace('#', '');
    if (fromHash && window.CONFIG.rooms[fromHash]) return fromHash;
    if (window.CONFIG.startRoom && window.CONFIG.rooms[window.CONFIG.startRoom]) return window.CONFIG.startRoom;
    return Object.keys(window.CONFIG.rooms)[0];
  }

  Scene.boot = async function () {
    const sceneEl = document.getElementById('museum-scene');
    if (!sceneEl) return;
    State.sceneEl = sceneEl;
    State.cameraEl = document.getElementById('main-camera');
    State.rigEl = document.getElementById('camera-rig');
    State.skyEl = document.getElementById('sky-pano');
    State.hudEl = document.getElementById('vr-hud');
    const cameraFromScene = function () {
      State.camera = (sceneEl && sceneEl.camera) ||
        (State.cameraEl && State.cameraEl.components.camera && State.cameraEl.components.camera.camera) ||
        State.camera;
    };
    cameraFromScene();
    if (!State.camera && State.cameraEl) {
      State.cameraEl.addEventListener('loaded', cameraFromScene, { once: true });
    }
    setTimeout(cameraFromScene, 0);

    Scene.setupRenderer();
    Scene.setupCameraNormal();

    if (!sceneEl.components['proximity-manager']) sceneEl.setAttribute('proximity-manager', '');
    State.prox = sceneEl.components['proximity-manager'] || null;
    if (!State.prox) {
      setTimeout(function () {
        State.prox = sceneEl.components['proximity-manager'] || null;
        if (State.prox) M.UI.applySettings();
      }, 0);
    }

    if (M.VR && M.VR.setup) M.VR.setup();
    Scene.setupPointer();
    Scene.setupDebug();
    Scene.setupEvents();

    Scene.setLoading(28, 'Инициализация 3D-сцены');
    const startId = startRoomId();
    const room = window.CONFIG.rooms[startId];

    Scene.setLoading(52, 'Загрузка панорамы «' + (room.name || startId) + '»');
    await M.image.load(room.panorama, 9000);

    Scene.setLoading(76, 'Расставляем экспонаты');
    Scene.setSky(room);
    Scene.renderRoom(startId);

    Scene.setLoading(100, 'Готово');
    setTimeout(Scene.hideLoading, 220);

    if (!State.tutorialSeen) {
      setTimeout(function () {
        if (!State.isVRMode) M.UI.openTutorial(false);
      }, 950);
    }

    setTimeout(function () { Scene.preloadNeighbors(startId); }, 1600);
    console.log('[Музей] Готово. Режим:', State.mode, '| Зал:', startId);
  };
})();
