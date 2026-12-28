const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');

const HOME = os.homedir();
const DSH = process.env.DSH_SESSION_BATCH_HOME || path.join(HOME, '.dsh');
const SESSIONS_ROOT = path.join(DSH, 'sessions');
const WORKSPACE_FILE = path.join(DSH, 'storages', 'workspace.json');
const TITLE_INDEX = path.join(DSH, 'sessions-manager-trash', 'title-index.json');
const BACKUP_ROOT = process.env.DSH_SESSION_BATCH_BACKUP || path.join(DSH, 'session-batch-manager-backups');
const VIEW_FILTER_FILE = path.join(__dirname, 'view-filter.json');
const LEFT_ORDER_FILE = path.join(__dirname, 'left-order.json');
const DEFAULT_PORT = Number(process.env.DSH_SESSION_BATCH_PORT || 18765);

function tsName() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0') + '_' + String(d.getHours()).padStart(2, '0') +
    String(d.getMinutes()).padStart(2, '0') + String(d.getSeconds()).padStart(2, '0');
}

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}

function writeJsonAtomic(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

function backupWorkspace() {
  const dir = path.join(BACKUP_ROOT, 'workspace-backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'workspace-' + tsName() + '.json');
  fs.copyFileSync(WORKSPACE_FILE, file);
  return file;
}

function logOp(entry) {
  fs.mkdirSync(BACKUP_ROOT, { recursive: true });
  fs.appendFileSync(path.join(BACKUP_ROOT, 'operations.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
}

function decodeWorkspaceDir(name) {
  const core = name.replace(/^--/, '').replace(/--$/, '');
  const hexes = core.split('~');
  if (hexes.length <= 1) return core;
  let out = '';
  for (const h of hexes) {
    if (/^[0-9a-fA-F]{4}$/.test(h)) out += String.fromCharCode(parseInt(h, 16));
    else out += h;
  }
  return out || name;
}

function detectCwd(wdirName, meta) {
  if (meta && meta.cwd) return meta.cwd;
  const ws = readJson(WORKSPACE_FILE, { tables: { workspaces: {} } });
  const guess = decodeWorkspaceDir(wdirName);
  for (const w of Object.values(ws.tables.workspaces || {})) {
    if (w.path && w.path.toLowerCase().includes(guess.toLowerCase())) return w.path;
  }
  return guess;
}

// title-index.json 可能还没收录新会话；缺失时回退到 DSH 自己的 session/title 事件与 session 头。
const dshMetaCache = new Map();
function readDshSessionMeta(spath) {
  let file = null;
  try {
    for (const name of fs.readdirSync(spath)) {
      if (/^session\.v\d+\.jsonl\.zstd$/.test(name)) { file = path.join(spath, name); break; }
    }
  } catch (_) {}
  if (!file) return { title: '', cwd: '' };
  let stat;
  try { stat = fs.statSync(file); } catch (_) { return { title: '', cwd: '' }; }
  const key = file + '|' + stat.size + '|' + stat.mtimeMs;
  if (dshMetaCache.has(key)) return dshMetaCache.get(key);
  let title = '', cwd = '';
  try {
    const lines = zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8').split('\n');
    try {
      const header = JSON.parse(lines[0]);
      if (header && header.type === 'session' && typeof header.cwd === 'string') cwd = header.cwd;
    } catch (_) {}
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"session/title"')) continue;
      try {
        const ev = JSON.parse(lines[i]);
        if (ev && ev.type === 'session/title' && ev.data && typeof ev.data.title === 'string') { title = ev.data.title; break; }
      } catch (_) {}
    }
  } catch (_) {}
  if (dshMetaCache.size > 500) dshMetaCache.clear();
  const result = { title, cwd };
  dshMetaCache.set(key, result);
  return result;
}

function collectSessions() {
  const idx = readJson(TITLE_INDEX, { entries: {} }).entries || {};
  const ws = readJson(WORKSPACE_FILE, { global: { archivedSessionIds: [] }, tables: { workspaces: {} } });
  const archived = new Set(ws.global.archivedSessionIds || []);
  const wsOfId = new Map();
  for (const [wid, w] of Object.entries(ws.tables.workspaces || {})) {
    for (const id of (w.sessionIds || [])) wsOfId.set(id, wid);
  }
  const items = [];
  if (!fs.existsSync(SESSIONS_ROOT)) return items;
  for (const wdir of fs.readdirSync(SESSIONS_ROOT, { withFileTypes: true })) {
    if (!wdir.isDirectory()) continue;
    const wpath = path.join(SESSIONS_ROOT, wdir.name);
    let dirStat = null;
    try { dirStat = fs.statSync(wpath); } catch (_) {}
    for (const sdir of fs.readdirSync(wpath, { withFileTypes: true })) {
      if (!sdir.isDirectory()) continue;
      const spath = path.join(wpath, sdir.name);
      const id = sdir.name;
      const base = id.startsWith('session-') ? id.slice(8) : id;
      const meta = idx[id] || idx[base] || {};
      let size = 0, mtime = 0;
      try {
        for (const f of fs.readdirSync(spath, { withFileTypes: true })) {
          if (f.isFile()) {
            const st = fs.statSync(path.join(spath, f.name));
            size += st.size;
            if (st.mtimeMs > mtime) mtime = st.mtimeMs;
          }
        }
      } catch (_) {}
      const createdAt = meta.createdAt || (dirStat ? dirStat.birthtimeMs : 0);
      const updatedAt = meta.updatedAt || mtime || (dirStat ? dirStat.mtimeMs : 0);
      const fallbackMeta = (!meta.title || !meta.cwd) ? readDshSessionMeta(spath) : { title: '', cwd: '' };
      items.push({
        id,
        shortId: id.replace(/^session-/, '').slice(0, 8),
        title: meta.title || fallbackMeta.title,
        cwd: meta.cwd || fallbackMeta.cwd || detectCwd(wdir.name, meta),
        createdAt,
        updatedAt,
        sizeBytes: size,
        archived: archived.has(id),
        workspaceId: wsOfId.get(id) || null,
        workspaceDir: wdir.name,
        fingerprint: meta.fingerprint || null,
        path: spath
      });
    }
  }
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  // 右侧管理页按左侧会话树 DOM 上报的顺序显示；未列出的会话保持在末尾。
  const leftOrder = readJson(LEFT_ORDER_FILE, []);
  if (Array.isArray(leftOrder) && leftOrder.length) {
    const rank = new Map();
    leftOrder.forEach((id, i) => rank.set(id, i));
    const tail = Number.MAX_SAFE_INTEGER;
    items.sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id) : tail;
      const rb = rank.has(b.id) ? rank.get(b.id) : tail;
      return (ra - rb) || (b.updatedAt - a.updatedAt);
    });
  }
  return items;
}

function findSessionPath(id) {
  if (!fs.existsSync(SESSIONS_ROOT)) return null;
  for (const wdir of fs.readdirSync(SESSIONS_ROOT, { withFileTypes: true })) {
    if (!wdir.isDirectory()) continue;
    const p = path.join(SESSIONS_ROOT, wdir.name, id);
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return { path: p, workspaceDir: wdir.name };
  }
  return null;
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); }
    });
  });
}

function sendJson(res, obj, code = 200) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function mutateWorkspace(ids, action) {
  const backupFile = backupWorkspace();
  const ws = readJson(WORKSPACE_FILE, { global: { archivedSessionIds: [] }, tables: { workspaces: {} } });
  if (!ws.global) ws.global = {};
  if (!Array.isArray(ws.global.archivedSessionIds)) ws.global.archivedSessionIds = [];
  if (!ws.tables || !ws.tables.workspaces) ws.tables = { workspaces: {} };
  const idSet = new Set(ids);
  const archivedSet = new Set(ws.global.archivedSessionIds);
  const manifestPath = path.join(BACKUP_ROOT, 'restore-map.json');
  const restoreMap = readJson(manifestPath, {});

  if (action === 'archive') {
    const items = collectSessions();
    for (const it of items) {
      if (idSet.has(it.id)) {
        archivedSet.add(it.id);
        restoreMap[it.id] = { workspaceId: it.workspaceId, cwd: it.cwd, workspaceDir: it.workspaceDir, title: it.title };
      }
    }
    for (const id of idSet) archivedSet.add(id);
    ws.global.archivedSessionIds = Array.from(archivedSet);
    for (const w of Object.values(ws.tables.workspaces)) {
      if (Array.isArray(w.sessionIds)) w.sessionIds = w.sessionIds.filter((x) => !idSet.has(x));
    }
  } else if (action === 'restore') {
    for (const id of idSet) {
      archivedSet.delete(id);
      const info = restoreMap[id] || {};
      let wid = info.workspaceId;
      if (!wid || !ws.tables.workspaces[wid]) {
        for (const [k, w] of Object.entries(ws.tables.workspaces)) {
          if (info.cwd && w.path && info.cwd.toLowerCase() === w.path.toLowerCase()) { wid = k; break; }
        }
      }
      if (!wid || !ws.tables.workspaces[wid]) wid = ws.global.defaultWorkspaceId || Object.keys(ws.tables.workspaces)[0];
      if (wid && ws.tables.workspaces[wid]) {
        const list = ws.tables.workspaces[wid].sessionIds || (ws.tables.workspaces[wid].sessionIds = []);
        if (!list.includes(id)) list.push(id);
      }
    }
    ws.global.archivedSessionIds = Array.from(archivedSet);
  } else if (action === 'delete') {
    // 删除（回收站）：彻底退出会话列表，也不留在 DSH 的「已归档」里。
    for (const id of idSet) archivedSet.delete(id);
    ws.global.archivedSessionIds = Array.from(archivedSet);
    for (const w of Object.values(ws.tables.workspaces)) {
      if (Array.isArray(w.sessionIds)) w.sessionIds = w.sessionIds.filter((x) => !idSet.has(x));
    }
  }
  writeJsonAtomic(WORKSPACE_FILE, ws);
  writeJsonAtomic(manifestPath, restoreMap);
  logOp({ at: Date.now(), action, ids, backupFile });
  return backupFile;
}

function moveFoldersToTrash(ids) {
  const stamp = tsName();
  const destRoot = path.join(BACKUP_ROOT, '回收站', stamp);
  const moved = [];
  const restoreMapPath = path.join(BACKUP_ROOT, 'restore-map.json');
  const restoreMap = readJson(restoreMapPath, {});
  for (const id of ids) {
    const found = findSessionPath(id);
    if (!found) continue;
    const dest = path.join(destRoot, found.workspaceDir, id);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try {
      fs.renameSync(found.path, dest);
    } catch (_) {
      fs.cpSync(found.path, dest, { recursive: true, force: true });
      fs.rmSync(found.path, { recursive: true, force: true });
    }
    restoreMap[id] = Object.assign({}, restoreMap[id] || {}, { trashPath: dest, workspaceDir: found.workspaceDir });
    moved.push(id);
  }
  writeJsonAtomic(restoreMapPath, restoreMap);
  logOp({ at: Date.now(), action: 'move-trash', ids: moved, destRoot });
  return { destRoot, moved };
}

function restoreFolders(ids) {
  const restoreMap = readJson(path.join(BACKUP_ROOT, 'restore-map.json'), {});
  const restored = [];
  for (const id of ids) {
    const info = restoreMap[id] || {};
    if (!info.trashPath || !fs.existsSync(info.trashPath)) continue;
    const wdir = info.workspaceDir || decodeWorkspaceDir(path.basename(path.dirname(path.dirname(info.trashPath))));
    const dest = path.join(SESSIONS_ROOT, wdir, id);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest)) continue;
    try { fs.renameSync(info.trashPath, dest); } catch (_) {
      fs.cpSync(info.trashPath, dest, { recursive: true, force: true });
      fs.rmSync(info.trashPath, { recursive: true, force: true });
    }
    delete restoreMap[id].trashPath;
    restored.push(id);
  }
  writeJsonAtomic(path.join(BACKUP_ROOT, 'restore-map.json'), restoreMap);
  return restored;
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return '"' + s.replace(/"/g, '""') + '"';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:' + (req.socket.localPort || DEFAULT_PORT));
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/sessions') {
    const items = collectSessions();
    const ws = readJson(WORKSPACE_FILE, { global: {} });
    sendJson(res, {
      items,
      total: items.length,
      deletedIds: [],
      archivedCount: (ws.global.archivedSessionIds || []).length,
      workspaceFile: WORKSPACE_FILE,
      backupRoot: BACKUP_ROOT
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/export.csv') {
    const items = collectSessions();
    const wanted = new Set((url.searchParams.get('ids') || '').split(',').filter(Boolean));
    const rows = items.filter((x) => wanted.size === 0 || wanted.has(x.id));
    const lines = ['id,title,cwd,createdAt,updatedAt,sizeBytes,archived,workspaceDir'];
    for (const x of rows) {
      lines.push([x.id, x.title, x.cwd, new Date(x.createdAt).toISOString(), new Date(x.updatedAt).toISOString(), x.sizeBytes, x.archived ? '1' : '0', x.workspaceDir].map(csvCell).join(','));
    }
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sessions.csv"' });
    res.end('\ufeff' + lines.join('\r\n'));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    sendJson(res, { ok: true, name: 'dsh-session-batch-entry', version: '1.0.0' });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/view-filter') {
    sendJson(res, readJson(VIEW_FILTER_FILE, { filter: 'all', source: 'manager', updatedAt: 0 }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/view-filter') {
    const body = await readBody(req);
    const filter = ['all', 'visible', 'archived'].includes(body.filter) ? body.filter : 'all';
    const source = body.source === 'sidebar' ? 'sidebar' : 'manager';
    const state = { filter, source, updatedAt: Date.now() };
    writeJsonAtomic(VIEW_FILTER_FILE, state);
    sendJson(res, Object.assign({ ok: true }, state));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/left-order') {
    sendJson(res, { ids: readJson(LEFT_ORDER_FILE, []) });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/left-order') {
    const body = await readBody(req);
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.filter((x) => typeof x === 'string' && x))) : [];
    writeJsonAtomic(LEFT_ORDER_FILE, ids);
    sendJson(res, { ok: true, count: ids.length, ids });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/archive') {
    const body = await readBody(req);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const backupFile = mutateWorkspace(ids, 'archive');
    sendJson(res, { ok: true, count: ids.length, backupFile });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/restore') {
    const body = await readBody(req);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const backupFile = mutateWorkspace(ids, 'restore');
    const restoredFolders = restoreFolders(ids);
    sendJson(res, { ok: true, count: ids.length, restoredFolders: restoredFolders.length, backupFile });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/move-trash') {
    const body = await readBody(req);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const backupFile = mutateWorkspace(ids, 'delete');
    const r = moveFoldersToTrash(ids);
    sendJson(res, { ok: true, count: ids.length, moved: r.moved.length, destRoot: r.destRoot, backupFile });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/purge') {
    const body = await readBody(req);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const backupFile = mutateWorkspace(ids, 'archive');
    let removed = 0;
    for (const id of ids) {
      const found = findSessionPath(id);
      if (!found) continue;
      fs.rmSync(found.path, { recursive: true, force: true });
      removed++;
    }
    logOp({ at: Date.now(), action: 'purge', ids, removed, backupFile });
    sendJson(res, { ok: true, count: ids.length, removed, backupFile });
    return;
  }
  sendJson(res, { error: 'not found' }, 404);
});

function pingExisting(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 1200 }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(res.statusCode === 200 && JSON.parse(data).name === 'dsh-session-batch-entry'); }
        catch (_) { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function startServer(port = DEFAULT_PORT) {
  if (await pingExisting(port)) return { alreadyRunning: true, port, close: async () => {} };
  return await new Promise((resolve, reject) => {
    const onError = (err) => {
      if (err && err.code === 'EADDRINUSE') reject(new Error('端口 ' + port + ' 已被其他程序占用；可设置 DSH_SESSION_BATCH_PORT 换一个端口并同步修改 client.js 中的 MANAGER_URL。'));
      else reject(err);
    };
    server.once('error', onError);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', onError);
      const address = server.address();
      resolve({ alreadyRunning: false, port: address.port, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

module.exports = { startServer, DEFAULT_PORT };
