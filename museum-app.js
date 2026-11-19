/* =============================================================================
   museum-app.js — точка входа: выбор режима и запуск после готовности сцены
   ============================================================================= */
(function () {
  'use strict';

  const M = window.MuseumApp;
  if (!M) {
    console.error('[Музей] Ядро museum-core.js не загрузилось.');
    return;
  }
  const State = M.State;

  M.init = function (mode) {
    if (State.initialized) return;
    State.initialized = true;
    State.mode = mode === 'mobile' ? 'mobile' : 'pc';
    window.IS_MOBILE = State.mode === 'mobile';

    document.body.classList.remove('is-pc', 'is-mobile');
    document.body.classList.add(State.mode === 'mobile' ? 'is-mobile' : 'is-pc');

    // Интерфейс можно готовить сразу — он не зависит от 3D-сцены
    if (M.UI && M.UI.init) M.UI.init(State.mode);

    const sceneEl = document.getElementById('museum-scene');
    if (!sceneEl) {
      console.error('[Музей] Не найдена сцена #museum-scene');
      if (M.UI) M.UI.toast('Не удалось найти 3D-сцену', 'error');
      return;
    }
    State.sceneEl = sceneEl;

    const start = function () {
      if (M.Scene && M.Scene.boot) {
        M.Scene.boot().catch(function (err) {
          console.error('[Музей] Ошибка запуска:', err);
          State.lastError = String(err && err.message || err);
          const hint = document.getElementById('loading-hint');
          if (hint) hint.textContent = 'Ошибка запуска. Откройте консоль для подробностей.';
        });
      }
    };

    if (sceneEl.hasLoaded) start();
    else sceneEl.addEventListener('loaded', start, { once: true });

    // Защита от «вечной» загрузки
    setTimeout(function () {
      if (!document.body.classList.contains('museum-ready')) {
        M.Scene.setLoading(88, 'Почти готово — проверяем панораму');
      }
    }, 8000);
  };

  // ── Публичный API для отладки и автотестов ────────────────────────────────
  M.debug = {
    state: function () { return State; },
    config: function () { return window.CONFIG; },
    openRoom: function (roomId) { return M.Scene && M.Scene.goToRoom(roomId); },
    renderRoom: function (roomId) { return M.Scene && M.Scene.renderRoom(roomId); },
    openExhibit: function (roomId, index) {
      if (roomId && State.roomId !== roomId && M.Scene) M.Scene.renderRoom(roomId);
      if (M.UI) M.UI.openExhibitAt(index || 0);
    },
    closeExhibit: function () { if (M.UI) M.UI.closeExhibit(); },
    nextExhibit: function (dir) { if (M.UI) M.UI.nextExhibit(dir || 1); },
    openTutorial: function () { if (M.UI) M.UI.openTutorial(true); },
    closeTutorial: function () { if (M.UI) M.UI.closeTutorial(true); },
    openPanel: function (name) { if (M.UI) M.UI.openPanel(name); },
    closePanels: function () { if (M.UI) M.UI.closePanels(); },
    enterVR: function () { if (M.VR) return M.VR.enterStereo(); },
    exitVR: function () { if (M.VR) M.VR.teardown(); },
    openVRModal: function () { if (M.VR) M.VR.openModal(); },
    resetProgress: function () { if (M.UI) M.UI.resetProgress(); },
    preload: function () { return M.Scene && M.Scene.preloadNeighbors(State.roomId); }
  };
})();
