// main.js — определение устройства и запуск нужного режима музея
// Поддерживает принудительный выбор режима через ?mode=pc или ?mode=mobile
// (удобно для тестирования на одном устройстве).
(function () {
  'use strict';

  var VALID_MODES = { pc: true, mobile: true };
  var forcedMode = null;

  try {
    forcedMode = new URLSearchParams(window.location.search).get('mode');
  } catch (e) {
    var match = /[?&]mode=([^&]+)/.exec(window.location.search);
    forcedMode = match ? decodeURIComponent(match[1]) : null;
  }
  forcedMode = forcedMode && VALID_MODES[forcedMode.toLowerCase()]
    ? forcedMode.toLowerCase()
    : null;

  function detectMobile() {
    var ua = navigator.userAgent || navigator.vendor || window.opera || '';
    var isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    var isTouchScreen = ('ontouchstart' in window || navigator.maxTouchPoints > 0) &&
      Math.min(window.innerWidth, window.innerHeight) <= 1024;
    return Boolean(isMobileUA || isTouchScreen);
  }

  var mode = forcedMode || (detectMobile() ? 'mobile' : 'pc');
  window.IS_MOBILE = mode === 'mobile';

  document.documentElement.dataset.museumMode = mode;
  document.body.classList.remove('is-mobile', 'is-pc');
  document.body.classList.add(mode === 'mobile' ? 'is-mobile' : 'is-pc');

  // Название стартового зала показываем сразу, не дожидаясь загрузки сцены
  var roomTitle = document.getElementById('room-title');
  if (roomTitle && window.CONFIG && window.CONFIG.rooms) {
    var startId = window.location.hash.replace('#', '') || window.CONFIG.startRoom || 'room1';
    if (window.CONFIG.rooms[startId]) {
      roomTitle.textContent = window.CONFIG.rooms[startId].name || 'Главный зал';
    }
  }

  var modeBadge = document.getElementById('device-mode-badge');
  if (modeBadge) {
    modeBadge.textContent = mode === 'mobile' ? '📱 Мобильный · свайп' : '🖥 ПК · мышь';
  }

  var vrBtn = document.getElementById('custom-vr-btn');
  if (vrBtn) {
    // Кнопка VR нужна на телефоне; на ПК VR доступен через Debug-панель
    vrBtn.style.display = mode === 'mobile' ? 'inline-flex' : 'none';
  }

  // Страховка: если адаптер не загрузился, запускаем ядро напрямую
  function bootFallback() {
    if (window.MuseumApp && window.MuseumApp.init && !window.MuseumApp.State.initialized) {
      window.MuseumApp.init(mode);
    }
  }

  var scriptToLoad = mode === 'mobile' ? 'app-mobile.js' : 'app-pc.js';
  console.log('[Музей] Режим:', mode, '| Загрузка', scriptToLoad);

  var script = document.createElement('script');
  script.src = scriptToLoad;
  script.async = false;
  script.onload = function () {
    if (typeof window.initMuseumTour === 'function') {
      window.initMuseumTour();
    } else {
      bootFallback();
    }
  };
  script.onerror = function () {
    console.error('[Музей] Не удалось загрузить', scriptToLoad, '— запускаем ядро напрямую.');
    bootFallback();
  };
  document.head.appendChild(script);

  // Если по какой-то причине ни onload, ни onerror не сработали
  setTimeout(function () {
    if (window.MuseumApp && window.MuseumApp.State && !window.MuseumApp.State.initialized) {
      bootFallback();
    }
  }, 2500);
})();
