// app-mobile.js — обёртка мобильного режима (вся логика в museum-core/ui/scene/vr)
(function () {
  'use strict';
  window.initMuseumTour = function () {
    if (window.MuseumApp && window.MuseumApp.init) {
      window.MuseumApp.init('mobile');
    } else {
      console.error('[Музей] MuseumApp не найден. Проверьте подключение museum-core.js');
    }
  };
})();
