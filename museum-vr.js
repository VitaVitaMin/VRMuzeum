/* =============================================================================
   museum-vr.js — VR: WebXR (если есть), Cardboard-стерео, взгляд, 3D-интерфейс
   ============================================================================= */
(function () {
  'use strict';

  const M = window.MuseumApp;
  if (!M) return;
  const State = M.State;
  const $ = M.$, $$ = M.$$;

  const VR = M.VR = {};
  const HUD = VR.el = {};
  let guideHideTimer = null;
  let xrSupport = null;
  let bindingDone = false;
  let cardToken = 0;
  let enterWithoutSensors = false;

  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function setRenderOrder(el, order) {
    const apply = function () {
      if (!el.object3D) return;
      el.object3D.renderOrder = order;
      el.object3D.traverse(function (o) { o.renderOrder = order; });
    };
    if (el.hasLoaded) apply();
    else el.addEventListener('loaded', apply);
    setTimeout(apply, 0);
  }

  function hudPlaneMaterial(extra) {
    return Object.assign({
      shader: 'flat',
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
      side: 'double'
    }, extra || {});
  }

  // ── Построение 3D-интерфейса внутри VR ───────────────────────────────────
  VR.buildHUD = function () {
    const hud = State.hudEl;
    if (!hud || hud.dataset.built === '1') return;
    hud.innerHTML = '';
    hud.setAttribute('visible', 'false');

    // Прицел
    const reticle = document.createElement('a-entity');
    reticle.setAttribute('position', '0 0 -1.2');
    const dot = document.createElement('a-circle');
    dot.setAttribute('radius', '0.0026');
    dot.setAttribute('material', hudPlaneMaterial({ color: '#FFFFFF', opacity: 0.55 }));
    const ring = document.createElement('a-ring');
    ring.setAttribute('radius-inner', '0.0058');
    ring.setAttribute('radius-outer', '0.007');
    ring.setAttribute('material', hudPlaneMaterial({ color: '#FFFFFF', opacity: 0.22 }));
    reticle.appendChild(dot);
    reticle.appendChild(ring);
    hud.appendChild(reticle);
    setRenderOrder(reticle, 40);

    // Информационная плашка зала
    const info = document.createElement('a-plane');
    info.setAttribute('width', '1.18');
    info.setAttribute('height', '0.295');
    info.setAttribute('position', '0 -0.44 -1.5');
    info.setAttribute('material', hudPlaneMaterial({ src: '' }));
    hud.appendChild(info);
    setRenderOrder(info, 10);

    // Кнопка выхода
    const exit = document.createElement('a-entity');
    exit.setAttribute('position', '0.64 -0.4 -1.35');
    const exitCircle = document.createElement('a-circle');
    exitCircle.classList.add('clickable');
    exitCircle.setAttribute('radius', '0.05');
    exitCircle.setAttribute('material', hudPlaneMaterial({ src: M.tex.icon('exit') }));
    exitCircle.setAttribute('gaze-interactable', {
      duration: State.settings.gaze, color: '#EF4444', size: 0.14
    });
    M.bindActivate(exitCircle, function () { VR.exit(); });
    const exitLabel = document.createElement('a-image');
    exitLabel.setAttribute('src', M.tex.label('Выход', 'neutral'));
    exitLabel.setAttribute('width', '0.36');
    exitLabel.setAttribute('height', '0.079');
    exitLabel.setAttribute('position', '0 -0.09 0');
    exitLabel.setAttribute('material', hudPlaneMaterial({ opacity: 0.95 }));
    exit.appendChild(exitCircle);
    exit.appendChild(exitLabel);
    hud.appendChild(exit);
    setRenderOrder(exit, 25);

    // Подсказка при входе в VR
    const guide = document.createElement('a-entity');
    guide.setAttribute('position', '0 0 -1.55');
    guide.setAttribute('visible', 'false');
    const guidePlane = document.createElement('a-plane');
    guidePlane.setAttribute('width', '1.5');
    guidePlane.setAttribute('height', '1.11');
    guidePlane.setAttribute('material', hudPlaneMaterial({ src: '' }));
    guide.appendChild(guidePlane);
    const guideBtn = document.createElement('a-plane');
    guideBtn.classList.add('clickable');
    guideBtn.setAttribute('width', '0.56');
    guideBtn.setAttribute('height', '0.14');
    guideBtn.setAttribute('position', '0 -0.42 0.03');
    guideBtn.setAttribute('material', hudPlaneMaterial({ opacity: 0 }));
    guideBtn.setAttribute('gaze-interactable', {
      duration: State.settings.gaze, color: '#22C55E', size: 0.19
    });
    M.bindActivate(guideBtn, function () { VR.hideGuide(); });
    guide.appendChild(guideBtn);
    hud.appendChild(guide);
    setRenderOrder(guide, 30);

    // Контейнер 3D-карточки экспоната
    const card = document.createElement('a-entity');
    card.setAttribute('position', '0 0 -1.75');
    card.setAttribute('visible', 'false');
    hud.appendChild(card);
    setRenderOrder(card, 20);

    HUD.reticle = reticle;
    HUD.info = info;
    HUD.exit = exit;
    HUD.guide = guide;
    HUD.guidePlane = guidePlane;
    HUD.guideBtn = guideBtn;
    HUD.card = card;

    hud.dataset.built = '1';
    VR.updateHUD();
  };

  // ── HUD ──────────────────────────────────────────────────────────────────
  function countProgress() {
    let total = 0, visited = 0;
    if (!window.CONFIG || !CONFIG.rooms) return { total: 0, visited: 0 };
    Object.keys(CONFIG.rooms).forEach(function (roomId) {
      (CONFIG.rooms[roomId].exhibits || []).forEach(function (ex) {
        total++;
        if (State.progress.visited[ex.id]) visited++;
      });
    });
    return { total: total, visited: visited };
  }

  VR.updateHUD = function () {
    if (!HUD.info) return;
    const room = State.room;
    if (!room) return;
    const p = countProgress();
    const texture = M.tex.hud(
      room.name || 'Зал музея',
      room.subtitle || '',
      'Осмотрено ' + p.visited + ' из ' + p.total + ' экспонатов'
    );
    HUD.info.setAttribute('material', 'src', texture);

    if (HUD.guidePlane && State.settings) {
      HUD.guidePlane.setAttribute('material', 'src', M.tex.guide(State.settings.gaze));
    }
  };

  function applyGazeToHudButtons() {
    [HUD.exit, HUD.guide].forEach(function (root) {
      if (!root) return;
      root.querySelectorAll('[gaze-interactable]').forEach(function (el) {
        if (el.components && el.components['gaze-interactable']) {
          el.setAttribute('gaze-interactable', 'duration', State.settings.gaze);
        }
      });
    });
  }

  VR.showHUD = function (visible) {
    if (!State.hudEl) return;
    State.hudEl.setAttribute('visible', visible ? 'true' : 'false');
    if (visible) {
      VR.updateHUD();
      applyGazeToHudButtons();
    }
  };

  // ── Подсказка ────────────────────────────────────────────────────────────
  VR.showGuideIfNeeded = function () {
    if (!State.isVRMode || State.vrGuideShown || State.cardOpen) return;
    VR.showGuide();
  };

  VR.showGuide = function () {
    if (!HUD.guide) return;
    State.vrGuideShown = true;
    HUD.guidePlane.setAttribute('material', 'src', M.tex.guide(State.settings.gaze));
    HUD.guide.setAttribute('visible', 'true');
    // Пока открыта инструкция, не показываем нижнюю плашку и кнопку выхода
    if (HUD.info) HUD.info.setAttribute('visible', 'false');
    if (HUD.exit) HUD.exit.setAttribute('visible', 'false');
    clearTimeout(guideHideTimer);
    guideHideTimer = setTimeout(function () { VR.hideGuide(); }, 22000);
  };

  VR.hideGuide = function () {
    clearTimeout(guideHideTimer);
    if (HUD.guide) HUD.guide.setAttribute('visible', 'false');
    if (!State.cardOpen) {
      if (HUD.info) HUD.info.setAttribute('visible', 'true');
      if (HUD.exit) HUD.exit.setAttribute('visible', 'true');
    }
  };

  // ── 3D-карточка ──────────────────────────────────────────────────────────
  function cardButton(kind, x, y, onClick) {
    const btn = document.createElement('a-circle');
    btn.classList.add('clickable');
    btn.setAttribute('radius', '0.046');
    btn.setAttribute('position', x + ' ' + y + ' 0.035');
    btn.setAttribute('material', hudPlaneMaterial({ src: M.tex.icon(kind) }));
    btn.setAttribute('gaze-interactable', {
      duration: State.settings.gaze,
      color: kind === 'close' ? '#EF4444' : '#38BDF8',
      size: 0.14
    });
    M.bindActivate(btn, onClick);
    setRenderOrder(btn, 26);
    return btn;
  }

  VR.openCard = async function (exhibit, index, total) {
    if (!State.isVRMode || !HUD.card) return;
    const token = ++cardToken;
    State.cardOpen = true;
    State.cardExhibitId = exhibit.id;
    State.cardIndex = index;
    State.cardRoomId = State.roomId;

    VR.hideGuide();
    if (HUD.info) HUD.info.setAttribute('visible', 'false');
    if (HUD.exit) HUD.exit.setAttribute('visible', 'false');

    const eC = document.getElementById('exhibits-container');
    const lC = document.getElementById('links-container');
    if (eC) eC.setAttribute('visible', 'false');
    if (lC) lC.setAttribute('visible', 'false');

    // Старую карточку убираем сразу, чтобы не показывать чужой экспонат
    HUD.card.setAttribute('visible', 'false');
    M.tex.disposeTree(HUD.card);
    HUD.card.innerHTML = '';

    // Ждём картинку, чтобы карточка сразу была красивой
    let image = exhibit.image ? M.image.get(exhibit.image) : null;
    if (exhibit.image && !image) {
      image = await M.image.load(exhibit.image, 2000);
    }
    if (token !== cardToken || !State.cardOpen || State.cardExhibitId !== exhibit.id || !State.isVRMode) return;

    const src = M.tex.card(exhibit, image, index, total);

    const plane = document.createElement('a-plane');
    plane.setAttribute('width', '1.72');
    plane.setAttribute('height', '1.3');
    plane.setAttribute('material', hudPlaneMaterial({ src: src, opacity: 1 }));
    HUD.card.appendChild(plane);
    setRenderOrder(plane, 20);

    HUD.card.appendChild(cardButton('prev', -0.74, -0.58, function () { M.UI.nextExhibit(-1); }));
    HUD.card.appendChild(cardButton('next', 0.74, -0.58, function () { M.UI.nextExhibit(1); }));
    HUD.card.appendChild(cardButton('close', 0.79, 0.56, function () { M.UI.closeExhibit(); }));

    HUD.card.setAttribute('visible', 'true');
    M.sfx.play('open');
  };

  VR.closeCard = function () {
    if (!HUD.card) return;
    cardToken++;
    HUD.card.setAttribute('visible', 'false');
    M.tex.disposeTree(HUD.card);
    HUD.card.innerHTML = '';
    if (HUD.info) HUD.info.setAttribute('visible', 'true');
    if (HUD.exit) HUD.exit.setAttribute('visible', 'true');
    const eC = document.getElementById('exhibits-container');
    const lC = document.getElementById('links-container');
    if (eC) eC.setAttribute('visible', 'true');
    if (lC) lC.setAttribute('visible', 'true');
  };

  // ── Камера и курсоры ─────────────────────────────────────────────────────
  function configureCameraVR() {
    if (!State.cameraEl) return;
    const lcComponent = State.cameraEl.components['look-controls'];
    const hasGyro = Boolean(lcComponent && lcComponent.magicWindowControls && State.sensorGranted);
    if (State.mode === 'mobile' && hasGyro) {
      State.cameraEl.setAttribute('look-controls', {
        enabled: true,
        touchEnabled: false,
        mouseEnabled: false,
        magicWindowTrackingEnabled: true,
        reverseTouchDrag: false
      });
      const lc = State.cameraEl.components['look-controls'];
      if (lc && lc.magicWindowControls) lc.magicWindowControls.enabled = true;
    } else {
      // ПК или VR без доступа к датчикам: оставляем мышь/свайп,
      // чтобы стереорежим оставался управляемым.
      State.cameraEl.setAttribute('look-controls', {
        enabled: true,
        touchEnabled: true,
        mouseEnabled: true,
        magicWindowTrackingEnabled: false,
        reverseTouchDrag: false,
        reverseMouseDrag: false
      });
    }
  }

  function enableGaze(on) {
    const vrCursor = document.getElementById('vr-cursor');
    const mouseCursor = document.getElementById('mouse-cursor');
    if (vrCursor) {
      vrCursor.setAttribute('raycaster', 'enabled', on ? true : false);
      vrCursor.setAttribute('visible', on ? 'true' : 'false');
    }
    if (mouseCursor) {
      mouseCursor.setAttribute('raycaster', 'enabled', on ? false : true);
    }
  }

  function resetGazeComponents() {
    $$('[gaze-interactable]').forEach(function (el) {
      const c = el.components && el.components['gaze-interactable'];
      if (c && c._reset) c._reset(true);
    });
  }

  // ── Стереорендер для Cardboard ───────────────────────────────────────────
  VR.installStereo = function () {
    const sceneEl = State.sceneEl;
    const renderer = sceneEl && sceneEl.renderer;
    if (!renderer || renderer.__museumStereo) {
      if (renderer && renderer.__museumStereo) State.stereoPatched = true;
      return;
    }

    const orig = renderer.render.bind(renderer);
    const size = new THREE.Vector2();
    const baseProj = new THREE.Matrix4();
    const baseProjInv = new THREE.Matrix4();
    const basePos = new THREE.Vector3();

    renderer.render = function (sceneObj, camera) {
      if (!State.stereo || !camera || !camera.isPerspectiveCamera ||
          (renderer.xr && renderer.xr.isPresenting)) {
        return orig(sceneObj, camera);
      }

      renderer.getSize(size);
      const W = Math.floor(size.x);
      const H = Math.floor(size.y);
      if (W < 4 || H < 4) return orig(sceneObj, camera);

      const half = Math.floor(W / 2);
      const cfg = (window.CONFIG && window.CONFIG.settings) || {};
      const sep = cfg.eyeSeparation || 0.063;

      baseProj.copy(camera.projectionMatrix);
      baseProjInv.copy(camera.projectionMatrixInverse);
      basePos.copy(camera.position);
      const baseAspect = camera.aspect;

      try {
        // Каждый глаз получает половину кадра — корректируем aspect
        camera.aspect = (W / 2) / H;
        camera.updateProjectionMatrix();

        renderer.setScissorTest(true);
        for (let e = 0; e < 2; e++) {
          const offset = (e === 0 ? -1 : 1) * (sep / 2);
          const x = e * half;
          // Смещаем камеру в её локальной системе: render() сам пересчитает
          // matrixWorld из позиции, поэтому правка matrixWorld не сработала бы.
          camera.position.x = basePos.x + offset;
          renderer.setViewport(x, 0, half, H);
          renderer.setScissor(x, 0, half, H);
          orig(sceneObj, camera);
        }
      } finally {
        // Возвращаем камеру и вьюпорт в исходное состояние
        camera.position.copy(basePos);
        camera.aspect = baseAspect;
        camera.projectionMatrix.copy(baseProj);
        camera.projectionMatrixInverse.copy(baseProjInv);
        camera.updateMatrixWorld(true);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, W, H);
      }
    };

    renderer.__museumStereo = true;
    State.stereoPatched = true;
  };

  // ── Полноэкранный режим и ориентация ─────────────────────────────────────
  function requestFullscreen() {
    const el = document.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fn) return;
    try {
      const p = fn.call(el, { navigationUI: 'hide' });
      if (p && p.catch) p.catch(function () { /* браузер может запретить */ });
    } catch (e) { /* ignore */ }
  }

  function exitFullscreen() {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) return;
    const fn = document.exitFullscreen || document.webkitExitFullscreen;
    if (!fn) return;
    try {
      const p = fn.call(document);
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* ignore */ }
  }

  function lockOrientation() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        const p = screen.orientation.lock('landscape');
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) { /* iOS не поддерживает */ }
  }

  function unlockOrientation() {
    try {
      if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    } catch (e) { /* ignore */ }
  }

  function updateExitButton() {
    const btn = document.getElementById('vr-exit-btn');
    if (!btn) return;
    const fullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    btn.style.display = (State.isVRMode && !fullscreen) ? 'inline-flex' : 'none';
  }

  // ── Вход/выход ───────────────────────────────────────────────────────────
  VR.checkXR = async function () {
    if (xrSupport !== null) return xrSupport;
    try {
      if (navigator.xr && navigator.xr.isSessionSupported) {
        xrSupport = await navigator.xr.isSessionSupported('immersive-vr');
      } else {
        xrSupport = false;
      }
    } catch (e) {
      xrSupport = false;
    }
    return xrSupport;
  };

  VR.requestSensors = async function (statusEl) {
    function status(text, type) {
      if (!statusEl) return;
      statusEl.style.display = 'block';
      statusEl.textContent = text;
      statusEl.dataset.type = type || 'info';
    }

    let granted = true;
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      status('Запрос доступа к датчикам положения…', 'info');
      try {
        const result = await DeviceOrientationEvent.requestPermission();
        granted = result === 'granted';
      } catch (e) {
        granted = false;
      }
    }

    if (granted && typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent.requestPermission === 'function') {
      try { await DeviceMotionEvent.requestPermission(); } catch (e) { /* не критично */ }
    }

    if (!granted) {
      status('Доступ к датчикам отклонён. Разрешите «Движение и ориентацию» в настройках браузера и попробуйте снова.', 'error');
    } else if (statusEl) {
      statusEl.style.display = 'none';
    }
    return granted;
  };

  function setVRState(on) {
    State.isVRMode = on;
    window.isVRMode = on;
    document.body.classList.toggle('is-vr', on);
    if (on) {
      M.UI.closePanels();
      if (State.cardOpen) M.UI.closeExhibit();
      document.body.classList.remove('is-card-open');
      const vrBtn = document.getElementById('custom-vr-btn');
      if (vrBtn) vrBtn.style.display = 'none';
      const badge = document.getElementById('device-mode-badge');
      if (badge) badge.textContent = '👓 VR · управление взглядом';
    } else {
      const vrBtn = document.getElementById('custom-vr-btn');
      if (vrBtn) vrBtn.style.display = State.mode === 'mobile' ? 'inline-flex' : 'none';
      const badge = document.getElementById('device-mode-badge');
      if (badge) badge.textContent = State.mode === 'mobile' ? '📱 Мобильный · свайп' : '🖥 ПК · мышь';
    }
    updateExitButton();
  }

  VR.enterStereo = function () {
    if (State.stereo || State.isVRMode) return;
    State.stereo = true;
    setVRState(true);
    configureCameraVR();
    enableGaze(true);
    VR.installStereo();
    VR.showHUD(true);
    VR.showGuideIfNeeded();
    requestFullscreen();
    lockOrientation();
    // На iOS разрешение уже получено в обработчике кнопки
    if (State.mode === 'mobile') {
      try { State.sceneEl.emit('deviceorientationpermissiongranted'); } catch (e) { /* ignore */ }
    }
    M.sfx.play('enter');
    M.UI.dismissHints();
    updateExitButton();
  };

  VR.enter = async function () {
    if (State.isVRMode || State.transitioning) return;
    VR.hideModal();
    if (State.cardOpen) M.UI.closeExhibit();

    const xrOk = await VR.checkXR();
    if (xrOk) {
      try {
        // Слушатель ставим до enterVR(), чтобы не пропустить синхронное событие
        const entered = new Promise(function (resolve) {
          let done = false;
          const onEnter = function () { if (done) return; done = true; resolve(true); };
          State.sceneEl.addEventListener('enter-vr', onEnter, { once: true });
          setTimeout(function () { if (!done) { done = true; resolve(false); } }, 1800);
        });
        const enterPromise = State.sceneEl.enterVR();
        if (enterPromise && enterPromise.catch) enterPromise.catch(function () {});
        if (await entered) return;
      } catch (e) {
        console.warn('[Музей] WebXR не запустился, включаем Cardboard-стерео:', e);
      }
    }

    if (!State.isVRMode) VR.enterStereo();
  };

  VR.exit = function () {
    if (State.xr && State.sceneEl && State.sceneEl.is('vr-mode')) {
      try { State.sceneEl.exitVR(); } catch (e) { /* ignore */ }
      return;
    }
    VR.teardown();
  };

  VR.teardown = function () {
    const wasXR = State.xr;
    if (!State.isVRMode && !State.stereo && !wasXR) return;

    if (State.cardOpen) {
      // Закрываем 3D-карточку, пока State.isVRMode ещё true
      M.UI.closeExhibit();
    }
    VR.hideGuide();
    State.vrGuideShown = false;
    VR.closeCard();
    VR.showHUD(false);
    resetGazeComponents();

    State.stereo = false;
    State.xr = false;
    setVRState(false);

    if (State.cameraEl && M.Scene && M.Scene.setupCameraNormal) M.Scene.setupCameraNormal();
    enableGaze(false);

    // Сброс вьюпорта после стерео
    try {
      if (State.sceneEl && State.sceneEl.renderer) {
        const renderer = State.sceneEl.renderer;
        const size = new THREE.Vector2();
        renderer.getSize(size);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, size.x, size.y);
      }
    } catch (e) { /* ignore */ }

    State.hadFullscreen = false;
    exitFullscreen();
    unlockOrientation();
    updateExitButton();

    if (wasXR && State.sceneEl && State.sceneEl.is('vr-mode')) {
      try { State.sceneEl.exitVR(); } catch (e) { /* ignore */ }
    }
    M.sfx.play('close');
  };

  // ── События WebXR ────────────────────────────────────────────────────────
  function onEnterXR() {
    if (State.stereo || State.isVRMode) return;
    State.xr = true;
    setVRState(true);
    enableGaze(true);
    VR.showHUD(true);
    VR.showGuideIfNeeded();
    M.sfx.play('enter');
    M.UI.dismissHints();
  }

  function onExitXR() {
    if (!State.xr) return;
    VR.teardown();
  }

  // ── Модальное окно VR ────────────────────────────────────────────────────
  VR.openModal = function () {
    const modal = document.getElementById('vr-modal');
    if (!modal) return;
    enterWithoutSensors = false;
    const start = document.getElementById('vr-start-btn');
    if (start) {
      start.textContent = xrSupport === false ? 'Войти в VR (Cardboard)' : 'Войти в VR';
      start.disabled = false;
    }
    const status = document.getElementById('vr-permission-status');
    if (status) { status.style.display = 'none'; status.textContent = ''; }
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    M.sfx.play('open');
  };

  VR.hideModal = function () {
    const modal = document.getElementById('vr-modal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
  };

  // ── Инициализация ────────────────────────────────────────────────────────
  VR.setup = function () {
    if (bindingDone) return;
    bindingDone = true;

    VR.buildHUD();

    const vrBtn = document.getElementById('custom-vr-btn');
    const modal = document.getElementById('vr-modal');
    const startBtn = document.getElementById('vr-start-btn');
    const cancelBtn = document.getElementById('vr-cancel-btn');
    const statusEl = document.getElementById('vr-permission-status');
    const exitBtn = document.getElementById('vr-exit-btn');

    if (vrBtn) vrBtn.addEventListener('click', VR.openModal);
    if (cancelBtn) cancelBtn.addEventListener('click', VR.hideModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) VR.hideModal();
      });
    }

    if (startBtn) {
      startBtn.addEventListener('click', async function () {
        if (startBtn.disabled) return;

        if (!enterWithoutSensors) {
          startBtn.disabled = true;
          let granted = false;
          try {
            granted = await VR.requestSensors(statusEl);
          } finally {
            startBtn.disabled = false;
          }
          if (!granted) {
            // Не блокируем VR полностью: датчики могут быть запрещены,
            // но стереорежим и управление взглядом мышью/свайпом остаются.
            State.sensorGranted = false;
            enterWithoutSensors = true;
            startBtn.textContent = 'Войти без датчиков';
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.dataset.type = 'error';
              statusEl.textContent = 'Датчики недоступны. Можно войти в стереорежим и осматриваться свайпом или мышью, а на объекты смотреть через прицел. Нажмите «Войти без датчиков».';
            }
            return;
          }
          State.sensorGranted = true;
        }

        VR.hideModal();
        await VR.enter();
      });
    }

    if (exitBtn) exitBtn.addEventListener('click', VR.exit);

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      const openModal = document.getElementById('vr-modal');
      if (openModal && openModal.style.display !== 'none' && openModal.getAttribute('aria-hidden') === 'false') {
        VR.hideModal();
      }
    });

    if (State.sceneEl) {
      State.sceneEl.addEventListener('enter-vr', onEnterXR);
      State.sceneEl.addEventListener('exit-vr', onExitXR);
    }

    const onFullscreenChange = function () {
      if (!State.stereo) { updateExitButton(); return; }
      const fullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (fullscreen) {
        State.hadFullscreen = true;
        updateExitButton();
      } else if (State.hadFullscreen) {
        State.hadFullscreen = false;
        VR.teardown();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    // Подсказка о поддержке
    VR.checkXR().then(function (supported) {
      const note = document.getElementById('vr-support-note');
      if (note && !supported) {
        note.textContent = 'WebXR недоступен — включится стереорежим Cardboard. Управление взглядом работает через гироскоп.';
      }
      const start = document.getElementById('vr-start-btn');
      if (start && !supported) start.textContent = 'Войти в VR (Cardboard)';
    });

    updateExitButton();
  };

  VR.isStereo = function () { return State.stereo; };
})();
