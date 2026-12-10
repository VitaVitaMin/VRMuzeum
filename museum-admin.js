/* =============================================================================
   museum-admin.js — админ-модуль: свободная раскладка и каталог файлов
   -----------------------------------------------------------------------------
   Включается флагом в config.js:  admin: { enabled: true }
     ?admin=1  — включить принудительно, ?admin=0 — выключить принудительно
     ?adminArr=1 — сразу открыть панель и режим свободного перемещения

   Возможности:
     • Свободное перемещение: захватите янтарный/голубой маркер мышью или
       пальцем, вращайте обзор (тяните / свайп / стрелки) — маркер следует
       за центром взгляда. Отпустите — координаты записаны.
     • Экспонаты: добавление из файлов assets/ (автосписок), добавление по
       названию, переименование, перенос в другой зал, удаление.
       Один экспонат — в одной комнате.
     • Залы: добавление/удаление, смена панорамы и поворота из assets/.
     • Переходы (ссылки): добавление/удаление/перенос между залами.
     • Файлы: автокаталог assets/ (новые файлы видны без перезагрузки),
       загрузка и удаление файлов.
     • «💾 Сохранить раскладку» — пишет config.js (через node server.js),
       без сервера скачает config.js.

   УБРАТЬ МОДУЛЬ: удалить <script src="museum-admin.js"> в index.html
   и поле admin в config.js (+ блок CSS «Админ-модуль»). Всё остальное
   (музей, VR, обучение) работает без него.
   ============================================================================= */
(function () {
  'use strict';

  // ── Глобальные ссылки ─────────────────────────────────────────────────────
  var M = null, State = null, UI = null, Scene = null;
  var THREE = window.THREE;

  var A = {
    init: false,
    open: false,      // панель открыта
    dragMode: false,  // свободное перемещение включено
    drag: null,       // активный drag: { id, kind, wrap, dist, data, lastPos }
    changed: {},      // id -> "x y z": позиции, которые реально изменил пользователь
    files: null,      // каталог assets/
    filesAvail: false,
    savePending: false,
    importing: false,
    el: {},
    idSeq: 0,
    autoImport: (function () {
      try {
        var v = localStorage.getItem('vrmuseum.admin.autoimport.v1');
        return v === null ? true : v === '1';
      } catch (e) { return true; }
    })()
  };

  var API = {
    config: '/api/admin/config',
    assets: '/api/admin/assets',
    upload: '/api/admin/assets/upload',
    del: '/api/admin/assets/delete'
  };
  var IMG_EXT = /\.(jpe?g|png|webp|avif|svg)$/i;
  var GRAB_DOT = 0.94;   // cos(~18°) — зона захвата маркера

  // ── Утилиты ───────────────────────────────────────────────────────────────
  function cfg() { return window.CONFIG; }

  function isAdminEnabled() {
    var q = null;
    try { q = new URLSearchParams(location.search); } catch (e) {
      q = {}; q.get = function () { return null; };
    }
    if (q.get('admin')) return q.get('admin') !== '0';
    try {
      var a = cfg().admin || {};
      return a.enabled !== false;
    } catch (e) { return true; }
  }

  function isLocal() {
    try {
      var h = location.hostname;
      return h === 'localhost' || h === '127.0.0.1' || h === '';
    } catch (e) { return false; }
  }

  function safeUrl(p) {
    return String(p || '').split('/').map(encodeURIComponent).join('/');
  }

  function fmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' Б';
    if (n < 1048576) return Math.round(n / 1024) + ' КБ';
    return (n / 1048576).toFixed(1) + ' МБ';
  }

  function posParts(p) {
    var a = String(p || '0 0 -3').split(/\s+/).map(parseFloat);
    return { x: isFinite(a[0]) ? a[0] : 0, y: isFinite(a[1]) ? a[1] : 0, z: isFinite(a[2]) ? a[2] : -3 };
  }

  function posStr(v) {
    return v.x.toFixed(2) + ' ' + v.y.toFixed(2) + ' ' + v.z.toFixed(2);
  }

  // Зал, выбранный во вкладке «Экспонаты» (или текущий, если вкладки ещё нет)
  function selRoomId() {
    if (A.el.roomSel && A.el.roomSel.value && cfg().rooms[A.el.roomSel.value]) {
      return A.el.roomSel.value;
    }
    return State.roomId || cfg().startRoom || Object.keys(cfg().rooms)[0];
  }
  function selRoom() { return cfg().rooms[selRoomId()]; }

  function toast(msg, type, dur) {
    if (M && M.UI && M.UI.toast) M.UI.toast(msg, type || 'info', dur);
  }

  function apiGet(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { throw new Error('HTTP ' + r.status); });
    });
  }

  function apiPost(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { throw new Error('HTTP ' + r.status); });
    });
  }

  function lookControls() {
    if (!State || !State.cameraEl || !State.cameraEl.components) return null;
    return State.cameraEl.components['look-controls'] || null;
  }

  function camDir() {
    if (!State.camera) return null;
    return State.camera.getWorldDirection(new THREE.Vector3());
  }

  // Точка на сфере по текущему взгляду (для новых экспонатов/переходов)
  function gazePoint(dist) {
    var d = camDir();
    if (!d) return { x: 0, y: 0, z: -(dist || 3.5) };
    return { x: d.x * (dist || 3.5), y: d.y * (dist || 3.5), z: d.z * (dist || 3.5) };
  }

  function rayFromClient(x, y) {
    var c = State.camera;
    if (!c || !State.sceneEl || !State.sceneEl.canvas) return null;
    var rect = State.sceneEl.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var nx = ((x - rect.left) / rect.width) * 2 - 1;
    var ny = -((y - rect.top) / rect.height) * 2 + 1;
    var v = new THREE.Vector3(nx, ny, 0.5).unproject(c);
    var camPos = new THREE.Vector3();
    c.getWorldPosition(camPos);
    v.sub(camPos).normalize();
    return v;
  }

  function uniqueRoomId() {
    var n = 1;
    while (cfg().rooms['room' + n]) n++;
    return 'room' + n;
  }

  function uniqueLinkId() {
    A.idSeq++;
    return 'lk' + A.idSeq + '_' + Date.now().toString(36).slice(-4);
  }

  function uniqueExId() {
    A.idSeq++;
    var id = 'ex' + A.idSeq + '_' + Date.now().toString(36).slice(-4);
    while (findExhibitById(id)) id = 'ex' + (++A.idSeq) + '_' + Date.now().toString(36).slice(-4);
    return id;
  }

  function findExhibitById(id) {
    var found = null;
    Object.keys(cfg().rooms).forEach(function (rid) {
      (cfg().rooms[rid].exhibits || []).forEach(function (ex) {
        if (ex.id === id) found = ex;
      });
    });
    return found;
  }

  function exhibitRoomId(id) {
    var found = null;
    Object.keys(cfg().rooms).forEach(function (rid) {
      if ((cfg().rooms[rid].exhibits || []).some(function (e) { return e.id === id; })) found = rid;
    });
    return found;
  }

  function currentRoom() { return selRoom(); }

  // Маркерные обёртки сцены: экспонаты ВСЕХ комнат + переходы выбранной.
  // Сцена отрисовывает только текущую комнату, но после переноса в конфиг
  // экспонат должен остаться и «видимым» в списке, и в памяти.
  function roomMarkerWraps() {
    var sel = '#exhibits-container [data-marker-kind], #links-container [data-marker-kind]';
    return M.$$ ? M.$$(sel) : document.querySelectorAll(sel);
  }

  // ── HTTP: файлы ───────────────────────────────────────────────────────────
  function loadFiles() {
    if (!isLocal()) {
      A.filesAvail = false;
      A.files = null;
      renderFiles();
      return;
    }
    apiGet(API.assets).then(function (d) {
      if (d && d.ok) {
        A.files = d.files || [];
        A.filesAvail = true;
        // Автоимпорт новых файлов в экспонаты (если модуль инициализирован)
        if (A.init && A.autoImport) autoImport();
      } else { A.filesAvail = false; A.files = null; }
      renderFiles();
      refreshPanoOptions();
    }).catch(function () {
      A.filesAvail = false;
      A.files = null;
      renderFiles();
    });
  }

  function uploadFile(file, cb) {
    if (!A.filesAvail) {
      toast('Загрузка файлов требует сервер:  node server.js', 'error');
      if (cb) cb(null);
      return;
    }
    var fr = new FileReader();
    fr.onload = function () {
      var b64 = String(fr.result || '').split(',')[1] || '';
      apiPost(API.upload, { name: file.name, data: b64 }).then(function (d) {
        if (d && d.ok) {
          toast('Файл загружен в assets/: ' + file.name, 'success');
          loadFiles();
        } else {
          toast((d && d.error) || 'Ошибка загрузки ' + file.name, 'error');
        }
        if (cb) cb(d && d.ok ? d.name : null);
      }).catch(function (e) {
        toast('Ошибка сети: ' + e.message, 'error');
        if (cb) cb(null);
      });
    };
    fr.onerror = function () { toast('Не удалось прочитать файл', 'error'); if (cb) cb(null); };
    fr.readAsDataURL(file);
  }

  function deleteFile(name, cb) {
    apiPost(API.del, { name: name }).then(function (d) {
      if (d && d.ok) {
        // Помним об удалении, чтобы автоимпорт не «воскресил» файл
        try {
          var st = importStore();
          st[name] = true;
          saveImportStore(st);
        } catch (e) { /* ignore */ }
        toast('Файл удалён: ' + name, 'success');
        loadFiles();
      } else {
        toast((d && d.error) || 'Не удалось удалить', 'error');
      }
      if (cb) cb(d && d.ok);
    }).catch(function (e) {
      toast('Ошибка сети: ' + e.message, 'error');
      if (cb) cb(false);
    });
  }

  // ── Автоимпорт: новые файлы assets/ сами становятся экспонатами ──────────
  var IMPORT_KEY = 'vrmuseum.admin.import.v1';

  function basename(p) {
    var s = String(p || '');
    var i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(i + 1) : s;
  }

  function importStore() {
    try {
      var v = JSON.parse(localStorage.getItem(IMPORT_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }

  function saveImportStore(s) {
    try { localStorage.setItem(IMPORT_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
  }

  // Файлы, уже задействованные в конфиге (панорамы + картинки экспонатов)
  function filesReferenced() {
    var used = {};
    var c = cfg();
    Object.keys(c.rooms).forEach(function (rid) {
      var r = c.rooms[rid];
      if (r.panorama) used[basename(r.panorama)] = true;
      (r.exhibits || []).forEach(function (ex) { if (ex.image) used[basename(ex.image)] = true; });
    });
    return used;
  }

  // Сколько раз файл упомянут в конфиге
  function fileRefCount(name) {
    var n = 0;
    var c = cfg();
    Object.keys(c.rooms).forEach(function (rid) {
      var r = c.rooms[rid];
      if (basename(r.panorama) === name) n++;
      (r.exhibits || []).forEach(function (ex) { if (basename(ex.image) === name) n++; });
    });
    return n;
  }

  // Автоимпорт: все файлы assets/, не задействованные в конфиге и не
  // удалённые пользователем, добавляются как экспонаты в выбранный зал
  function autoImport() {
    if (!A.autoImport || !A.files || !A.files.length) return;
    var used = filesReferenced();
    var removed = importStore();
    var toAdd = A.files.filter(function (f) {
      if (!IMG_EXT.test(f.name)) return false;
      if (used[f.name] || removed[f.name]) return false;
      return true;
    });
    if (!toAdd.length) return;

    var rid = selRoomId();
    var room = cfg().rooms[rid];
    if (!room) return;
    room.exhibits = room.exhibits || [];
    var start = room.exhibits.length;

    toAdd.forEach(function (f, i) {
      var idx = start + i;
      // Золотой угол — новые маркеры равномерно раскладываются по кругу
      var ang = idx * 137.508 * Math.PI / 180;
      var r = 3.6;
      room.exhibits.push({
        id: uniqueExId(),
        title: f.name.replace(IMG_EXT, '').replace(/[_\-.]+/g, ' ').trim() || f.name,
        category: 'Свободный экспонат',
        year: String(new Date().getFullYear()),
        author: '',
        description: 'Описание заполняется в config.js.',
        fact: '',
        image: 'assets/' + f.name,
        position: posStr({ x: Math.sin(ang) * r, y: 0.1, z: -Math.cos(ang) * r })
      });
    });

    markDirty();
    renderOrGo(rid);
    refreshAll();
    M.sfx && M.sfx.play('open');
    toast('Автоимпорт: ' + toAdd.length + ' нов. файл(а) из assets/ → «' + (room.name || rid) +
      '». Расставьте маркеры и нажмите «💾 Сохранить»', 'success', 5600);
  }


  // ── Изменение конфига (в памяти) ──────────────────────────────────────────
  function markDirty() { A.savePending = true; saveBtnState(); }

  // Перерисовка: если комната — не текущая сцена, делаем полный переход
  // (с загрузкой панорамы), иначе просто перерисовываем маркеры
  function renderOrGo(rid) {
    if (!rid || !cfg().rooms[rid]) return;
    if (rid === State.roomId) Scene.renderRoom(rid);
    else if (Scene.forceRoom) Scene.forceRoom(rid);
    else Scene.goToRoom(rid);
  }

  function addExhibit(title, image, roomId) {
    var rid = roomId || selRoomId();
    var room = cfg().rooms[rid];
    if (!room) return null;
    room.exhibits = room.exhibits || [];
    var p = gazePoint(3.5);
    var ex = {
      id: uniqueExId(),
      title: title || 'Экспонат',
      category: 'Свободный экспонат',
      year: String(new Date().getFullYear()),
      author: '',
      description: 'Описание заполняется в config.js.',
      fact: '',
      image: image || '',
      position: posStr(p)
    };
    room.exhibits.push(ex);
    markDirty();
    renderOrGo(rid);
    refreshAll();
    M.sfx && M.sfx.play('open');
    return ex;
  }

  function removeExhibit(ex) {
    var rid = exhibitRoomId(ex.id);
    if (!rid) return;
    cfg().rooms[rid].exhibits = (cfg().rooms[rid].exhibits || []).filter(function (e) { return e.id !== ex.id; });
    // Не даём автоимпорту «воскрешать» только что удалённый экспонат
    if (ex.image) {
      try {
        var st = importStore();
        st[basename(ex.image)] = true;
        saveImportStore(st);
      } catch (e2) { /* ignore */ }
    }
    markDirty();
    if (rid === State.roomId) Scene.renderRoom(rid);
    refreshAll();
    M.sfx && M.sfx.play('close');
    toast('Экспонат «' + (ex.title || ex.id) + '» удалён', 'info');
  }

  function moveExhibitTo(ex, targetRid) {
    if (!cfg().rooms[targetRid]) return;
    var fromRid = exhibitRoomId(ex.id);
    if (!fromRid || fromRid === targetRid) return;
    var src = cfg().rooms[fromRid];
    var dst = cfg().rooms[targetRid];
    src.exhibits = src.exhibits.filter(function (e) { return e.id !== ex.id; });
    dst.exhibits = dst.exhibits || [];
    dst.exhibits.push(ex);
    markDirty();
    refreshAll();
    toast('«' + ex.title + '» перенесён в «' + dst.name + '» (один экспонат — в одной комнате)', 'info');
    // Авто-переход в целевой зал, чтобы маркер сразу был на сцене
    var p = Scene.forceRoom ? Scene.forceRoom(targetRid) : (Scene.goToRoom ? Scene.goToRoom(targetRid) : null);
    if (p && typeof p.then === 'function') p.then(function () { refreshAll(); }).catch(function () { refreshAll(); });
  }

  function addRoom(name, panorama) {
    var rid = uniqueRoomId();
    var c = cfg();
    var pano = panorama;
    if (!pano) {
      if (A.files && A.files.length && A.files.some(function (f) { return IMG_EXT.test(f.name); })) {
        var firstImg = A.files.filter(function (f) { return IMG_EXT.test(f.name); })[0];
        pano = 'assets/' + firstImg.name;
      } else {
        pano = 'assets/123.jpg';
      }
    }
    c.rooms[rid] = {
      name: name || rid,
      subtitle: 'Новый зал',
      panorama: pano,
      panoramaRotation: '0 -90 0',
      exhibits: [],
      links: []
    };
    if (!c.startRoom || !c.rooms[c.startRoom]) c.startRoom = Object.keys(c.rooms)[0];
    markDirty();
    refreshAll();
    toast('Зал «' + c.rooms[rid].name + '» добавлен — не забудьте «💾 Сохранить»', 'info');
    if (Scene.forceRoom) Scene.forceRoom(rid); else Scene.goToRoom(rid);
  }

  function removeRoom(rid) {
    var c = cfg();
    if (!c.rooms[rid]) return;
    if (Object.keys(c.rooms).length <= 1) {
      toast('Нельзя удалить последний зал', 'error');
      return;
    }
    delete c.rooms[rid];
    Object.keys(c.rooms).forEach(function (rid2) {
      c.rooms[rid2].links = (c.rooms[rid2].links || []).filter(function (l) { return l.target !== rid; });
    });
    if (c.startRoom === rid) c.startRoom = Object.keys(c.rooms)[0];
    markDirty();
    refreshAll();
    if (State.roomId === rid) {
      if (Scene.forceRoom) Scene.forceRoom(Object.keys(c.rooms)[0]);
      else Scene.goToRoom(Object.keys(c.rooms)[0]);
    } else Scene.renderRoom(State.roomId);
    toast('Зал удалён из конфига', 'success');
  }

  function addLink(rid, targetRid) {
    var c = cfg();
    var p = gazePoint(4);
    var link = {
      id: uniqueLinkId(),
      target: targetRid,
      label: 'В «' + ((c.rooms[targetRid] || {}).name || targetRid) + '»',
      position: posStr(p)
    };
    c.rooms[rid].links = c.rooms[rid].links || [];
    c.rooms[rid].links.push(link);
    markDirty();
    renderOrGo(rid);
    refreshAll();
  }

  function removeLink(rid, link) {
    var c = cfg();
    c.rooms[rid].links = (c.rooms[rid].links || []).filter(function (l) { return l.id !== link.id; });
    markDirty();
    renderOrGo(rid);
    refreshAll();
  }

  // ── Свободное перемещение ─────────────────────────────────────────────────
  var rafId = 0;

  function toggleDragMode() {
    if (A.open === false) openPanel();
    A.dragMode = !A.dragMode;
    applyDragMode();
    M.sfx && M.sfx.play('tap');
  }

  function applyDragMode() {
    A.el.dragToggle.classList.toggle('active', A.dragMode);
    A.el.dragToggle.textContent = A.dragMode
      ? '🖐 Перемещение вкл. — тапните «Вкл/Выкл» для снятия'
      : '🖐 Включить свободное перемещение';
    if (A.dragMode) {
      if (UI && UI.closeExhibit) UI.closeExhibit();
      document.body.classList.add('admin-arrange');
      toast('Свободное перемещение: кликните/тапните по маркеру — он «прилипнет» к центру взгляда. Вращайте обзор (мышь/свайп/стрелки), чтобы расставить его. Отпустите — координаты записаны.', 'info', 6000);
    } else {
      document.body.classList.remove('admin-arrange');
      cancelDrag();
    }
  }

  function grabMarker(clientX, clientY) {
    if (!A.dragMode || State.isVRMode || A.drag) return;
    var dir = rayFromClient(clientX, clientY);
    if (!dir) return;
    var wraps = roomMarkerWraps();
    var best = null, bestDot = GRAB_DOT;
    for (var i = 0; i < wraps.length; i++) {
      var wrap = wraps[i];
      // Позиция берётся из атрибута position: у только что отрисованного
      // маркера object3D.position ещё 0,0,0 (A-Frame применит координаты на
      // следующем тике), и захват стал бы невозможным.
      var p = null;
      var attr = wrap.getAttribute && wrap.getAttribute('position');
      if (attr && isFinite(attr.x) && isFinite(attr.y) && isFinite(attr.z)) {
        p = new THREE.Vector3(attr.x, attr.y, attr.z);
      } else if (wrap.object3D && wrap.object3D.position) {
        p = wrap.object3D.position;
      }
      if (!p) continue;
      var len = p.length();
      if (!len || len > 20) continue;
      var v = new THREE.Vector3(p.x / len, p.y / len, p.z / len);
      var d = dir.dot(v);
      if (d > bestDot) {
        bestDot = d;
        best = { wrap: wrap, dist: len };
      }
    }
    if (!best) return;

    // Найти данные в конфиге. Сцена всегда рисует текущую комнату (State.roomId).
    var markerId = best.wrap.dataset.markerId;
    var kind = best.wrap.dataset.markerKind;
    var room = cfg().rooms[State.roomId];
    var data = null;
    if (room) {
      if (kind === 'link') data = (room.links || []).filter(function (l) { return l.id === markerId; })[0];
      else data = (room.exhibits || []).filter(function (e) { return e.id === markerId; })[0];
    }
    if (!data) {
      toast('Маркер «' + markerId + '» не найден в конфиге', 'error');
      return;
    }

    State.suppressClickUntil = M.now ? M.now() + 700 : 0;
    A.drag = {
      id: markerId,
      kind: kind,
      wrap: best.wrap,
      dist: best.dist,
      data: data,
      lastPos: String(data.position || '')
    };
    best.wrap.setAttribute('scale', '1.2 1.2 1.2');
    updateCoord();
    startFollow();
  }

  function startFollow() {
    cancelAnimationFrame(rafId);
    var step = function () {
      if (!A.drag) return;
      var dir = camDir();
      if (dir) {
        var p = posStr({ x: dir.x * A.drag.dist, y: dir.y * A.drag.dist, z: dir.z * A.drag.dist });
        A.drag.lastPos = p;
        A.drag.wrap.setAttribute('position', p);
        updateCoord();
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
  }

  function cancelDrag() {
    if (!A.drag) { cancelAnimationFrame(rafId); return; }
    var d = A.drag;
    A.drag = null;
    cancelAnimationFrame(rafId);
    d.wrap.setAttribute('scale', '1 1 1');
    var changed = d.lastPos && String(d.data.position || '') !== d.lastPos;
    if (changed) {
      d.data.position = d.lastPos;
      // Помечаем: позицию реально изменил пользователь (для save)
      A.changed[d.id] = d.lastPos;
      markDirty();
    }
    refreshExhibitList();
    updateCoordIdle();
    M.sfx && M.sfx.play('tap');
    if (changed) toast('Положение «' + d.data.id + '» обновлено — «💾 Сохранить»', 'info', 2200);
  }

  function updateCoord() {
    var el = A.el.coord;
    if (!el) return;
    if (!A.drag) { el.textContent = 'Маркер не захвачен'; return; }
    el.textContent = A.drag.id + ' · ' + A.drag.lastPos;
  }

  function updateCoordIdle() {
    updateCoord();
  }

  // ── Панель: DOM ────────────────────────────────────────────────────────────
  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        if (k === 'class') n.className = props[k];
        else if (k === 'text') n.textContent = props[k];
        else if (k === 'html') n.innerHTML = props.html;
        else n.setAttribute(k, props[k]);
      });
    }
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function makeBtn(text, cls, title) {
    var b = el('button', { class: cls, type: 'button', text: text, title: title || '' });
    return b;
  }

  function buildDom() {
    // Кнопка
    var btn = el('button', { id: 'admin-btn', type: 'button', title: 'Панель раскладки и файлов' });
    btn.textContent = '📦 Раскладка';
    document.body.appendChild(btn);
    A.el.btn = btn;

    // Панель
    var panel = el('section', { id: 'admin-panel', 'aria-label': 'Раскладка и файлы', 'aria-hidden': 'true' });

    var head = el('div', { class: 'admin-head' });
    var hcopy = el('div', null, [
      el('div', { class: 'admin-eyebrow', text: 'Админ-модуль' }),
      el('h2', { text: 'Раскладка и файлы' })
    ]);
    var hbtns = el('div', { class: 'admin-head-actions' });
    A.el.save = makeBtn('💾 Сохранить раскладку', 'admin-primary');
    A.el.close = makeBtn('✕', 'admin-close', 'Закрыть панель');
    hbtns.appendChild(A.el.save);
    hbtns.appendChild(A.el.close);
    head.appendChild(hcopy);
    head.appendChild(hbtns);
    panel.appendChild(head);

    // Вкладки
    var tabs = el('div', { class: 'admin-tabs' });
    var tEx = makeBtn('🏺 Экспонаты', 'admin-tab active');
    var tR = makeBtn('🏛 Залы', 'admin-tab');
    var tF = makeBtn('🖼 Файлы', 'admin-tab');
    tabs.appendChild(tEx); tabs.appendChild(tR); tabs.appendChild(tF);
    panel.appendChild(tabs);

    var content = el('div', { class: 'admin-content' });
    content.appendChild(buildExhibitTab());
    content.appendChild(buildRoomsTab());
    content.appendChild(buildFilesTab());
    panel.appendChild(content);
    document.body.appendChild(panel);

    A.el.panel = panel;
    A.el.tabs = [tEx, tR, tF];
    A.el.content = content;

    // События
    A.el.save.addEventListener('click', saveLayout);
    A.el.close.addEventListener('click', closePanel);
    tEx.addEventListener('click', function () { switchTab(0); });
    tR.addEventListener('click', function () { switchTab(1); });
    tF.addEventListener('click', function () { switchTab(2); loadFiles(); });
    btn.addEventListener('click', function () {
      if (A.open) closePanel(); else openPanel();
    });
  }

  // ── Вкладка «Экспонаты» ───────────────────────────────────────────────────
  function buildExhibitTab() {
    var sec = el('div', { class: 'admin-tabsec active', 'data-tab': 'ex' });

    var roomRow = el('div', { class: 'admin-roomrow' });
    A.el.roomSel = el('select', { class: 'admin-room-select', id: 'admin-room-select' });
    roomRow.appendChild(el('label', { class: 'admin-roomlbl', text: 'Зал:' }));
    roomRow.appendChild(A.el.roomSel);
    sec.appendChild(roomRow);

    A.el.dragToggle = makeBtn('🖐 Включить свободное перемещение', 'admin-drag-toggle');
    sec.appendChild(A.el.dragToggle);

    A.el.coord = el('div', { class: 'admin-coord', text: 'Маркер не захвачен' });
    sec.appendChild(A.el.coord);

    sec.appendChild(el('p', {
      class: 'admin-note',
      text: 'Перетащите янтарный маркер экспоната (или голубой — перехода) мышью/пальцем: кликните по нему, затем вращайте обзор — маркер следует за центром взгляда. Стрелки ← → ↑ ↓ вращают обзор (Shift — быстрее). Один экспонат — в одной комнате.'
    }));

    var forms = el('div', { class: 'admin-formrow' });
    A.el.fileBtn = makeBtn('🖼 Из файла…', 'admin-ghost');
    A.el.fileInput = el('input', { type: 'file', accept: 'image/*', multiple: 'multiple' });
    A.el.fileInput.style.display = 'none';
    var nameInput = el('input', { type: 'text', class: 'admin-text', placeholder: 'Название экспоната без файла:' });
    A.el.exNameInput = nameInput;
    A.el.exAdd = makeBtn('＋ Добавить', 'admin-ghost');
    forms.appendChild(A.el.fileBtn);
    forms.appendChild(A.el.fileInput);
    forms.appendChild(nameInput);
    forms.appendChild(A.el.exAdd);
    sec.appendChild(forms);

    A.el.exList = el('div', { class: 'admin-exlist' });
    sec.appendChild(A.el.exList);

    // События
    A.el.roomSel.addEventListener('change', function () {
      var rid = A.el.roomSel.value;
      if (!cfg().rooms[rid]) return;
      var p = Scene.forceRoom ? Scene.forceRoom(rid) : (Scene.goToRoom ? Scene.goToRoom(rid) : null);
      var refresh = function () { refreshExhibitList(); refreshRoomsList(); };
      if (p && typeof p.then === 'function') p.then(refresh).catch(refresh);
      else refresh();
    });
    A.el.dragToggle.addEventListener('click', toggleDragMode);
    A.el.fileBtn.addEventListener('click', function () { A.el.fileInput.click(); });
    A.el.fileInput.addEventListener('change', function () {
      var files = Array.prototype.slice.call(A.el.fileInput.files || []);
      files.forEach(function (f) {
        var base = f.name.replace(IMG_EXT, '').replace(/[_\-.]+/g, ' ').trim();
        uploadFile(f, function (ok) {
          if (ok) addExhibit(base || f.name, 'assets/' + f.name);
        });
      });
      A.el.fileInput.value = '';
    });
    A.el.exAdd.addEventListener('click', function () {
      var t = A.el.exNameInput.value.trim();
      A.el.exNameInput.value = '';
      addExhibit(t || null, '');
    });
    A.el.exNameInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') A.el.exAdd.click();
    });
    return sec;
  }

  function refreshExhibitList() {
    if (!A.el.exList) return;
    A.el.exList.innerHTML = '';
    var room = currentRoom();
    if (!room) return;
    (room.exhibits || []).forEach(function (ex) {
      A.el.exList.appendChild(exhibitRow(ex));
    });
    if (!(room.exhibits || []).length) {
      A.el.exList.appendChild(el('p', { class: 'admin-note', text: 'В этом зале пока нет экспонатов.' }));
    }
  }

  function exhibitRow(ex) {
    var roomSel = el('select', { class: 'admin-room-move', title: 'Переместить в зал' });
    Object.keys(cfg().rooms).forEach(function (rid) {
      var o = el('option', { value: rid, text: cfg().rooms[rid].name });
      roomSel.appendChild(o);
    });
    roomSel.value = selRoomId();
    if (roomSel.selectedIndex < 0) roomSel.value = State.roomId;

    var posInput = el('input', {
      type: 'text', class: 'admin-text admin-pos',
      value: posStr(posParts(ex.position)), placeholder: 'x y z', title: 'Координаты x y z'
    });
    posInput.addEventListener('change', function () {
      ex.position = posStr(posParts(posInput.value));
      markDirty();
      Scene.renderRoom(State.roomId);
      M.sfx && M.sfx.play('tap');
    });

    var snap = makeBtn('🎯', 'admin-snap', 'Показать маркер (повернуть к нему обзор)');
    snap.addEventListener('click', function () {
      var wrap = document.querySelector('#exhibits-container [data-marker-id="' + ex.id + '"]');
      if (!wrap || !wrap.object3D) { toast('Зайдите в зал экспоната, чтобы показать маркер', 'info'); return; }
      snapToPosition(wrap.object3D.position);
    });

    var del = makeBtn('✕', 'admin-danger', 'Удалить экспонат');
    del.addEventListener('click', function () {
      if (!window.confirm('Удалить экспонат «' + (ex.title || ex.id) + '»?')) return;
      removeExhibit(ex);
    });

    var nameInput = el('input', { type: 'text', class: 'admin-text admin-name', value: ex.title || ex.id });
    nameInput.addEventListener('change', function () {
      ex.title = nameInput.value.trim() || ex.id;
      markDirty();
      Scene.renderRoom(State.roomId);
      refreshAll();
    });

    var thumb = el('img', { class: 'admin-thumb', src: ex.image ? safeUrl(ex.image) : '', alt: '' });
    thumb.onerror = function () { thumb.style.display = 'none'; };

    var mid = el('div', { class: 'admin-exmid' }, [
      nameInput,
      el('div', { class: 'admin-exmeta', text: ex.id + ' · ' + (ex.image || 'без файла') })
    ]);

    var row = el('div', { class: 'admin-exrow' }, [
      thumb, mid, posInput, roomSel, snap, del
    ]);
    roomSel.addEventListener('change', function () { moveExhibitTo(ex, roomSel.value); });
    return row;
  }

  function snapToPosition(p) {
    var LC = lookControls();
    if (!LC) return;
    var len = p.length();
    if (!len) return;
    LC.yawObject.rotation.y = Math.atan2(-p.x, -p.z);
    LC.pitchObject.rotation.x = M.clamp ? M.clamp(Math.asin(p.y / len), -1.5, 1.5) : Math.asin(p.y / len);
    M.sfx && M.sfx.play('tap');
  }

  // ── Вкладка «Залы» ────────────────────────────────────────────────────────
  function buildRoomsTab() {
    var sec = el('div', { class: 'admin-tabsec', 'data-tab': 'rooms' });
    sec.appendChild(el('p', {
      class: 'admin-note',
      text: 'Залы: название, подзаголовок, панорама и поворот из assets/. Переходы (голубые маркеры) управляются здесь же. Все изменения — до «💾 Сохранить раскладку».'
    }));
    A.el.roomsList = el('div', { class: 'admin-roomslist' });
    sec.appendChild(A.el.roomsList);

    var addRow = el('div', { class: 'admin-formrow' });
    var rName = el('input', { type: 'text', class: 'admin-text', placeholder: 'Название нового зала:' });
    var rPano = el('select', { class: 'admin-room-select admin-pano-select' });
    rPano.dataset.refresh = '1';
    var addBtn = makeBtn('＋ Добавить зал', 'admin-ghost');
    addRow.appendChild(rName);
    addRow.appendChild(rPano);
    addRow.appendChild(addBtn);
    sec.appendChild(addRow);

    addBtn.addEventListener('click', function () {
      var name = rName.value.trim();
      if (!name) { toast('Введите название зала', 'error'); return; }
      rName.value = '';
      addRoom(name, rPano.value || undefined);
    });
    rName.addEventListener('keydown', function (e) { if (e.key === 'Enter') addBtn.click(); });
    A.el.addRoomPano = rPano;
    return sec;
  }

  function refreshRoomsList() {
    if (!A.el.roomsList) return;
    A.el.roomsList.innerHTML = '';
    Object.keys(cfg().rooms).forEach(function (rid) {
      A.el.roomsList.appendChild(roomRow(rid));
    });
  }

  function roomRow(rid) {
    var room = cfg().rooms[rid];
    var links = room.links || [];

    var nameInput = el('input', { type: 'text', class: 'admin-text admin-roomname', value: room.name || rid });
    nameInput.addEventListener('change', function () {
      room.name = nameInput.value.trim() || rid;
      markDirty();
      if (rid === State.roomId) {
        var t = document.getElementById('room-title');
        if (t) t.textContent = room.name;
        Scene.renderRoom(rid);
      }
      refreshRoomsList();
      UI && UI.buildRoomsPanel && UI.buildRoomsPanel();
    });

    var subInput = el('input', { type: 'text', class: 'admin-text admin-sub', placeholder: 'Подзаголовок', value: room.subtitle || '' });
    subInput.addEventListener('change', function () {
      room.subtitle = subInput.value;
      markDirty();
      if (rid === State.roomId) Scene.renderRoom(rid);
    });

    var panoSel = panoSelect(room.panorama);
    panoSel.addEventListener('change', function () {
      if (!panoSel.value) return;
      room.panorama = panoSel.value;
      markDirty();
      if (rid === State.roomId) {
        if (Scene.fadeTo && Scene.setSky) {
          Scene.fadeTo(1, 180)
            .then(function () { return Scene.setSky(room); })
            .then(function () {
              Scene.renderRoom(rid);
              return Scene.fadeTo(0, 340);
            });
        } else if (Scene.setSky) {
          var skyP = Scene.setSky(room);
          if (skyP && skyP.then) skyP.then(function () { Scene.renderRoom(rid); });
          else Scene.renderRoom(rid);
        } else {
          Scene.renderRoom(rid);
        }
      }
      toast('Панорама зала «' + room.name + '» изменена — «💾 Сохранить»', 'info');
    });

    var rotSel = el('select', { class: 'admin-room-select admin-pano-rot' });
    [['0 -90 0', 'поворот 0°'], ['0 0 0', '0°'], ['0 45 0', '45°'], ['0 90 0', '90°'], ['0 180 0', '180°'], ['0 270 0', '270°']]
      .forEach(function (o) { rotSel.appendChild(el('option', { value: o[0], text: o[1] })); });
    rotSel.value = room.panoramaRotation || '0 -90 0';
    if (rotSel.selectedIndex < 0) rotSel.value = '0 -90 0';
    rotSel.addEventListener('change', function () {
      room.panoramaRotation = rotSel.value;
      markDirty();
      if (rid === State.roomId) {
        try {
          var sky = document.getElementById('sky-pano');
          if (sky) sky.setAttribute('rotation', rotSel.value);
        } catch (e) { /* ignore */ }
      }
    });

    var del = makeBtn('✕', 'admin-danger', 'Удалить зал');
    del.addEventListener('click', function () {
      if (!window.confirm('Удалить зал «' + (room.name || rid) + '» со всеми его экспонатами и переходами?')) return;
      removeRoom(rid);
    });

    // Переходы
    var linkSec = el('div', { class: 'admin-linksec' });
    linkSec.appendChild(el('div', { class: 'admin-linktitle', text: '🔗 Переходы (' + links.length + ')' }));
    links.forEach(function (lk) {
      var tgt = el('select', { class: 'admin-room-select admin-link-target' });
      Object.keys(cfg().rooms).forEach(function (rid2) {
        if (rid2 === rid) return;
        tgt.appendChild(el('option', { value: rid2, text: cfg().rooms[rid2].name || rid2 }));
      });
      tgt.value = lk.target;
      if (tgt.selectedIndex < 0) tgt.value = Object.keys(cfg().rooms).filter(function (r) { return r !== rid; })[0] || '';

      var posIn = el('input', {
        type: 'text', class: 'admin-text admin-pos',
        value: posStr(posParts(lk.position)), title: 'Координаты перехода'
      });
      posIn.addEventListener('change', function () {
        lk.position = posStr(posParts(posIn.value));
        markDirty();
        Scene.renderRoom(rid);
      });

      var ldel = makeBtn('✕', 'admin-danger', 'Удалить переход');
      ldel.addEventListener('click', function () {
        if (!window.confirm('Удалить переход «' + lk.label + '»?')) return;
        removeLink(rid, lk);
      });

      linkSec.appendChild(el('div', { class: 'admin-linkrow' }, [
        el('span', { class: 'admin-link-label', text: lk.label }),
        tgt, posIn, ldel
      ]));
      tgt.addEventListener('change', function () {
        lk.target = tgt.value;
        lk.label = 'В «' + (cfg().rooms[tgt.value] || {}).name + '»';
        markDirty();
        Scene.renderRoom(rid);
        refreshRoomsList();
      });
    });

    var addLinkBtn = makeBtn('＋ Переход', 'admin-ghost admin-mini');
    addLinkBtn.addEventListener('click', function () {
      var others = Object.keys(cfg().rooms).filter(function (r) { return r !== rid; });
      if (!others.length) { toast('Добавьте второй зал, чтобы создать переход', 'info'); return; }
      addLink(rid, others[0]);
    });
    linkSec.appendChild(addLinkBtn);

    var top = el('div', { class: 'admin-roomrow' }, [nameInput, del]);
    var box = el('div', { class: 'admin-roomrow-stack' }, [
      top,
      subInput,
      el('div', { class: 'admin-formrow' }, [el('label', { class: 'admin-panolabel', text: 'Панорама:' }), panoSel, rotSel]),
      el('div', { class: 'admin-exmeta', text: (room.exhibits || []).length + ' экспонатов' }),
      linkSec
    ]);
    return box;
  }

  function panoSelect(currentValue) {
    var sel = el('select', { class: 'admin-room-select' });
    var paths = [];
    if (A.files) {
      A.files.forEach(function (f) {
        if (IMG_EXT.test(f.name)) paths.push('assets/' + f.name);
      });
    }
    if (currentValue && paths.indexOf(currentValue) === -1) paths.push(currentValue);
    if (!paths.length) paths.push(currentValue || 'assets/123.jpg');
    paths.forEach(function (p) {
      sel.appendChild(el('option', { value: p, text: p.replace(/^assets\//, '') }));
    });
    sel.value = currentValue || paths[0];
    sel.dataset.refresh = sel.value === '' ? '1' : '';
    return sel;
  }

  function refreshPanoOptions() {
    // Пересобираем селекты панорам во вкладке «Залы» и в строке добавления зала
    if (A.el.addRoomPano && A.files) {
      var paths = A.files.filter(function (f) { return IMG_EXT.test(f.name); }).map(function (f) { return 'assets/' + f.name; });
      if (!paths.length) paths.push('assets/123.jpg');
      var cur = A.el.addRoomPano.value;
      A.el.addRoomPano.innerHTML = '';
      paths.forEach(function (p) { A.el.addRoomPano.appendChild(el('option', { value: p, text: p.replace(/^assets\//, '') })); });
      A.el.addRoomPano.value = cur && paths.indexOf(cur) !== -1 ? cur : paths[0];
    }
    refreshRoomsList();
  }

  // ── Вкладка «Файлы» ───────────────────────────────────────────────────────
  function buildFilesTab() {
    var sec = el('div', { class: 'admin-tabsec', 'data-tab': 'files' });

    var upRow = el('div', { class: 'admin-formrow' });
    var upBtn = makeBtn('⬆ Загрузить файлы', 'admin-ghost');
    var upInput = el('input', { type: 'file', accept: 'image/*', multiple: 'multiple' });
    upInput.style.display = 'none';
    var refreshBtn = makeBtn('⟳ Обновить', 'admin-ghost');
    upRow.appendChild(upBtn);
    upRow.appendChild(upInput);
    upRow.appendChild(refreshBtn);
    sec.appendChild(upRow);

    var autoRow = el('div', { class: 'admin-formrow' });
    A.el.autoImportChk = el('input', { type: 'checkbox', class: 'admin-chk', id: 'admin-autoimport' });
    A.el.autoImportChk.checked = A.autoImport;
    autoRow.appendChild(A.el.autoImportChk);
    autoRow.appendChild(el('label', { class: 'admin-panolabel', for: 'admin-autoimport', text: 'автоимпорт новых файлов в экспонаты' }));
    var importAllBtn = makeBtn('⚡ Импортировать все сразу', 'admin-ghost');
    autoRow.appendChild(importAllBtn);
    sec.appendChild(autoRow);

    sec.appendChild(el('p', {
      class: 'admin-note',
      text: 'Закинули файлы в папку assets/ — они автоматически появятся в списке и станут экспонатами выбранного зала (можно расставить и «💾 Сохранить»). Загрузка/удаление — через node server.js. Файл, использованный в конфиге, удалить нельзя.'
    }));

    A.el.filesList = el('div', { class: 'admin-fileslist' });
    sec.appendChild(A.el.filesList);

    upBtn.addEventListener('click', function () { upInput.click(); });
    upInput.addEventListener('change', function () {
      Array.prototype.slice.call(upInput.files || []).forEach(function (f) { uploadFile(f); });
      upInput.value = '';
    });
    refreshBtn.addEventListener('click', loadFiles);
    A.el.autoImportChk.addEventListener('change', function () {
      A.autoImport = A.el.autoImportChk.checked;
      try { localStorage.setItem('vrmuseum.admin.autoimport.v1', A.autoImport ? '1' : '0'); } catch (e) { /* ignore */ }
      if (A.autoImport) autoImport();
      else toast('Автоимпорт выключен', 'info');
    });
    importAllBtn.addEventListener('click', function () {
      var before = exhibitCountInSelRoom();
      autoImport();
      toast(
        exhibitCountInSelRoom() - before > 0
          ? 'Импорт выполнен — расставьте маркеры и «💾 Сохранить»'
          : 'Новых файлов для импорта нет', 'info');
    });
    return sec;
  }

  function exhibitCountInSelRoom() {
    var r = selRoom();
    return r ? (r.exhibits || []).length : 0;
  }

  function renderFiles() {
    if (!A.el.filesList) return;
    A.el.filesList.innerHTML = '';
    if (!A.filesAvail) {
      A.el.filesList.appendChild(el('p', {
        class: 'admin-note',
        text: 'Список файлов недоступен. Для каталога, загрузки и удаления файлов запустите: node server.js (порт 3000). Панорамы в конфиге можно указать вручную.'
      }));
      return;
    }
    if (!A.files.length) {
      A.el.filesList.appendChild(el('p', { class: 'admin-note', text: 'В assets/ нет файлов.' }));
      return;
    }
    A.files.forEach(function (f) {
      var used = f.used;
      var img = el('img', { class: 'admin-thumb', src: safeUrl('assets/' + f.name), alt: f.name });
      img.onerror = function () { img.style.display = 'none'; };
      var mid = el('div', { class: 'admin-exmid' }, [
        el('div', { class: 'admin-filename', text: f.name, title: f.name }),
        el('div', { class: 'admin-exmeta', text: fmtSize(f.size) + (used ? ' · используется в конфиге' : '') })
      ]);
      var addEx = makeBtn('＋ экспонат', 'admin-ghost admin-mini', 'Добавить этот файл как экспонат в выбранный зал');
      addEx.addEventListener('click', function () {
        var base = f.name.replace(IMG_EXT, '').replace(/[_\-.]+/g, ' ').trim();
        addExhibit(base || f.name, 'assets/' + f.name);
      });
      var del = makeBtn('✕', 'admin-danger', used ? 'Файл используется в конфиге' : 'Удалить файл');
      del.disabled = !!used;
      del.addEventListener('click', function () {
        if (!window.confirm('Удалить файл ' + f.name + ' из assets/?')) return;
        deleteFile(f.name);
      });
      A.el.filesList.appendChild(el('div', { class: 'admin-filerow' + (used ? ' is-used' : '') }, [img, mid, addEx, del]));
    });
  }

  // ── Сохранение ─────────────────────────────────────────────────────────────
  function saveBtnState() {
    A.el.save.textContent = A.savePending ? '💾 Сохранить раскладку*' : '💾 Сохранить раскладку';
    A.el.save.classList.toggle('dirty', A.savePending);
  }

  function syncPositionsFromScene() {
    // Позиции уже записаны прямо в конфиг там, где их меняют (drag в cancelDrag,
    // поле «x y z» у экспоната, поле у перехода) — поэтому здесь НЕ перечитываем
    // object3D: у только что отрисованных маркеров A-Frame ещё не применил
    // position к three.js (object3D = 0,0,0), и старая логика сносила всю
    // расстановку зала. Сохраняем только те id, которые пользователь реально
    // двигал в этой сессии (страховка), и очищаем пометки.
    var keys = Object.keys(A.changed);
    if (!keys.length) return;
    keys.forEach(function (id) {
      var p = A.changed[id];
      if (!p) return;
      // Ищем id среди всех залов — экспонат могли перенести между комнатами.
      Object.keys(cfg().rooms).forEach(function (rid) {
        var room = cfg().rooms[rid];
        (room.exhibits || []).forEach(function (e) { if (e.id === id) e.position = p; });
        (room.links || []).forEach(function (l) { if (l.id === id) l.position = p; });
      });
    });
    A.changed = {};
  }

  function saveLayout() {
    if (A.drag) cancelDrag();
    syncPositionsFromScene();
    var c = cfg();
    M.sfx && M.sfx.play('open');

    function done() {
      A.savePending = false;
      saveBtnState();
    }

    if (A.filesAvail && isLocal()) {
      apiPost(API.config, c).then(function (d) {
        if (d && d.ok) {
          window.CONFIG = d.config;
          done();
          refreshAll();
          toast('Раскладка сохранена в config.js ✓', 'success');
          M.sfx && M.sfx.play('done');
        } else {
          toast((d && d.error) || 'Ошибка сохранения', 'error');
        }
      }).catch(function (e) {
        toast('Нет сервера: ' + e.message + '. Скачиваю config.js…', 'error', 5000);
        downloadConfig();
        done();
      });
    } else {
      downloadConfig();
      done();
      toast('Скачайте config.js, замените им файл в проекте и перезапустите сервер', 'info', 5200);
    }
  }

  function downloadConfig() {
    var text =
      '/* Сгенерировано модулем раскладки Виртуального Музея 360. ' +
      'Замените этим содержимым ваш config.js. */\n' +
      'const CONFIG = ' + JSON.stringify(cfg(), null, 2) +
      ';\n\nwindow.CONFIG = CONFIG;\n';
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    a.download = 'config.js';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    }, 100);
  }

  // ── События перетаскивания ────────────────────────────────────────────────
  var _pointerBound = false;

  function bindPointer() {
    var sceneEl = State.sceneEl;
    var canvas = sceneEl && sceneEl.canvas;
    if (!canvas) {
      // Canvas создаётся A-Frame асинхронно — ждём его (до 15 с)
      if (_pointerBound) return;
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        canvas = State.sceneEl && State.sceneEl.canvas;
        if (canvas) {
          clearInterval(t);
          _pointerBound = true;
          bindPointer();
        } else if (tries > 150) clearInterval(t);
      }, 100);
      return;
    }
    _pointerBound = true;

    canvas.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (!A.dragMode) return;
      // Любое нажатие в режиме перемещения не открывает карточки/переходы
      State.suppressClickUntil = M.now ? M.now() + 650 : 0;
      grabMarker(e.clientX, e.clientY);
    }, true);

    canvas.addEventListener('touchstart', function (e) {
      if (!A.dragMode) return;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      State.suppressClickUntil = M.now ? M.now() + 650 : 0;
      grabMarker(t.clientX, t.clientY);
    }, true);

    window.addEventListener('mouseup', function () { if (A.drag) cancelDrag(); }, true);
    window.addEventListener('touchend', function () { if (A.drag) cancelDrag(); }, true);
    window.addEventListener('touchcancel', function () { if (A.drag) cancelDrag(); }, true);

    // Колесо мыши — ближе/дальше (радиус сферы) для захваченного маркера
    canvas.addEventListener('wheel', function (e) {
      if (!A.dragMode || !A.drag) return;
      e.preventDefault();
      var f = e.deltaY > 0 ? 1.06 : 0.94;
      A.drag.dist = M.clamp ? M.clamp(A.drag.dist * f, 1.2, 14) : A.drag.dist * f;
      if (A.drag.wrap && A.drag.wrap.setAttribute) {
        var d = camDir();
        if (d) A.drag.wrap.setAttribute('position',
          posStr({ x: d.x * A.drag.dist, y: d.y * A.drag.dist, z: d.z * A.drag.dist }));
      }
    }, { passive: false });

    // Стрелки — вращение обзора в режиме перемещения
    document.addEventListener('keydown', function (e) {
      if (!A.dragMode || State.isVRMode) return;
      var t = e.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      var LC = lookControls();
      if (!LC) return;
      var step = (e.shiftKey ? 0.04 : 0.015);
      var handled = true;
      switch (e.key) {
        case 'ArrowLeft': LC.yawObject.rotation.y += step; break;
        case 'ArrowRight': LC.yawObject.rotation.y -= step; break;
        case 'ArrowUp': LC.pitchObject.rotation.x = M.clamp ? M.clamp(LC.pitchObject.rotation.x + step, -1.5, 1.5) : LC.pitchObject.rotation.x + step; break;
        case 'ArrowDown': LC.pitchObject.rotation.x = M.clamp ? M.clamp(LC.pitchObject.rotation.x - step, -1.5, 1.5) : LC.pitchObject.rotation.x - step; break;
        default: handled = false;
      }
      if (handled) e.preventDefault();
    }, true);
  }

  // ── Открытие/закрытие панели ──────────────────────────────────────────────
  var autoTimer = 0;

  function startAutoRefresh() {
    stopAutoRefresh();
    autoTimer = setInterval(function () {
      if (A.open && A.filesAvail) loadFiles();
    }, 6000);
  }

  function stopAutoRefresh() {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; }
  }

  function openPanel() {
    if (!A.init) return;
    A.open = true;
    A.el.panel.classList.add('open');
    A.el.panel.setAttribute('aria-hidden', 'false');
    A.el.btn.classList.add('active');
    refreshAll();
    loadFiles();
    startAutoRefresh();
    if (UI && UI.closeExhibit) UI.closeExhibit();
    M.sfx && M.sfx.play('open');
  }

  function closePanel() {
    A.open = false;
    stopAutoRefresh();
    if (A.drag) cancelDrag();
    A.el.panel.classList.remove('open');
    A.el.panel.setAttribute('aria-hidden', 'true');
    A.el.btn.classList.remove('active');
    M.sfx && M.sfx.play('close');
  }

  function switchTab(i) {
    A.el.tabs.forEach(function (t, k) { t.classList.toggle('active', k === i); });
    Array.prototype.forEach.call(A.el.content.children, function (sec, k) {
      sec.classList.toggle('active', k === i);
    });
    if (i === 0) { refreshExhibitList(); }
    if (i === 1) { refreshRoomsList(); refreshPanoOptions(); }
    if (i === 2) { loadFiles(); }
  }

  function refreshAll() {
    refreshRoomSelect();
    refreshExhibitList();
    refreshRoomsList();
    saveBtnState();
    if (UI) {
      if (UI.buildRoomsPanel) UI.buildRoomsPanel();
      if (UI.updateProgress) UI.updateProgress();
    }
  }

  function refreshRoomSelect() {
    if (!A.el.roomSel) return;
    var cur = State.roomId || cfg().startRoom;
    A.el.roomSel.innerHTML = '';
    Object.keys(cfg().rooms).forEach(function (rid) {
      A.el.roomSel.appendChild(el('option', { value: rid, text: (cfg().rooms[rid].name || rid) + ' [' + rid + ']' }));
    });
    A.el.roomSel.value = cfg().rooms[cur] ? cur : Object.keys(cfg().rooms)[0];
  }

  // ── Старт ─────────────────────────────────────────────────────────────────
  // Кнопка/панель создаются сразу (DOM не зависит от сцены); drag-логика
  // bindPointer() сама защищает отсутствие sceneEl/canvas.
  // museum-ready ждём только для того, чтобы refreshAll() видел актуальные залы.
  function boot() {
    if (A.init) return;
    M = window.MuseumApp;
    if (!M || !M.State) {
      console.error('[Admin] Ядро MuseumApp не найдено');
      return;
    }
    State = M.State;
    UI = M.UI;
    Scene = M.Scene;

    A.init = true;
    try {
      buildDom();
      refreshAll();
      bindPointer();
      window.addEventListener('museum-room-changed', function () { refreshRoomSelect(); });
    } catch (e) {
      console.error('[Admin] Ошибка инициализации:', e);
      return;
    }
    console.log('[Admin] Модуль раскладки готов: кнопка «📦 Раскладка» (нижний левый угол). ?admin=0 — выключить, ?adminArr=1 — открыть сразу.');

    var q = null;
    try { q = new URLSearchParams(location.search); } catch (e) { /* ignore */ }
    if (q && q.get('adminArr') === '1') {
      openPanel();
      A.dragMode = true;
      applyDragMode();
    }
  }

  function start() {
    if (!isAdminEnabled()) {
      console.log('[Admin] Модуль раскладки выключен (admin.enabled=false или ?admin=0)');
      return;
    }
    if (!(window.MuseumApp && window.MuseumApp.State)) {
      console.log('[Admin] MuseumApp ещё не готов, подгружаю museum-core.js…');
      var s = document.createElement('script');
      s.src = 'museum-core.js';
      s.onload = start;
      s.onerror = function () { console.error('[Admin] Не удалось загрузить museum-core.js'); };
      document.head.appendChild(s);
      return;
    }
    // Сцена может грузиться ещё (панорама ~40 МБ) — ждём museum-ready,
    // но не более 60 секунд; иначе запускаемся так и так (boot защищён).
    boot(); // первая попытка сразу — MuseumApp.State уже есть
    if (!document.body.classList.contains('museum-ready')) {
      console.log('[Admin] Жду музей-ready (панорама ещё грузится)…');
      var mo = new MutationObserver(function () {
        if (document.body.classList.contains('museum-ready')) {
          mo.disconnect();
          boot();
        }
      });
      mo.observe(document.body, { attributes: true });
      setTimeout(function () { mo.disconnect(); boot(); }, 60000);
    }
  }

  window.MuseumAdmin = {
    isOpen: function () { return A.init && A.open; },
    open: openPanel,
    close: closePanel,
    save: saveLayout,
    addExhibit: function (title, image) { return addExhibit(title || 'Экспонат', image || ''); },
    addRoom: function (name, panorama) { return addRoom(name, panorama); },
    setDragMode: function (on) { A.dragMode = !!on; applyDragMode(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
