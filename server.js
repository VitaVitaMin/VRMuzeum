/* =============================================================================
   server.js — локальный сервер Виртуального Музея 360 + API админ-модуля
   Запуск:  node server.js          (порт 3000, или  PORT=8080 node server.js)
   Зависимостей НЕТ — только стандартный модуль Node.

   Статика:  весь проект отдаётся как есть (index.html и т.д.).
   API (нужен только админ-модулю; без сервера музей работает и по file://):
     GET  /api/admin/config            — текущий config.js (JSON)
     POST /api/admin/config            — сохранить конфиг целиком
     POST /api/admin/layout            — применить раскладку экспонатов
     GET  /api/admin/assets           — список файлов в assets/
     POST /api/admin/assets/upload    — добавить файл в assets/ (multipart)
     POST /api/admin/assets/delete    — удалить файл из assets/
     GET  /api/admin/export           — JSON-экспорт конфига (файл)
     POST /api/admin/regenerate       — перегенерировать config.js (демо-содержимое)
   ============================================================================= */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const ASSETS = path.join(ROOT, 'assets');
const CONFIG_PATH = path.join(ROOT, 'config.js');
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8'
};

// ── Утилиты ───────────────────────────────────────────────────────────────────
function safeBaseName(name) {
  const base = String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001F<>:"|?*]/g, '_').trim();
  return base ? base.slice(0, 160) : '';
}

function readConfigRaw() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error('config.js не найден — восстановите файл вручную или выполните POST /api/admin/regenerate');
  }
  return fs.readFileSync(CONFIG_PATH, 'utf8');
}

// Находит блок "const CONFIG = {...}" (или "CONFIG = {...}") в config.js
// корректным подсчётом фигурных скобок: работает и с JSON-телом,
// и с JS-объектом (ключи без кавычек, комментарии, хвост после блока).
// Возвращает { start, end, body } — body — содержимое фигурных скобок (со скобками).
function findConfigBlock(raw) {
  const anchor = raw.indexOf('CONFIG');
  if (anchor === -1) return null;
  let i = raw.indexOf('{', anchor);
  if (i === -1) return null;
  let depth = 0, j = i, str = null;
  for (; j < raw.length; j++) {
    const c = raw[j];
    if (str) {
      if (c === '\\') { j++; continue; }
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if (c === '/' && raw[j + 1] === '/') {
      while (j < raw.length && raw[j] !== '\n') j++;
      continue;
    }
    if (c === '/' && raw[j + 1] === '*') {
      j++;
      while (j < raw.length && !(raw[j] === '*' && raw[j + 1] === '/')) j++;
      j++;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        return { start: i, end: j + 1, body: raw.slice(i, j + 1) };
      }
    }
  }
  return null;
}

function currentConfig() {
  const raw = readConfigRaw();
  const blk = findConfigBlock(raw);
  if (!blk) throw new Error('В config.js не найден блок "const CONFIG = {...}" (перегенерируйте: POST /api/admin/regenerate)');
  // Блок — JS-литерал (могут быть некавычные ключи и комментарии),
  // выполняем в изолированном VM-контексте
  const sandbox = {};
  sandbox.window = sandbox;
  vm.runInNewContext('CONFIG = ' + blk.body + ';', sandbox, { timeout: 3000 });
  const cfg = sandbox.CONFIG;
  if (!cfg || typeof cfg !== 'object') throw new Error('CONFIG не определён после выполнения блока');
  return JSON.parse(JSON.stringify(cfg));
}

function writeConfig(config) {
  if (!config || typeof config !== 'object' || !config.rooms || typeof config.rooms !== 'object') {
    throw new Error('Некорректный конфиг: отсутствует rooms{}');
  }
  const body = JSON.stringify(config, null, 2);
  if (body.includes('*/')) throw new Error('Безопасность: в JSON найдено "*/"');
  const raw = readConfigRaw();
  const blk = findConfigBlock(raw);
  if (!blk) throw new Error('В config.js не найден блок "const CONFIG = {...}"');
  const next = raw.slice(0, blk.start) + body + '\n' + raw.slice(blk.end);
  if (next.length > 1024 * 1024) throw new Error('config.js слишком большой (>1 МБ)');
  fs.writeFileSync(CONFIG_PATH, next);
}

function usedAssetNames() {
  const names = new Set();
  const cfg = currentConfig();
  Object.keys(cfg.rooms || {}).forEach(function (rid) {
    const room = cfg.rooms[rid] || {};
    if (room.panorama) names.add(path.basename(room.panorama));
    (room.exhibits || []).forEach(function (ex) { if (ex && ex.image) names.add(path.basename(ex.image)); });
  });
  return names;
}

const CORE_PROTECTED = ['123.jpg', '1234.jpg', 'images.jpg'];

function json(res, code, obj) {
  const text = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store'
  });
  res.end(text);
}

function readBody(req, limit, cb) {
  const chunks = [];
  let size = 0;
  req.on('data', function (c) {
    size += c.length;
    if (size > limit) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', function () { cb(Buffer.concat(chunks)); });
  req.on('error', function () { /* ignore */ });
}

function readBodyJson(req, limit, cb) {
  readBody(req, limit, function (buf) {
    try { cb(JSON.parse(buf.toString('utf8') || '{}')); }
    catch (e) { cb({ __badJson: true }); }
  });
}

// Клиент сам конвертирует файл в base64 и шлёт JSON — multipart не нужен.

// ── Обработчики API ───────────────────────────────────────────────────────────
const api = {};

api['GET /api/admin/config'] = function (req, res) {
  try { json(res, 200, { ok: true, config: currentConfig() }); }
  catch (e) { json(res, 500, { ok: false, error: String(e.message || e) }); }
};

api['POST /api/admin/config'] = function (req, res) {
  readBodyJson(req, 2 * 1024 * 1024, function (body) {
    try {
      if (body.__badJson) return json(res, 400, { ok: false, error: 'Некорректный JSON' });
      writeConfig(body.config || body);
      json(res, 200, { ok: true, config: currentConfig() });
    } catch (e) { json(res, 400, { ok: false, error: String(e.message || e) }); }
  });
};

api['POST /api/admin/layout'] = function (req, res) {
  readBodyJson(req, 1024 * 1024, function (body) {
    try {
      if (body.__badJson) return json(res, 400, { ok: false, error: 'Некорректный JSON' });
      const config = currentConfig();
      const layout = body.layout || body;
      if (!Array.isArray(layout.exhibits) || !layout.exhibits.length) {
        return json(res, 400, { ok: false, error: 'Пустая раскладка' });
      }
      layout.exhibits.forEach(function (item) {
        const room = config.rooms[item.roomId];
        if (!room) throw new Error('Зал ' + item.roomId + ' не найден');
        let ex = (room.exhibits || []).find(function (e) { return e.id === item.id; });
        if (!ex) {
          ex = item.prevExhibit && typeof item.prevExhibit === 'object'
            ? JSON.parse(JSON.stringify(item.prevExhibit))
            : { id: item.id, title: 'Экспонат', description: '', image: '' };
          ex.position = ex.position || '0 0 -3.5';
          room.exhibits = room.exhibits || [];
          room.exhibits.push(ex);
        }
        ex.position = String(item.position || '0 0 -3.5');
      });
      writeConfig(config);
      json(res, 200, { ok: true, config: config });
    } catch (e) { json(res, 400, { ok: false, error: String(e.message || e) }); }
  });
};

api['GET /api/admin/assets'] = function (req, res) {
  try {
    const files = fs.existsSync(ASSETS)
      ? fs.readdirSync(ASSETS)
        .map(function (n) {
          const st = fs.statSync(path.join(ASSETS, n));
          return { name: n, size: st.size };
        })
        .sort(function (a, b) { return a.name.localeCompare(b.name); })
      : [];
    const used = usedAssetNames();
    json(res, 200, {
      ok: true,
      files: files.map(function (f) {
        return { name: f.name, size: f.size, used: used.has(f.name) };
      })
    });
  } catch (e) { json(res, 500, { ok: false, error: String(e.message || e) }); }
};

api['POST /api/admin/assets/upload'] = function (req, res) {
  // Клиент шлёт JSON: { name, data(base64) }
  readBodyJson(req, 50 * 1024 * 1024, function (body) {
    try {
      if (body.__badJson) return json(res, 400, { ok: false, error: 'Некорректный JSON' });
      applyUpload(res, body.name, body.data);
    } catch (e) { json(res, 500, { ok: false, error: String(e.message || e) }); }
  });
};

function applyUpload(res, name, b64) {
  try {
    const fn = safeBaseName(name);
    if (!fn) throw new Error('Пустое имя файла');
    const ext = path.extname(fn).toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp', '.avif', '.svg'].indexOf(ext) === -1) {
      throw new Error('Только изображения: jpg, png, webp, avif, svg');
    }
    const buf = Buffer.from(String(b64 || ''), 'base64');
    if (!buf.length) throw new Error('Пустые данные файла');
    if (buf.length > 40 * 1024 * 1024) throw new Error('Файл больше 40 МБ');
    fs.mkdirSync(ASSETS, { recursive: true });
    const target = path.join(ASSETS, fn);
    if (fs.existsSync(target)) throw new Error('Файл assets/' + fn + ' уже существует (удалите или переименуйте)');
    fs.writeFileSync(target, buf);
    json(res, 200, { ok: true, name: 'assets/' + fn });
  } catch (e) { json(res, 400, { ok: false, error: String(e.message || e) }); }
}

api['POST /api/admin/assets/delete'] = function (req, res) {
  readBodyJson(req, 1024 * 1024, function (body) {
    try {
      if (body.__badJson) return json(res, 400, { ok: false, error: 'Некорректный JSON' });
      const fn = safeBaseName(body.name);
      if (!fn) throw new Error('Пустое имя файла');
      if (CORE_PROTECTED.indexOf(fn) !== -1) {
        return json(res, 403, { ok: false, error: 'assets/' + fn + ' — защищён от удаления (базовые панорамы)' });
      }
      if (usedAssetNames().has(fn)) {
        return json(res, 409, { ok: false, error: 'Файл используется в конфиге — сначала удалите соответствующий экспонат или зал' });
      }
      const full = path.join(ASSETS, fn);
      if (!fs.existsSync(full)) throw new Error('Файл assets/' + fn + ' не найден');
      fs.unlinkSync(full);
      json(res, 200, { ok: true });
    } catch (e) { json(res, 400, { ok: false, error: String(e.message || e) }); }
  });
};

api['GET /api/admin/export'] = function (req, res) {
  try {
    const text = JSON.stringify(currentConfig(), null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="museum-admin-' + new Date().toISOString().slice(0, 10) + '.json"',
      'Content-Length': Buffer.byteLength(text)
    });
    res.end(text);
  } catch (e) { json(res, 500, { ok: false, error: String(e.message || e) }); }
};

api['POST /api/admin/regenerate'] = function (req, res) {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const backup = CONFIG_PATH + '.bak-' + Date.now();
      fs.copyFileSync(CONFIG_PATH, backup);
      fs.writeFileSync(CONFIG_PATH, defaultConfigText());
      json(res, 200, { ok: true, backup: path.basename(backup) });
    } else {
      fs.writeFileSync(CONFIG_PATH, defaultConfigText());
      json(res, 200, { ok: true, created: true });
    }
  } catch (e) { json(res, 500, { ok: false, error: String(e.message || e) }); }
};

function defaultConfigText() {
  const config = {
    startRoom: 'room1',
    meta: { title: 'Виртуальный Музей 360', edition: 'VR-издание 2.0', subtitle: 'Интерактивная прогулка по залам' },
    settings: {
      gazeDuration: 1500, eyeSeparation: 0.063, transitionDuration: 420,
      markerScalePC: 1.0, markerScaleMobile: 1.15, labelVisibleDistance: 9.0, reduceMotion: false
    },
    admin: { enabled: true, arrange: true },
    rooms: {
      room1: {
        name: 'Главный зал',
        subtitle: 'Новая экспозиция',
        panorama: 'assets/123.jpg',
        panoramaRotation: '0 -90 0',
        exhibits: [],
        links: [{ id: 'lk1', target: 'room2', label: 'В зал 2', position: '0 0 -4' }]
      },
      room2: {
        name: 'Зал 2',
        subtitle: 'Заготовка',
        panorama: 'assets/1234.jpg',
        panoramaRotation: '0 -90 0',
        exhibits: [],
        links: [{ id: 'lk2', target: 'room1', label: 'В зал 1', position: '0 0 -4' }]
      }
    }
  };
  return '/* Сгенерировано API админ-модуля */\nconst CONFIG = ' + JSON.stringify(config, null, 2) + ';\n\nwindow.CONFIG = CONFIG;\n';
}

// ── Статика ───────────────────────────────────────────────────────────────────
function serveStatic(req, res, pathname) {
  let file;
  try { file = decodeURIComponent(pathname); }
  catch (e) { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Bad Request'); }
  if (file === '/' || file === '') file = '/index.html';

  // Корректная раздача с кириллическими именами: разрешаем путь и проверяем,
  // что он не выходит за пределы корня (защита от ../).
  const target = path.normalize(path.join(ROOT, file));
  if (target !== ROOT && target.indexOf(ROOT + path.sep) !== 0) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  fs.stat(target, function (err, stat) {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found: ' + file);
    }
    const ext = path.extname(target).toLowerCase();
    const isImg = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.svg', '.gif'].indexOf(ext) !== -1;
    // ETag и Last-Modified позволяют браузеру не качать 40-мегабайтные фото
    // заново при каждом переходе между залами: сервер отвечает «304 Not Modified».
    const etag = 'W/"' + stat.size.toString(16) + '-' + Math.round(stat.mtimeMs).toString(16) + '"';
    const lastModified = stat.mtime.toUTCString();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isImg ? 'public, max-age=86400' : 'no-cache',
      'ETag': etag,
      'Last-Modified': lastModified
    };

    const inm = req.headers['if-none-match'];
    const ims = req.headers['if-modified-since'];
    let notModified = false;
    if (inm) {
      notModified = inm.split(',').map(function (s) { return s.trim(); }).indexOf(etag) !== -1;
    } else if (ims) {
      const since = Date.parse(ims);
      // +1000: округление времени файловой системы до секунд
      notModified = !isNaN(since) && stat.mtimeMs - since < 1000;
    }
    if (notModified) {
      res.writeHead(304, headers);
      return res.end();
    }

    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    fs.createReadStream(target).pipe(res);
  });
}

const server = http.createServer(function (req, res) {
  let pathname;
  try { pathname = new URL(req.url, 'http://localhost').pathname; }
  catch (e) { pathname = req.url; }

  const route = (req.method || 'GET').toUpperCase() + ' ' + pathname;
  if (api[route]) return api[route](req, res);
  if (pathname.indexOf('/api/') === 0) {
    return json(res, 404, { ok: false, error: 'Маршрут API не найден: ' + route });
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, function () {
  console.log('Виртуальный Музей: http://localhost:' + PORT + '   (?admin=1 — админ-панель)');
  console.log('API админ-модуля: /api/admin/config, /layout, /assets, /export');
});
