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
  let cardTexture = null;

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
    // Тот же отклик, что и у кнопок карточки
    exitCircle.addEventListener('mouseenter', function () {
      exitCircle.setAttribute('animation__hov', {
        property: 'scale', from: '1 1 1', to: '1.22 1.22 1.22', dur: 110, easing: 'easeOutQuad'
      });
    });
    exitCircle.addEventListener('mouseleave', function () {
      exitCircle.setAttribute('animation__hov', {
        property: 'scale', from: '1.22 1.22 1.22', to: '1 1 1', dur: 150, easing: 'easeOutQuad'
      });
    });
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
    const guideBtnNext = document.createElement('a-plane');
    guideBtnNext.classList.add('clickable');
    guideBtnNext.setAttribute('width', '0.78');
    guideBtnNext.setAttribute('height', '0.17');
    guideBtnNext.setAttribute('position', '0 -0.4 0.03');
    guideBtnNext.setAttribute('material', hudPlaneMaterial({ opacity: 0 }));
    guideBtnNext.setAttribute('gaze-interactable', {
      duration: State.settings.gaze, color: '#38BDF8', size: 0.24
    });
    guideBtnNext.setAttribute('visible', 'false');
    guideBtnNext.addEventListener('mouseenter', function () {
      guideBtnNext.setAttribute('animation__hov', {
        property: 'scale', from: '1 1 1', to: '1.06 1.06 1.06', dur: 110, easing: 'easeOutQuad'
      });
    });
    guideBtnNext.addEventListener('mouseleave', function () {
      guideBtnNext.setAttribute('animation__hov', {
        property: 'scale', from: '1.06 1.06 1.06', to: '1 1 1', dur: 150, easing: 'easeOutQuad'
      });
    });
    M.bindActivate(guideBtnNext, VR.vrTutorialNext);
    guide.appendChild(guideBtnNext);

    // «Пропустить обучение» — небольшой ✕ в правом верхнем углу панели
    const guideBtnSkip = document.createElement('a-circle');
    guideBtnSkip.classList.add('clickable');
    guideBtnSkip.setAttribute('radius', '0.045');
    guideBtnSkip.setAttribute('position', '0.615 0.46 0.03');
    guideBtnSkip.setAttribute('material', hudPlaneMaterial({ src: M.tex.icon('close'), opacity: 0.9 }));
    guideBtnSkip.setAttribute('gaze-interactable', {
      duration: State.settings.gaze, color: '#EF4444', size: 0.17
    });
    guideBtnSkip.setAttribute('visible', 'false');
    guideBtnSkip.addEventListener('mouseenter', function () {
      guideBtnSkip.setAttribute('animation__hov', {
        property: 'scale', from: '1 1 1', to: '1.22 1.22 1.22', dur: 110, easing: 'easeOutQuad'
      });
    });
    guideBtnSkip.addEventListener('mouseleave', function () {
      guideBtnSkip.setAttribute('animation__hov', {
        property: 'scale', from: '1.22 1.22 1.22', to: '1 1 1', dur: 150, easing: 'easeOutQuad'
      });
    });
    M.bindActivate(guideBtnSkip, VR.skipVRTutorial);
    guide.appendChild(guideBtnSkip);
    hud.appendChild(guide);
    setRenderOrder(guide, 30);

    // Контейнер 3D-карточки: живёт в МИРОВОМ пространстве (корень сцены),
    // появляется рядом с маркером экспоната, а не приклеена к камере.
    let card = document.getElementById('exhibit-card3d');
    if (!card) {
      card = document.createElement('a-entity');
      card.id = 'exhibit-card3d';
      // В корень сцены — мировое пространство, не камера
      (State.sceneEl && State.sceneEl.appendChild) ? State.sceneEl.appendChild(card) : hud.appendChild(card);
    } else if (card.parentNode !== State.sceneEl && State.sceneEl && State.sceneEl.appendChild) {
      // Карточка могла остаться внутри камеры — выносим в мир
      State.sceneEl.appendChild(card);
    }
    if (card.innerHTML !== '') card.innerHTML = '';
    card.setAttribute('billboard', '');
    card.setAttribute('visible', 'false');
    setRenderOrder(card, 20);

    HUD.reticle = reticle;
    HUD.info = info;
    HUD.exit = exit;
    HUD.guide = guide;
    HUD.guidePlane = guidePlane;
    HUD.guideBtnNext = guideBtnNext;
    HUD.guideBtnSkip = guideBtnSkip;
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
    // Элементы, закреплённые в мире (режим VR), переключаем отдельно
    worldHudEls().forEach(function (el) {
      if (el.__worldFixed) el.setAttribute('visible', visible ? 'true' : 'false');
    });
    if (visible) {
      VR.updateHUD();
      applyGazeToHudButtons();
    }
  };

  // ── HUD в мировом пространстве (VR) ───────────────────────────────────────
  // В VR все элементы интерфейса (плашка зала, кнопка выхода, подсказка,
  // карточки) стоят в пространстве и НЕ следуют за взглядом — так и
  // должно быть в VR: взгляд нужен для осмотра зала. Закреплён за
  // взглядом остаётся только прицел. При входе в VR элементы переносятся
  // из камеры в корень сцены (перед пользователем, чуть ниже уровня глаз),
  // при выходе — обратно к камере.
  function worldHudEls() {
    return [HUD.info, HUD.exit, HUD.guide];
  }

  VR.fixHudInWorld = function () {
    if (!State.camera || !State.sceneEl) return;
    var cam = State.camera;
    var cp = new THREE.Vector3();
    cam.getWorldPosition(cp);
    var q = new THREE.Quaternion();
    if (cam.getWorldQuaternion) cam.getWorldQuaternion(q);
    // Полная линия взгляда (с наклоном головы), не «по горизонтали»:
    // на телефоне в VR взгляд почти всегда чуть вниз, и панели,
    // закреплённые горизонтально, уезжают за пределы кадра.
    var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    if (fwd.lengthSq() < 0.5) fwd.set(0, 0, -1);
    fwd.normalize();
    var right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    right.y = 0;
    if (right.lengthSq() < 0.5) right.set(0, 0, 1);
    right.normalize();

    var root = (State.sceneEl && State.sceneEl.appendChild) ? State.sceneEl : null;
    if (!root) return;
    var places = hudPlaceDefs(cp, fwd, right);
    places.forEach(function (p) {
      var el = p.el;
      if (!el || el.__worldFixed) return;
      var cur = el.getAttribute('position');
      el.__vrHome = {
        pos: cur ? cur.clone() : new THREE.Vector3(0, 0, 0),
        parent: el.parentNode
      };
      p.pos.y += p.dy;
      el.parentNode.removeChild(el);
      root.appendChild(el);
      el.setAttribute('position', p.pos);
      // Смотрит на пользователя, но не следует за поворотами его головы
      el.setAttribute('billboard', '');
      el.__worldFixed = true;
    });
    // Гироскоп задал реальную ориентацию чуть позже входа —
    // переанкорируем уже закреплённые элементы к актуальному взгляду.
    setTimeout(function () {
      if (State.isVRMode || State.stereo) VR.reanchorHudInWorld();
    }, 450);
  };

  // Общие определения мест HUD: на линии взгляда, небольшой сдвиг вниз.
  function hudPlaceDefs(cp, fwd, right) {
    return [
      { el: HUD.info,  pos: cp.clone().add(fwd.clone().multiplyScalar(1.5)),  dy: -0.16 },
      { el: HUD.exit,  pos: cp.clone().add(fwd.clone().multiplyScalar(1.35)).add(right.clone().multiplyScalar(0.64)), dy: -0.12 },
      { el: HUD.guide, pos: cp.clone().add(fwd.clone().multiplyScalar(1.55)), dy: 0 }
    ];
  }

  VR.reanchorHudInWorld = function () {
    if (!State.camera) return;
    var cam = State.camera;
    var cp = new THREE.Vector3();
    cam.getWorldPosition(cp);
    var q = new THREE.Quaternion();
    if (cam.getWorldQuaternion) cam.getWorldQuaternion(q);
    var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    if (fwd.lengthSq() < 0.5) fwd.set(0, 0, -1);
    fwd.normalize();
    var right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    right.y = 0;
    if (right.lengthSq() < 0.5) right.set(0, 0, 1);
    right.normalize();
    hudPlaceDefs(cp, fwd, right).forEach(function (p) {
      var el = p.el;
      if (!el || !el.__worldFixed) return;
      p.pos.y += p.dy;
      el.setAttribute('position', p.pos);
    });
  };

  VR.restoreHudToCamera = function () {
    worldHudEls().forEach(function (el) {
      if (!el || !el.__worldFixed) return;
      var home = el.__vrHome || { pos: new THREE.Vector3(0, 0, 0), parent: State.hudEl };
      if (home.parent && home.parent.appendChild) {
        home.parent.appendChild(el);
      } else if (State.hudEl && State.hudEl.appendChild) {
        State.hudEl.appendChild(el);
      }
      el.removeAttribute('billboard');
      el.setAttribute('position', home.pos);
      delete el.__worldFixed;
      delete el.__vrHome;
    });
  };

  // ── VR-обучение (по страницам, в мировом пространстве) ─────────────────
  let vrTutorialPage = 0;
  const VR_TUTORIAL_PAGES = 3;

  function renderVRTutorialPage() {
    if (!HUD.guide || !HUD.guidePlane) return;
    HUD.guidePlane.setAttribute('material', 'src', M.tex.vrTutorial(vrTutorialPage, State.settings.gaze));
    HUD.guide.setAttribute('visible', 'true');
    // Кнопки навигации поверх панели (закреплены за ней, а не за взглядом)
    if (HUD.guideBtnNext) HUD.guideBtnNext.setAttribute('visible', 'true');
    if (HUD.guideBtnSkip) HUD.guideBtnSkip.setAttribute('visible', 'true');
    // Пока открыто обучение, нижнюю плашку и кнопку выхода прячем
    if (HUD.info) HUD.info.setAttribute('visible', 'false');
    if (HUD.exit) HUD.exit.setAttribute('visible', 'false');
  }

  VR.vrTutorialNext = function () {
    if (!State.isVRMode) return;
    if (vrTutorialPage < VR_TUTORIAL_PAGES - 1) {
      vrTutorialPage++;
      renderVRTutorialPage();
      M.sfx.play('tap');
    } else {
      VR.finishVRTutorial(true);
    }
  };

  VR.skipVRTutorial = function () {
    VR.finishVRTutorial(true);
  };

  VR.finishVRTutorial = function (markSeen) {
    if (markSeen) {
      State.tutorialVrSeen = true;
      M.storage.setTutorialVrSeen(true);
    }
    VR.hideGuide();
    M.sfx.play('close');
  };

  // Показывает VR-обучение при входе в VR, если режим «всегда» или VR ещё
  // не проходило обучение. Сессионный флаг vrGuideShown: внутри VR-сессии
  // (переходы между залами) обучение не показывается повторно.
  VR.showGuideIfNeeded = function () {
    if (!State.isVRMode || State.vrGuideShown || State.cardOpen) return;
    const always = State.settings && State.settings.tutorialMode === 'always';
    if (!always && State.tutorialVrSeen) return;
    State.vrGuideShown = true;
    vrTutorialPage = 0;
    renderVRTutorialPage();
  };

  VR.showGuide = function () {
    vrTutorialPage = 0;
    renderVRTutorialPage();
  };

  VR.hideGuide = function () {
    clearTimeout(guideHideTimer);
    vrTutorialPage = 0;
    if (HUD.guide) HUD.guide.setAttribute('visible', 'false');
    if (HUD.guideBtnNext) HUD.guideBtnNext.setAttribute('visible', 'false');
    if (HUD.guideBtnSkip) HUD.guideBtnSkip.setAttribute('visible', 'false');
    if (!State.cardOpen) {
      if (HUD.info) HUD.info.setAttribute('visible', 'true');
      if (HUD.exit) HUD.exit.setAttribute('visible', 'true');
    }
  };

  // ── 3D-карточка ──────────────────────────────────────────────────────────
  // Одна кнопка (закрытие) + видимый отклик наведение/нажатие — простая
  // и удобная для взгляда в VR.
  function cardButton(kind, x, y, onClick, radius) {
    const r = radius || 0.07;
    const btn = document.createElement('a-circle');
    btn.classList.add('clickable');
    btn.setAttribute('radius', r.toFixed(3));
    btn.setAttribute('position', x.toFixed(3) + ' ' + y.toFixed(3) + ' 0.045');
    btn.setAttribute('material', hudPlaneMaterial({ src: M.tex.icon(kind), opacity: 0.95 }));
    // Кольцо взгляда чуть крупнее кнопки — легче «поймать» взглядом
    btn.setAttribute('gaze-interactable', {
      duration: State.settings.gaze,
      color: kind === 'close' ? '#EF4444' : '#38BDF8',
      size: (r * 3.6).toFixed(3)
    });
    // Визуальный отклик: наведение (в т.ч. взглядом) — кнопка увеличивается
    btn.addEventListener('mouseenter', function () {
      btn.setAttribute('animation__hov', {
        property: 'scale', from: '1 1 1', to: '1.22 1.22 1.22', dur: 110, easing: 'easeOutQuad'
      });
    });
    btn.addEventListener('mouseleave', function () {
      btn.setAttribute('animation__hov', {
        property: 'scale', from: '1.22 1.22 1.22', to: '1 1 1', dur: 150, easing: 'easeOutQuad'
      });
    });
    M.bindActivate(btn, function () {
      // Отклик на нажатие
      btn.setAttribute('animation__pop', {
        property: 'scale', from: '0.82 0.82 0.82', to: '1 1 1', dur: 180, easing: 'easeOutBack'
      });
      onClick();
    });
    setRenderOrder(btn, 26);
    return btn;
  }

  // Полностью убираем карточку и освобождаем только её текстуру
  // (иконки кнопок — общие и остаются в кэше).
  function releaseCard() {
    cardToken++;
    if (HUD.card) {
      HUD.card.setAttribute('visible', 'false');
      HUD.card.innerHTML = '';
    }
    if (cardTexture) {
      try { cardTexture.dispose(); } catch (e) { /* ignore */ }
      cardTexture = null;
    }
  }

  VR.openCard = async function (exhibit, index, total) {
    if (!HUD.card) return;
    // Если открыта другая карточка — сразу закрываем её.
    releaseCard();
    const token = cardToken;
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

    // Картинка уже уменьшена и лежит в кэше после предзагрузки зала.
    let image = exhibit.image ? M.image.get(exhibit.image) : null;
    if (exhibit.image && !image) {
      image = await M.image.load(exhibit.image, 4000);
    }
    if (token !== cardToken || !State.cardOpen || State.cardExhibitId !== exhibit.id) return;

    const aspect = Math.max(0.42, window.innerWidth / Math.max(1, window.innerHeight));
    const portrait = aspect < 0.8;
    const canvas = M.tex.cardCanvas(exhibit, image, index, total, portrait);
    let texture = null;
    try {
      texture = new THREE.CanvasTexture(canvas);
      if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
    } catch (e) { texture = null; }
    cardTexture = texture;

    // ── Позиция: в мировом пространстве, рядом с маркером экспоната, ──
    // а не приклеена к камере. Карточка всегда смотрит на камеру (billboard).
    const cam = State.camera;
    const fov = (cam && cam.fov) || 80;
    const camPos = new THREE.Vector3();
    cam.getWorldPosition(camPos);

    let anchor = null;
    const markerWraps = document.querySelectorAll('#exhibits-container [data-marker-id="' + exhibit.id + '"]');
    for (let i = 0; i < markerWraps.length && !anchor; i++) {
      const attr = markerWraps[i].getAttribute('position');
      if (attr && isFinite(attr.x) && isFinite(attr.y) && isFinite(attr.z)) {
        anchor = new THREE.Vector3(attr.x, attr.y, attr.z);
      }
    }
    if (!anchor) {
      // Маркер ещё не отрисован — ставим перед камерой
      const fwd = new THREE.Vector3(0, 0, -1);
      if (cam.quaternion) fwd.applyQuaternion(cam.quaternion);
      anchor = camPos.clone().add(fwd.multiplyScalar(3.2));
    }

    // Карточка между маркером и камерой (не закрывает маркер полностью)
    const toCam = camPos.clone().sub(anchor);
    let cardPos;
    if (toCam.lengthSq() < 0.02) {
      // Маркер и камера в одной точке — ставим перед камерой
      const fwd = new THREE.Vector3(0, 0, -1);
      if (cam.quaternion) fwd.applyQuaternion(cam.quaternion);
      cardPos = camPos.clone().add(fwd.multiplyScalar(2.2));
      cardPos.y = camPos.y - 0.3;
    } else {
      const camDist = toCam.length();
      const shift = Math.min(1.6, Math.max(0.7, camDist * 0.55));
      cardPos = anchor.clone().add(toCam.clone().normalize().multiplyScalar(shift));
      cardPos.y = Math.max(anchor.y + 0.32, -0.95);
    }

    // Размер в мире: читаемый с текущего расстояния до карточки
    const cd = cardPos.distanceTo(camPos);
    const viewH = 2 * cd * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const viewW = viewH * aspect;
    const cardW = Math.min(2.3, Math.max(0.85, viewW * (portrait ? 0.96 : 0.82)));
    const cardH = cardW * canvas.height / canvas.width;

    HUD.card.setAttribute('position',
      cardPos.x.toFixed(2) + ' ' + cardPos.y.toFixed(2) + ' ' + cardPos.z.toFixed(2));

    const plane = document.createElement('a-plane');
    plane.setAttribute('width', cardW.toFixed(3));
    plane.setAttribute('height', cardH.toFixed(3));
    // Тёмный цвет под прозрачными углами скруглённой canvas-карточки,
    // чтобы вместо белых квадратов были аккуратные тёмные уголки.
    plane.setAttribute('material', hudPlaneMaterial({ color: '#0A0F1C', opacity: 1 }));
    const applyMap = function () {
      const mc = plane.components && plane.components.material;
      if (mc && mc.material && texture) {
        mc.material.map = texture;
        // color умножается на текстуру — при наличии карты делаем его белым
        mc.material.color.set('#FFFFFF');
        mc.material.needsUpdate = true;
      }
    };
    if (plane.hasLoaded) applyMap();
    else plane.addEventListener('loaded', applyMap, { once: true });
    setRenderOrder(plane, 20);
    HUD.card.appendChild(plane);

    plane.setAttribute('animation__in', {
      property: 'scale', from: '0.86 0.86 0.86', to: '1 1 1',
      dur: 260, easing: 'easeOutCubic'
    });

    // Одна крупная кнопка закрытия (стрелки убраны — интерфейс проще).
    // Смена экспоната без VR — стрелки клавиатуры ← →, в VR — закрыть
    // и выбрать следующий маркер.
    const r = Math.max(0.065, Math.min(0.09, cardW * 0.055));
    const closeY = -cardH / 2 + r * 1.5;
    HUD.card.appendChild(cardButton('close', cardW / 2 - r * 1.25, closeY,
      function () { M.UI.closeExhibit(); }, r));

    HUD.card.setAttribute('visible', 'true');
    M.sfx.play('open');
  };

  VR.closeCard = function () {
    releaseCard();
    if (State.isVRMode) {
      if (HUD.info) HUD.info.setAttribute('visible', 'true');
      if (HUD.exit) HUD.exit.setAttribute('visible', 'true');
    }
    const eC = document.getElementById('exhibits-container');
    const lC = document.getElementById('links-container');
    if (eC && !State.loading) eC.setAttribute('visible', 'true');
    if (lC && !State.loading) lC.setAttribute('visible', 'true');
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
    VR.fixHudInWorld();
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

  // Прямой вход в VR без модального окна: «Войти в VR» сразу запускает
  // режим (стерео или WebXR) и показывает VR-обучение. Разрешение датчиков
  // запрашиваем без остановки на модалке — при отказе входим в стерео
  // без трекинга головы (управление взглядом/свайпом остаётся).
  VR.enterVR = async function () {
    if (State.isVRMode) return;
    VR.hideModal();
    M.UI.closePanels();
    if (State.cardOpen) M.UI.closeExhibit();

    // Запрашиваем датчики без модалки (null = без визуального статуса).
    // Это часть user-gesture клика, поэтому iOS разрешит запрос.
    if (!State.sensorGranted) {
      const granted = await VR.requestSensors(null);
      State.sensorGranted = Boolean(granted);
      if (!granted) console.warn('[Музей] Датчики недоступны — входим в стерео без трекинга.');
    }
    await VR.enter();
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
    VR.restoreHudToCamera();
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
    VR.fixHudInWorld();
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
    const exitBtn = document.getElementById('vr-exit-btn');

    if (vrBtn) vrBtn.addEventListener('click', function () {
      // Прямой вход в VR без модального окна: VR запускается сразу,
      // при входе автоматически покажется VR-обучение (по режиму).
      VR.enterVR();
    });
    if (cancelBtn) cancelBtn.addEventListener('click', VR.hideModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) VR.hideModal();
      });
    }

    if (startBtn) {
      startBtn.addEventListener('click', function () {
        if (startBtn.disabled) return;
        startBtn.disabled = true;
        // Прямой вход в VR: датчики разрешаются автоматически, модалка
        // закрывается, VR стартует сразу и показывает VR-обучение.
        VR.enterVR();
        setTimeout(function () { startBtn.disabled = false; }, 600);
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
