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

  // Показать экран загрузки (плавный fade-in через CSS transition).
  // При переходе между залами (opts.soft) фон полупрозрачный — сквозь него
  // видно размытую 3D-сцену и точки на полу, пользователь не «ждёт просто так».
  Scene.showLoading = function (pct, hint, opts) {
    const ls = document.getElementById('loading-screen');
    if (!ls) return;
    if (ls.parentNode !== document.body) document.body.appendChild(ls);
    ls.dataset.hidden = '0';
    ls.classList.toggle('is-soft', !!(opts && opts.soft));
    ls.classList.remove('hidden');
    Scene.setLoading(pct, hint);
  };

  Scene.hideLoading = function () {
    const ls = document.getElementById('loading-screen');
    if (!ls || ls.dataset.hidden === '1') return;
    ls.dataset.hidden = '1';
    ls.classList.add('hidden'); // CSS transition: плавный fade-out
    ls.classList.remove('is-soft');
    document.body.classList.add('museum-ready');
  };

  // ── Панорама ──────────────────────────────────────────────────────────────
  // Панорамы — в максимальном качестве (без сжатия, ограничим только
  // сверхлимитом 8K). Сжимать в ImageCache мы только картинки экспонатов.
  //
  // Важно: opacity меняем напрямую у материала, а не через animation
  // material.opacity — A-Frame при обновлении material сбрасывает вручную
  // назначенную карту (map), и небо становилось белым.
  if (!AFRAME.components['sky-fade']) {
    AFRAME.registerComponent('sky-fade', {
      schema: {
        from: { type: 'number', default: 0 },
        to: { type: 'number', default: 1 },
        dur: { type: 'number', default: 700 }
      },
      init() {
        this._start = M.now();
        this._done = false;
      },
      tick() {
        if (this._done) return;
        const mesh = this.el.getObject3D('mesh');
        if (mesh && mesh.material) {
          const p = M.clamp((M.now() - this._start) / Math.max(60, this.data.dur), 0, 1);
          const e = 1 - Math.pow(1 - p, 3);
          mesh.material.transparent = true;
          mesh.material.opacity = this.data.from + (this.data.to - this.data.from) * e;
          if (p >= 1) {
            this._done = true;
            mesh.material.opacity = this.data.to;
            this.el.removeAttribute('sky-fade');
          }
        }
      }
    });
  }

  Scene.setSky = function (room, opts) {
    opts = opts || {};
    if (!room || !State.skyEl) return Promise.resolve(false);
    const skyEl = State.skyEl;
    skyEl.setAttribute('rotation', room.panoramaRotation || '0 -90 0');
    skyEl.removeAttribute('sky-fade');
    skyEl.removeAttribute('animation__skyfade');
    const currentMesh = skyEl.getObject3D('mesh');
    if (currentMesh && currentMesh.material && opts.fade === false) {
      currentMesh.material.transparent = true;
      currentMesh.material.opacity = 0;
    }

    return M.image.panoramaTexture(room.panorama).then(function (texture) {
      if (!texture) {
        // Резервный путь: пусть A-Frame сам загрузит панораму
        skyEl.setAttribute('src', room.panorama);
        skyEl.setAttribute('material', { opacity: 1, color: '#FFFFFF' });
        skyEl.setAttribute('visible', 'true');
        return false;
      }
      try {
        const mesh = skyEl.getObject3D('mesh');
        if (mesh && mesh.material) {
          mesh.material.map = texture;
          mesh.material.color.set('#FFFFFF');
          mesh.material.transparent = true;
          mesh.material.opacity = 0;
          mesh.material.needsUpdate = true;
        } else {
          skyEl.setAttribute('src', room.panorama);
        }
      } catch (e) {
        skyEl.setAttribute('src', room.panorama);
      }
      skyEl.setAttribute('visible', 'true');
      if (opts.fade !== false) {
        skyEl.setAttribute('sky-fade', { from: 0, to: 1, dur: 700 });
      }
      return true;
    });
  };

  // ── «Бесконечный» пол из точек на время загрузки зала ─────────────────────
  let loadingSpace = null;
  Scene.buildLoadingSpace = function () {
    if (loadingSpace || !State.sceneEl) return loadingSpace;
    loadingSpace = document.createElement('a-entity');
    loadingSpace.id = 'loading-space';
    loadingSpace.setAttribute('visible', 'false');

    const base = document.createElement('a-plane');
    base.setAttribute('width', '420');
    base.setAttribute('height', '420');
    base.setAttribute('rotation', '-90 0 0');
    base.setAttribute('position', '0 -1.62 0');
    base.setAttribute('material', 'shader: flat; color: #04070E; side: double; opacity: 1');
    loadingSpace.appendChild(base);

    const dots = document.createElement('a-plane');
    dots.setAttribute('width', '420');
    dots.setAttribute('height', '420');
    dots.setAttribute('rotation', '-90 0 0');
    dots.setAttribute('position', '0 -1.6 0');
    dots.setAttribute('material', {
      shader: 'flat',
      src: M.tex.floorDots(),
      transparent: true,
      opacity: 0.9,
      side: 'double',
      repeat: '150 150'
    });
    loadingSpace.appendChild(dots);

    // Мягкое свечение у горизонта, чтобы пол не выглядел обрезанным
    const haze = document.createElement('a-ring');
    haze.setAttribute('radius-inner', '0.01');
    haze.setAttribute('radius-outer', '140');
    haze.setAttribute('rotation', '-90 0 0');
    haze.setAttribute('position', '0 -1.58 0');
    haze.setAttribute('material', 'shader: flat; color: #0B2540; transparent: true; opacity: 0.35; side: double');
    loadingSpace.appendChild(haze);

    State.sceneEl.appendChild(loadingSpace);
    return loadingSpace;
  };

  // Плавно растворяем «космический пол», когда панорама уже проявилась.
  if (!AFRAME.components['loading-space-fade']) {
    AFRAME.registerComponent('loading-space-fade', {
      schema: { dur: { type: 'number', default: 450 } },
      init() {
        this._start = M.now();
        this._items = [];
        const collect = function (obj) {
          if (!obj) return;
          if (obj.material) {
            this._items.push({
              mat: obj.material,
              opacity: typeof obj.material.opacity === 'number' ? obj.material.opacity : 1,
              transparent: !!obj.material.transparent
            });
            obj.material.transparent = true;
          }
          (obj.children || []).forEach(collect, this);
        };
        collect.call(this, this.el.object3D);
      },
      tick() {
        const p = M.clamp((M.now() - this._start) / Math.max(80, this.data.dur), 0, 1);
        const e = p * p;
        this._items.forEach(function (it) { it.mat.opacity = it.opacity * (1 - e); });
        if (p >= 1) {
          this.el.setAttribute('visible', 'false');
          this.el.removeAttribute('loading-space-fade');
        }
      },
      remove() {
        (this._items || []).forEach(function (it) {
          it.mat.opacity = it.opacity;
          it.mat.transparent = it.transparent;
          it.mat.needsUpdate = true;
        });
      }
    });
  }

  Scene.showLoadingSpace = function (on) {
    if (on) {
      Scene.buildLoadingSpace();
      if (loadingSpace) {
        loadingSpace.removeAttribute('loading-space-fade');
        loadingSpace.setAttribute('visible', 'true');
      }
    } else if (loadingSpace) {
      loadingSpace.setAttribute('visible', 'true');
      loadingSpace.setAttribute('loading-space-fade', { dur: 450 });
    }
  };

  // ── Размытие перехода в стиле Google Maps ────────────────────────────────
  Scene.setBlur = function (on) {
    document.body.classList.toggle('scene-transitioning', Boolean(on));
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
  Scene.renderRoom = function (roomId, opts) {
    opts = opts || {};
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
    try {
      window.dispatchEvent(new CustomEvent('museum-room-changed', { detail: { roomId: roomId } }));
    } catch (e) { /* ignore */ }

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

    const markers = [];
    (room.links || []).forEach(function (link, i) {
      markers.push(Scene.createMarker('link', link, roomId, i));
    });
    (room.exhibits || []).forEach(function (exhibit, i) {
      markers.push(Scene.createMarker('exhibit', exhibit, roomId, i));
    });

    // До окончания загрузки все элементы скрыты — потом покажем сверху вниз.
    markers.forEach(function (wrap) {
      wrap._reveal = 0;
      if (wrap.object3D) wrap.object3D.visible = false;
    });
    State.markers = markers;

    M.UI.updateProgress();
    M.UI.buildRoomsPanel();
    M.UI.applySettings();
    if (M.VR && M.VR.updateHUD) M.VR.updateHUD();

    const dbRoom = document.getElementById('debug-current-room');
    if (dbRoom) dbRoom.textContent = roomId;
    const dbSel = document.getElementById('debug-room-select');
    if (dbSel && dbSel.value !== roomId) dbSel.value = roomId;

    if (!opts.silent) Scene.revealMarkers();
    return true;
  };

  // Плавное появление всех маркеров сверху вниз
  // Y-координата для сортировки: сразу после renderRoom A-Frame ещё не
  // применил position к object3D (там 0,0,0), поэтому берём значение из
  // атрибута position, которое доступно синхронно.
  function markerY(wrap) {
    if (!wrap) return 0;
    const attr = wrap.getAttribute && wrap.getAttribute('position');
    if (attr && isFinite(attr.y)) return attr.y;
    if (wrap.components && wrap.components.position && wrap.components.position.data) {
      return wrap.components.position.data.y || 0;
    }
    return wrap.object3D ? (wrap.object3D.position.y || 0) : 0;
  }

  Scene.revealMarkers = function () {
    const markers = State.markers || [];
    if (!markers.length) return;
    const ordered = markers.slice().sort(function (a, b) {
      return markerY(b) - markerY(a);
    });
    const step = Math.min(68, 820 / Math.max(1, ordered.length));
    ordered.forEach(function (wrap, i) {
      if (!wrap.object3D) return;
      wrap._reveal = 0;
      wrap.object3D.visible = false;
      wrap.setAttribute('marker-reveal', {
        delay: Math.round(60 + i * step),
        duration: 420
      });
    });
  };

  // Полная загрузка зала: точки на полу → предзагрузка → плавный показ.
  Scene._loadToken = 0;
  Scene.enterRoom = async function (roomId, opts) {
    opts = opts || {};
    const room = window.CONFIG && CONFIG.rooms && CONFIG.rooms[roomId];
    if (!room) return false;
    const myToken = ++Scene._loadToken;

    State.loading = true;
    M.image.cancelPreload();
    if (State.cardOpen) M.UI.closeExhibit();

    const linksContainer = document.getElementById('links-container');
    const exhibitsContainer = document.getElementById('exhibits-container');
    if (linksContainer) linksContainer.setAttribute('visible', 'false');
    if (exhibitsContainer) exhibitsContainer.setAttribute('visible', 'false');
    if (State.skyEl) State.skyEl.setAttribute('visible', 'false');
    Scene.showLoadingSpace(true);
    Scene.setBlur(false);

    const p0 = opts.progressStart != null ? opts.progressStart : 45;
    const p1 = opts.progressEnd != null ? opts.progressEnd : 96;
    Scene.showLoading(p0, 'Загрузка зала «' + (room.name || roomId) + '»', { soft: !!opts.transition });

    await M.image.preloadRoom(room, function (fraction) {
      Scene.setLoading(
        p0 + (p1 - p0) * fraction,
        'Загрузка экспонатов: ' + Math.round(fraction * 100) + '%'
      );
    });
    if (myToken !== Scene._loadToken) return false;

    Scene.setLoading(p1, 'Готовим 3D-сцену');
    await Scene.setSky(room, { fade: false });
    if (myToken !== Scene._loadToken) return false;

    Scene.renderRoom(roomId, { silent: true });

    if (State.skyEl) {
      State.skyEl.setAttribute('visible', 'true');
      State.skyEl.setAttribute('sky-fade', { from: 0, to: 1, dur: 700 });
    }

    Scene.showLoadingSpace(false);
    State.loading = false;

    if (!opts.silentReveal) Scene.revealMarkers();
    return true;
  };


  // ── Переход между залами ─────────────────────────────────────────────────
  Scene.goToRoom = async function (targetId, linkPos, force) {
    if (!force && State.transitioning) return false;
    if (!targetId) return false;
    if (targetId === State.roomId && !force) return false;
    const next = window.CONFIG && CONFIG.rooms && CONFIG.rooms[targetId];
    if (!next) {
      if (M.UI) M.UI.toast('Зал «' + targetId + '» не найден в config.js', 'error');
      return false;
    }

    State.transitioning = true;
    State.loading = true;
    const token = ++State.transitionToken;

    if (State.cardOpen) M.UI.closeExhibit();
    M.sfx.play('open');
    Scene.setBlur(true);
    Scene.showLoading(28, 'Переход в зал «' + (next.name || targetId) + '»', { soft: true });
    if (State.isVRMode) await Scene.fadeTo(1, 220);
    await delay(300);
    if (token !== State.transitionToken) return false;

    const ok = await Scene.enterRoom(targetId, { transition: true });
    if (token !== State.transitionToken) return false;
    if (!ok) {
      Scene.setBlur(false);
      if (State.isVRMode) await Scene.fadeTo(0, 320);
      Scene.hideLoading();
      State.loading = false;
      State.transitioning = false;
      return false;
    }

    if (State.isVRMode) await Scene.fadeTo(0, 380);
    Scene.setBlur(false);
    Scene.hideLoading();
    State.loading = false;
    State.transitioning = false;

    if (M.VR && M.VR.showGuideIfNeeded) M.VR.showGuideIfNeeded();
    Scene.preloadNeighbors(targetId);
    return true;
  };

  // Принудительный переход (админка): сбрасывает зависшие переходы.
  Scene.forceRoom = function (roomId) {
    if (!roomId || !window.CONFIG || !CONFIG.rooms[roomId]) return Promise.resolve(false);
    if (roomId === State.roomId && !State.transitioning) {
      Scene.renderRoom(roomId);
      return Promise.resolve(true);
    }
    State.transitionToken++;
    State.transitioning = false;
    State.loading = false;
    return Scene.goToRoom(roomId, null, true);
  };

  // ── Предзагрузка ──────────────────────────────────────────────────────────
  // Только панорамы соседних залов: картинки экспонатов не тянем заранее,
  // иначе в памяти снова окажутся сотни мегабайт.
  Scene.preloadNeighbors = function (roomId) {
    const room = window.CONFIG && CONFIG.rooms && CONFIG.rooms[roomId];
    if (!room) return;
    const urls = [];
    (room.links || []).forEach(function (link) {
      const target = window.CONFIG.rooms[link.target];
      if (target && target.panorama && target.panorama !== room.panorama) urls.push(target.panorama);
    });
    urls.forEach(function (url, i) {
      setTimeout(function () { M.image.panoramaTexture(url); }, 1500 + i * 1400);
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
      if (State.loading || State.isVRMode || !State.camera || !canvas) return;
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
      const scope = State.cardOpen ? document.getElementById('exhibit-card3d') : document;
      $$('.clickable', scope || document).forEach(function (el) {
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
    // Вертикаль свайпа: в бандле A-Frame look-controls при touch вращает
    // только yaw (onTouchMove -> yawObject.rotation.y), поэтому наклон
    // panorамы на телефоне добавляем сами через внутренний pitchObject.
    let lastTouchY = 0;
    function applyTouchPitch(dy) {
      if (State.mode !== 'mobile' || State.isVRMode || !dy) return;
      const lc = State.cameraEl && State.cameraEl.components &&
                 State.cameraEl.components['look-controls'];
      if (!lc || !lc.pitchObject) return;
      // Та же конвенция, что и у мыши в look-controls: свайп вверх -> взгляд вверх
      lc.pitchObject.rotation.x -= dy * 0.004;
      lc.pitchObject.rotation.x = Math.max(-1.5, Math.min(1.5, lc.pitchObject.rotation.x));
    }

    canvas.addEventListener('touchstart', function (e) {
      if (State.isVRMode) return;
      const t = e.changedTouches[0];
      if (!t) return;
      touchStart = { x: t.clientX, y: t.clientY, time: M.now(), moved: false };
      lastTouchY = t.clientY;
    }, { passive: true });

    canvas.addEventListener('touchmove', function (e) {
      if (!touchStart) return;
      const t = e.changedTouches[0];
      if (!t) return;
      if (Math.abs(t.clientX - touchStart.x) > 10 || Math.abs(t.clientY - touchStart.y) > 10) {
        touchStart.moved = true;
        State.suppressClickUntil = M.now() + 380;
      }
      applyTouchPitch(t.clientY - lastTouchY);
      lastTouchY = t.clientY;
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
      const maxDpr = State.mode === 'mobile' ? 1.6 : 1.8;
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
          const maxDpr = State.mode === 'mobile' ? 1.6 : 1.8;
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
    Scene.buildLoadingSpace();
    const startId = startRoomId();
    const room = window.CONFIG.rooms[startId];

    Scene.setLoading(34, 'Загрузка зала «' + (room.name || startId) + '»');
    await Scene.enterRoom(startId, {
      progressStart: 36,
      progressEnd: 96,
      silentReveal: true
    });

    Scene.setLoading(100, 'Готово');
    setTimeout(Scene.hideLoading, 220);
    // Показ элементов начинаем, когда загрузочный экран уже растворяется.
    setTimeout(function () { Scene.revealMarkers(); }, 480);

    const tutMode = (State.settings && State.settings.tutorialMode) === 'always' ? 'always' : 'first';
    if (tutMode === 'always' || !State.tutorialNormalSeen) {
      setTimeout(function () {
        if (!State.isVRMode) M.UI.openTutorial(false);
      }, 1200);
    }

    setTimeout(function () { Scene.preloadNeighbors(startId); }, 2600);
    console.log('[Музей] Готово. Режим:', State.mode, '| Зал:', startId);
  };
})();
