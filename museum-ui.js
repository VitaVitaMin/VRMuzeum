/* =============================================================================
   museum-ui.js — интерфейс: обучение, настройки, залы, карточки, прогресс
   ============================================================================= */
(function () {
  'use strict';

  const M = window.MuseumApp;
  if (!M) return;
  const State = M.State;
  const $ = M.$, $$ = M.$$;

  const UI = M.UI = {};

  // ── DOM ───────────────────────────────────────────────────────────────────
  const dom = UI.dom = {};

  function cacheDom() {
    const ids = [
      'ui-header', 'room-title', 'room-subtitle', 'device-mode-badge',
      'ui-progress-fill', 'ui-progress-text',
      'help-btn', 'rooms-btn', 'settings-btn',
      'rooms-panel', 'rooms-list', 'rooms-progress', 'rooms-close-btn', 'rooms-reset-btn',
      'settings-panel', 'settings-gaze', 'settings-sound', 'settings-labels',
      'settings-motion', 'settings-close-btn', 'settings-tutorial-btn', 'settings-reset-btn',
      'exhibit-overlay', 'exhibit-card', 'exhibit-close-btn', 'exhibit-img-wrap',
      'exhibit-img', 'exhibit-category', 'exhibit-visited-badge', 'exhibit-modal-title',
      'exhibit-meta', 'exhibit-desc', 'exhibit-fact-wrap', 'exhibit-fact',
      'exhibit-counter', 'exhibit-prev', 'exhibit-next',
      'tutorial-overlay', 'tutorial-icon', 'tutorial-title', 'tutorial-step-label',
      'tutorial-body', 'tutorial-dots', 'tutorial-back', 'tutorial-next',
      'tutorial-skip', 'tutorial-dont-show',
      'toast-container', 'pc-hint', 'mobile-hint', 'custom-vr-btn', 'vr-exit-btn',
      'debug-toggle-btn'
    ];
    ids.forEach(function (id) {
      dom[id.replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = document.getElementById(id);
    });
    dom.gazeButtons = $$('#settings-gaze [data-gaze]');
  }

  // ── Тосты ─────────────────────────────────────────────────────────────────
  UI.toast = function (message, type, duration) {
    if (!dom.toastContainer || State.isVRMode) return;
    while (dom.toastContainer.children.length >= 3) {
      dom.toastContainer.removeChild(dom.toastContainer.firstChild);
    }
    const el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { el.classList.add('show'); });
    });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }, duration || 2800);
  };

  // ── Панели ────────────────────────────────────────────────────────────────
  UI.closePanels = function () {
    State.panel = null;
    [dom.roomsPanel, dom.settingsPanel].forEach(function (panel) {
      if (panel) {
        panel.classList.remove('open');
        panel.setAttribute('aria-hidden', 'true');
      }
    });
  };

  UI.openPanel = function (name) {
    if (State.panel === name) { UI.closePanels(); return; }
    UI.closePanels();
    State.panel = name;
    const panel = name === 'rooms' ? dom.roomsPanel : dom.settingsPanel;
    if (!panel) return;
    if (name === 'rooms') UI.buildRoomsPanel();
    if (name === 'settings') UI.syncSettings();
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    SfxTap();
  };

  function SfxTap() { M.sfx.play('tap'); }

  // ── Прогресс ──────────────────────────────────────────────────────────────
  function allExhibits() {
    const list = [];
    if (!window.CONFIG || !CONFIG.rooms) return list;
    Object.keys(CONFIG.rooms).forEach(function (roomId) {
      (CONFIG.rooms[roomId].exhibits || []).forEach(function (ex) {
        list.push({ roomId: roomId, exhibit: ex });
      });
    });
    return list;
  }

  function totalExhibits() { return allExhibits().length; }

  function visitedCount() {
    const all = allExhibits();
    let count = 0;
    all.forEach(function (item) {
      if (State.progress.visited[item.exhibit.id]) count++;
    });
    return count;
  }

  UI.updateProgress = function () {
    const total = totalExhibits();
    const visited = visitedCount();
    const pct = total ? Math.round((visited / total) * 100) : 0;

    if (dom.uiProgressFill) dom.uiProgressFill.style.width = pct + '%';
    if (dom.uiProgressText) dom.uiProgressText.textContent = visited + ' / ' + total;
    if (dom.roomsProgress) dom.roomsProgress.textContent = visited + ' / ' + total + ' экспонатов';
    if (dom.uiHeader) dom.uiHeader.setAttribute('data-progress', pct + '%');

    // Счётчики в списке залов
    if (dom.roomsList) {
      $$('.room-item', dom.roomsList).forEach(function (btn) {
        const roomId = btn.dataset.room;
        const room = CONFIG.rooms[roomId];
        if (!room) return;
        const exhibits = room.exhibits || [];
        const seen = exhibits.filter(function (ex) { return State.progress.visited[ex.id]; }).length;
        const countEl = $('.room-count', btn);
        if (countEl) countEl.textContent = exhibits.length ? seen + ' / ' + exhibits.length : '—';
        btn.classList.toggle('is-current', roomId === State.roomId);
        btn.classList.toggle('is-visited', Boolean(State.progress.rooms[roomId]));
      });
    }

    if (dom.settingsGaze) {
      // no-op: синхронизация в syncSettings
    }
    if (State.isVRMode && M.VR && M.VR.updateHUD) M.VR.updateHUD();
  };

  UI.markVisited = function (exhibit) {
    if (!exhibit || !exhibit.id) return false;
    if (State.progress.visited[exhibit.id]) return false;
    State.progress.visited[exhibit.id] = true;
    M.storage.saveProgress(State.progress);
    UI.updateProgress();

    const total = totalExhibits();
    const visited = visitedCount();
    if (total > 0 && visited >= total && !State.progress.celebrated) {
      State.progress.celebrated = true;
      M.storage.saveProgress(State.progress);
      UI.toast('🎉 Все экспонаты осмотрены! Отличная прогулка.', 'success', 4200);
      M.sfx.play('done');
    }
    return true;
  };

  UI.resetProgress = function () {
    State.progress = { visited: {}, rooms: {}, celebrated: false };
    M.storage.saveProgress(State.progress);
    UI.updateProgress();
    UI.buildRoomsPanel();
    UI.toast('Прогресс сброшен', 'info');
    M.sfx.play('close');
  };

  // ── Список залов ──────────────────────────────────────────────────────────
  UI.buildRoomsPanel = function () {
    if (!dom.roomsList || !window.CONFIG) return;
    dom.roomsList.innerHTML = '';
    Object.keys(CONFIG.rooms).forEach(function (roomId) {
      const room = CONFIG.rooms[roomId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'room-item';
      btn.dataset.room = roomId;
      btn.setAttribute('aria-label', 'Перейти в зал: ' + room.name);

      const dot = document.createElement('span');
      dot.className = 'room-dot';
      dot.setAttribute('aria-hidden', 'true');

      const copy = document.createElement('span');
      copy.className = 'room-copy';
      const name = document.createElement('span');
      name.className = 'room-name';
      name.textContent = room.name || roomId;
      const sub = document.createElement('span');
      sub.className = 'room-sub';
      sub.textContent = room.subtitle || 'Зал музея';
      copy.appendChild(name); copy.appendChild(sub);

      const count = document.createElement('span');
      count.className = 'room-count';
      count.textContent = '—';

      btn.appendChild(dot); btn.appendChild(copy); btn.appendChild(count);
      btn.addEventListener('click', function () {
        UI.closePanels();
        M.sfx.play('open');
        if (M.Scene && M.Scene.goToRoom) M.Scene.goToRoom(roomId);
      });
      dom.roomsList.appendChild(btn);
    });
    UI.updateProgress();
  };

  // ── Настройки ─────────────────────────────────────────────────────────────
  UI.syncSettings = function () {
    const s = State.settings;
    if (dom.gazeButtons) {
      dom.gazeButtons.forEach(function (btn) {
        const value = Number(btn.dataset.gaze);
        const active = value === Number(s.gaze);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
    if (dom.settingsSound) dom.settingsSound.checked = Boolean(s.sound);
    if (dom.settingsLabels) dom.settingsLabels.checked = Boolean(s.labels);
    if (dom.settingsMotion) dom.settingsMotion.checked = Boolean(s.reduceMotion);

    const gazeEl = document.getElementById('debug-gaze-val');
    if (gazeEl) gazeEl.textContent = String(s.gaze) + ' мс';
  };

  UI.applyGazeDuration = function () {
    const duration = State.settings.gaze;
    $$('[gaze-interactable]').forEach(function (el) {
      if (el.components && el.components['gaze-interactable']) {
        el.setAttribute('gaze-interactable', 'duration', duration);
      }
    });
  };

  UI.applySettings = function () {
    UI.applyGazeDuration();
    if (State.prox) State.prox.forceLabelsHidden = !State.settings.labels;
    const reduce = State.settings.reduceMotion;
    $$('[data-pulse]').forEach(function (el) {
      const anim = el.dataset.pulseAnim;
      if (!anim) return;
      if (reduce) el.removeAttribute('animation__pulse');
      else el.setAttribute('animation__pulse', anim);
    });
  };

  // ── HTML-карточка экспоната ──────────────────────────────────────────────
  function exhibitList(room) {
    return (room && room.exhibits) || [];
  }

  UI.findExhibit = function (id) {
    if (!window.CONFIG || !CONFIG.rooms) return null;
    let found = null;
    Object.keys(CONFIG.rooms).forEach(function (roomId) {
      const list = CONFIG.rooms[roomId].exhibits || [];
      list.forEach(function (ex, index) {
        if (ex.id === id) found = { roomId: roomId, exhibit: ex, index: index, list: list };
      });
    });
    return found;
  };

  UI.openExhibitAt = function (index) {
    const list = exhibitList(State.room);
    if (!list.length) return;
    const i = ((index % list.length) + list.length) % list.length;
    const exhibit = list[i];
    if (!exhibit) return;

    State.cardOpen = true;
    State.cardExhibitId = exhibit.id;
    State.cardRoomId = State.roomId;
    State.cardIndex = i;
    document.body.classList.add('is-card-open');
    dismissHints();
    UI.markVisited(exhibit);

    State.lastFocused = document.activeElement;
    M.sfx.play('open');

    if (State.isVRMode) {
      if (M.VR && M.VR.openCard) M.VR.openCard(exhibit, i, list.length);
    } else {
      renderHtmlCard(exhibit, i, list.length);
    }
  };

  function renderHtmlCard(exhibit, index, total) {
    if (!dom.exhibitOverlay) return;

    if (dom.exhibitModalTitle) dom.exhibitModalTitle.textContent = exhibit.title || 'Экспонат';
    if (dom.exhibitDesc) dom.exhibitDesc.textContent = M.stripHtml(exhibit.description || '');
    if (dom.exhibitFact) dom.exhibitFact.textContent = M.stripHtml(exhibit.fact || '');
    if (dom.exhibitFactWrap) dom.exhibitFactWrap.style.display = exhibit.fact ? 'flex' : 'none';
    if (dom.exhibitCategory) dom.exhibitCategory.textContent = exhibit.category || 'Экспонат музея';
    if (dom.exhibitCounter) dom.exhibitCounter.textContent = (index + 1) + ' / ' + total;
    if (dom.exhibitVisitedBadge) dom.exhibitVisitedBadge.style.display = 'inline-flex';

    if (dom.exhibitMeta) {
      dom.exhibitMeta.innerHTML = '';
      [exhibit.year, exhibit.author].filter(Boolean).forEach(function (value) {
        const chip = document.createElement('span');
        chip.className = 'meta-chip';
        chip.textContent = value;
        dom.exhibitMeta.appendChild(chip);
      });
    }

    if (dom.exhibitImgWrap && dom.exhibitImg) {
      if (exhibit.image) {
        dom.exhibitImgWrap.style.display = '';
        dom.exhibitImg.alt = exhibit.title || 'Экспонат';
        dom.exhibitImg.onerror = function () { dom.exhibitImgWrap.style.display = 'none'; };
        dom.exhibitImg.src = exhibit.image;
      } else {
        dom.exhibitImgWrap.style.display = 'none';
        dom.exhibitImg.removeAttribute('src');
      }
    }

    // Скрываем 3D-маркеры, чтобы они не перекрывали HTML-карточку
    const eC = document.getElementById('exhibits-container');
    const lC = document.getElementById('links-container');
    if (eC) eC.setAttribute('visible', 'false');
    if (lC) lC.setAttribute('visible', 'false');

    dom.exhibitOverlay.style.display = 'flex';
    dom.exhibitOverlay.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { dom.exhibitOverlay.classList.add('open'); });
    });

    setTimeout(function () {
      if (dom.exhibitCloseBtn) dom.exhibitCloseBtn.focus({ preventScroll: true });
    }, 120);
  }

  function hideHtmlCard() {
    if (dom.exhibitOverlay) {
      dom.exhibitOverlay.classList.remove('open');
      dom.exhibitOverlay.setAttribute('aria-hidden', 'true');
      setTimeout(function () {
        if (!dom.exhibitOverlay.classList.contains('open')) dom.exhibitOverlay.style.display = 'none';
      }, 320);
    }
    const eC = document.getElementById('exhibits-container');
    const lC = document.getElementById('links-container');
    if (eC && !State.isVRMode) eC.setAttribute('visible', 'true');
    if (lC && !State.isVRMode) lC.setAttribute('visible', 'true');
  }

  UI.closeExhibit = function () {
    const wasOpen = State.cardOpen;
    if (State.isVRMode) {
      if (M.VR && M.VR.closeCard) M.VR.closeCard();
    } else {
      hideHtmlCard();
    }
    State.cardOpen = false;
    State.cardExhibitId = null;
    document.body.classList.remove('is-card-open');

    const eC = document.getElementById('exhibits-container');
    const lC = document.getElementById('links-container');
    if (eC) eC.setAttribute('visible', 'true');
    if (lC) lC.setAttribute('visible', 'true');

    if (wasOpen) {
      M.sfx.play('close');
      if (State.lastFocused && State.lastFocused.focus) {
        try { State.lastFocused.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }
  };

  UI.nextExhibit = function (dir) {
    if (!State.cardOpen) return;
    const list = exhibitList(State.room);
    if (!list.length) return;
    UI.openExhibitAt(State.cardIndex + dir);
  };

  // ── Обучение ──────────────────────────────────────────────────────────────
  function tutorialSteps() {
    const mobile = State.mode === 'mobile';
    return [
      {
        icon: '👋',
        title: 'Добро пожаловать в музей',
        html:
          '<p>Это интерактивный музей с панорамами 360°. Здесь можно свободно осматриваться, ' +
          'открывать карточки экспонатов и переходить между залами.</p>' +
          '<div class="tutorial-grid">' +
          '<div class="tutorial-tile"><span>🏛</span><b>' + Object.keys(CONFIG.rooms).length + ' зала</b><small>с панорамами 360°</small></div>' +
          '<div class="tutorial-tile"><span>🏺</span><b>' + totalExhibits() + ' экспоната</b><small>с описаниями и фото</small></div>' +
          '<div class="tutorial-tile"><span>👓</span><b>VR-режим</b><small>управление взглядом</small></div>' +
          '</div>' +
          '<p class="tutorial-tip">Обучение можно открыть в любой момент кнопкой <b>?</b> в правом верхнем углу.</p>'
      },
      {
        icon: mobile ? '👆' : '🖱',
        title: mobile ? 'Осмотритесь свайпом' : 'Осмотритесь мышью',
        html:
          '<p>' + (mobile
            ? 'Проводите пальцем по экрану — камера плавно поворачивается. Один свайп — один взгляд в сторону.'
            : 'Зажмите левую кнопку мыши и тяните — камера поворачивается. Отпустите кнопку, чтобы остановиться.') +
          '</p>' +
          '<div class="tutorial-keyrow">' +
          (mobile
            ? '<span class="tutorial-key">👆 Свайп</span><span class="tutorial-key-desc">поворот обзора</span>'
            : '<span class="tutorial-key">🖱 Тянуть</span><span class="tutorial-key-desc">поворот обзора</span><span class="tutorial-key">Esc</span><span class="tutorial-key-desc">закрыть окно</span>') +
          '</div>' +
          '<p class="tutorial-tip">Камера не «улетает»: вы всегда находитесь в центре зала.</p>'
      },
      {
        icon: '🏺',
        title: 'Открывайте экспонаты',
        html:
          '<p>В зале есть янтарные маркеры экспонатов и голубые маркеры переходов. ' +
          'Нажмите на маркер' + (mobile ? ' пальцем' : ' мышью') + ' — откроется карточка с фото и описанием.</p>' +
          '<ul class="tutorial-list">' +
          '<li><b>Экспонат</b> — янтарный кружок с белой точкой.</li>' +
          '<li><b>Переход</b> — голубой кружок со стрелкой.</li>' +
          '<li><b>Листайте</b> экспонаты кнопками «Назад» и «Далее»' + (mobile ? '' : ' или стрелками ← →') + '.</li>' +
          '</ul>' +
          '<p class="tutorial-tip">Прогресс осмотра сохраняется автоматически.</p>'
      },
      {
        icon: '👓',
        title: 'VR с управлением взглядом',
        html:
          (mobile
            ? '<p>Нажмите <b>«Режим VR»</b> внизу экрана, вставьте телефон в очки Cardboard и разрешите доступ к датчикам.</p>'
            : '<p>На телефоне откроется VR-режим для очков Cardboard. На компьютере VR можно проверить через <b>Debug → Тест VR</b>.</p>') +
          '<ul class="tutorial-list">' +
          '<li>Поворачивайте голову — обзор следует за взглядом.</li>' +
          '<li>Наведите <b>прицел</b> на объект и удерживайте <b>2 секунды</b>.</li>' +
          '<li>Кольцо вокруг объекта покажет прогресс.</li>' +
          '<li>Выход — кнопка <b>«Выход»</b> в углу обзора или <b>Esc</b>.</li>' +
          '</ul>'
      },
      {
        icon: '✅',
        title: 'Всё готово',
        html:
          '<p>Настройки VR и размер маркеров можно изменить в разделе <b>⚙ Настройки</b>.</p>' +
          '<ul class="tutorial-list">' +
          '<li>Длительность удержания взгляда: от 1,5 до 3 секунд.</li>' +
          '<li>Звуки, подписи маркеров и режим «меньше движения».</li>' +
          '<li>Сброс прогресса и повторное обучение.</li>' +
          '</ul>' +
          '<p class="tutorial-tip">Приятного осмотра! Нажмите «Начать осмотр».</p>'
      }
    ];
  }

  let _tutorialSteps = [];

  UI.renderTutorialStep = function () {
    const step = _tutorialSteps[State.tutorialStep];
    if (!step) return;
    if (dom.tutorialIcon) dom.tutorialIcon.textContent = step.icon;
    if (dom.tutorialTitle) dom.tutorialTitle.textContent = step.title;
    if (dom.tutorialBody) dom.tutorialBody.innerHTML = step.html;
    if (dom.tutorialStepLabel) {
      dom.tutorialStepLabel.textContent = (State.tutorialStep + 1) + ' из ' + _tutorialSteps.length;
    }
    if (dom.tutorialDots) {
      dom.tutorialDots.innerHTML = '';
      _tutorialSteps.forEach(function (_, i) {
        const dot = document.createElement('span');
        dot.className = 'tutorial-dot' + (i === State.tutorialStep ? ' active' : '') + (i < State.tutorialStep ? ' done' : '');
        dom.tutorialDots.appendChild(dot);
      });
    }
    if (dom.tutorialBack) {
      dom.tutorialBack.disabled = State.tutorialStep === 0;
      dom.tutorialBack.style.visibility = State.tutorialStep === 0 ? 'hidden' : 'visible';
    }
    if (dom.tutorialNext) {
      dom.tutorialNext.textContent = State.tutorialStep === _tutorialSteps.length - 1 ? 'Начать осмотр' : 'Далее';
    }
    if (dom.tutorialBody) dom.tutorialBody.scrollTop = 0;
  };

  UI.openTutorial = function (fromHelp) {
    if (State.isVRMode) return;
    UI.closePanels();
    _tutorialSteps = tutorialSteps();
    State.tutorialOpen = true;
    State.tutorialStep = 0;
    State.tutorialFromHelp = Boolean(fromHelp);
    if (dom.tutorialDontShow) dom.tutorialDontShow.checked = true;
    if (dom.tutorialOverlay) {
      dom.tutorialOverlay.style.display = 'flex';
      dom.tutorialOverlay.setAttribute('aria-hidden', 'false');
      document.body.classList.add('is-tutorial');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { dom.tutorialOverlay.classList.add('open'); });
      });
    }
    UI.renderTutorialStep();
    setTimeout(function () {
      if (dom.tutorialNext) dom.tutorialNext.focus({ preventScroll: true });
    }, 140);
    M.sfx.play('open');
  };

  UI.tutorialNext = function () {
    if (!State.tutorialOpen) return;
    if (State.tutorialStep >= _tutorialSteps.length - 1) {
      UI.closeTutorial(true);
      UI.toast('Приятного осмотра!', 'success', 2400);
      return;
    }
    State.tutorialStep++;
    UI.renderTutorialStep();
    M.sfx.play('tap');
  };

  UI.tutorialPrev = function () {
    if (!State.tutorialOpen || State.tutorialStep === 0) return;
    State.tutorialStep--;
    UI.renderTutorialStep();
    M.sfx.play('tap');
  };

  UI.closeTutorial = function (save) {
    if (!State.tutorialOpen) return;
    State.tutorialOpen = false;
    document.body.classList.remove('is-tutorial');
    if (dom.tutorialOverlay) {
      dom.tutorialOverlay.classList.remove('open');
      dom.tutorialOverlay.setAttribute('aria-hidden', 'true');
      setTimeout(function () {
        if (!dom.tutorialOverlay.classList.contains('open')) dom.tutorialOverlay.style.display = 'none';
      }, 280);
    }
    if (save) {
      const dontShow = dom.tutorialDontShow ? dom.tutorialDontShow.checked : true;
      State.tutorialSeen = dontShow;
      M.storage.setTutorialSeen(dontShow);
    }
    if (dom.helpBtn) {
      try { dom.helpBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  };

  // ── Подсказки ─────────────────────────────────────────────────────────────
  function dismissHints() {
    if (State.hintDismissed) return;
    State.hintDismissed = true;
    document.body.classList.add('hints-hidden');
  }
  UI.dismissHints = dismissHints;

  // ── Привязка событий ──────────────────────────────────────────────────────
  function bind() {
    if (dom.helpBtn) dom.helpBtn.addEventListener('click', function () { UI.openTutorial(true); });
    if (dom.roomsBtn) dom.roomsBtn.addEventListener('click', function (e) { e.stopPropagation(); UI.openPanel('rooms'); });
    if (dom.settingsBtn) dom.settingsBtn.addEventListener('click', function (e) { e.stopPropagation(); UI.openPanel('settings'); });
    if (dom.roomsCloseBtn) dom.roomsCloseBtn.addEventListener('click', UI.closePanels);
    if (dom.settingsCloseBtn) dom.settingsCloseBtn.addEventListener('click', UI.closePanels);
    if (dom.roomsResetBtn) {
      dom.roomsResetBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (window.confirm('Сбросить прогресс осмотра всех залов?')) UI.resetProgress();
      });
    }

    // Настройки
    dom.gazeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        State.settings.gaze = Number(btn.dataset.gaze);
        M.storage.saveSettings(State.settings);
        UI.syncSettings();
        UI.applyGazeDuration();
        M.sfx.play('tap');
      });
    });
    if (dom.settingsSound) {
      dom.settingsSound.addEventListener('change', function () {
        State.settings.sound = dom.settingsSound.checked;
        M.storage.saveSettings(State.settings);
        if (State.settings.sound) M.sfx.play('tap');
      });
    }
    if (dom.settingsLabels) {
      dom.settingsLabels.addEventListener('change', function () {
        State.settings.labels = dom.settingsLabels.checked;
        M.storage.saveSettings(State.settings);
        UI.applySettings();
        M.sfx.play('tap');
      });
    }
    if (dom.settingsMotion) {
      dom.settingsMotion.addEventListener('change', function () {
        State.settings.reduceMotion = dom.settingsMotion.checked;
        M.storage.saveSettings(State.settings);
        UI.applySettings();
        M.sfx.play('tap');
      });
    }
    if (dom.settingsTutorialBtn) {
      dom.settingsTutorialBtn.addEventListener('click', function () {
        UI.closePanels();
        setTimeout(function () { UI.openTutorial(true); }, 180);
      });
    }
    if (dom.settingsResetBtn) {
      dom.settingsResetBtn.addEventListener('click', function () {
        if (window.confirm('Сбросить прогресс осмотра всех залов?')) {
          UI.resetProgress();
          UI.syncSettings();
        }
      });
    }

    // Карточка
    if (dom.exhibitCloseBtn) dom.exhibitCloseBtn.addEventListener('click', UI.closeExhibit);
    if (dom.exhibitOverlay) {
      dom.exhibitOverlay.addEventListener('click', function (e) {
        if (e.target === dom.exhibitOverlay) UI.closeExhibit();
      });
    }
    if (dom.exhibitPrev) dom.exhibitPrev.addEventListener('click', function () { UI.nextExhibit(-1); });
    if (dom.exhibitNext) dom.exhibitNext.addEventListener('click', function () { UI.nextExhibit(1); });

    // Обучение
    if (dom.tutorialNext) dom.tutorialNext.addEventListener('click', UI.tutorialNext);
    if (dom.tutorialBack) dom.tutorialBack.addEventListener('click', UI.tutorialPrev);
    if (dom.tutorialSkip) dom.tutorialSkip.addEventListener('click', function () { UI.closeTutorial(true); });
    if (dom.tutorialOverlay) {
      dom.tutorialOverlay.addEventListener('click', function (e) {
        if (e.target === dom.tutorialOverlay) UI.closeTutorial(true);
      });
    }

    // Закрытие панелей по клику вне
    document.addEventListener('pointerdown', function (e) {
      if (!State.panel) return;
      if (e.target.closest && (e.target.closest('#rooms-panel') || e.target.closest('#settings-panel') || e.target.closest('#top-actions'))) return;
      UI.closePanels();
    }, true);

    // Подсказки исчезают после первого действия
    ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (evt) {
      document.addEventListener(evt, dismissHints, { passive: true, once: true });
    });

    // Клавиатура
    document.addEventListener('keydown', onKeyDown);
  }

  function focusable(root) {
    return $$('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', root)
      .filter(function (el) { return el.offsetParent !== null; });
  }

  function onKeyDown(e) {
    const target = e.target;
    const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    if (inField) return;

    if (State.tutorialOpen) {
      if (e.key === 'Escape') { e.preventDefault(); UI.closeTutorial(true); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); UI.tutorialNext(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); UI.tutorialPrev(); return; }
      if (e.key === 'Tab') trapFocus(e, dom.tutorialOverlay);
      return;
    }

    if (e.key === 'Escape') {
      if (State.panel) { UI.closePanels(); return; }
      if (State.cardOpen) { UI.closeExhibit(); return; }
      if (State.isVRMode) { M.VR.exit(); return; }
    }

    if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
      e.preventDefault();
      UI.openTutorial(true);
      return;
    }

    if (State.cardOpen && !State.isVRMode) {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); UI.nextExhibit(-1); }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); UI.nextExhibit(1); }
      if (e.key === 'Tab') trapFocus(e, dom.exhibitOverlay);
    }
  }

  function trapFocus(e, root) {
    if (!root) return;
    const list = focusable(root);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  }

  // ── Инициализация ─────────────────────────────────────────────────────────
  UI.init = function (mode) {
    cacheDom();
    State.settings = M.storage.loadSettings();
    State.progress = M.storage.loadProgress();
    State.tutorialSeen = M.storage.tutorialSeen();

    document.body.classList.add(mode === 'mobile' ? 'is-mobile' : 'is-pc');
    if (dom.deviceModeBadge) {
      dom.deviceModeBadge.textContent = mode === 'mobile' ? '📱 Мобильный · свайп' : '🖥 ПК · мышь';
    }
    if (dom.customVrBtn) {
      dom.customVrBtn.style.display = mode === 'mobile' ? 'inline-flex' : 'none';
    }
    if (dom.exhibitOverlay) {
      dom.exhibitOverlay.style.display = 'none';
      dom.exhibitOverlay.setAttribute('aria-hidden', 'true');
    }
    if (dom.tutorialOverlay) {
      dom.tutorialOverlay.style.display = 'none';
      dom.tutorialOverlay.setAttribute('aria-hidden', 'true');
    }

    UI.buildRoomsPanel();
    UI.syncSettings();
    UI.updateProgress();
    UI.applySettings();
    bind();
  };

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && State.isVRMode) {
      // Не выходим из VR принудительно, но сбрасываем незавершённый взгляд
      $$('[gaze-interactable]').forEach(function (el) {
        const c = el.components && el.components['gaze-interactable'];
        if (c && c._reset) c._reset(true);
      });
    }
  });
})();
