'use strict';

// 简谱 → 十二孔陶笛谱 · Electron 桌面版主进程
// - 用稳定来源 ocarina://local 加载内置页面，不占任何 TCP 端口
// - 设置/草稿/指法表/图标等通过 preload 写到 userData/store.json
// - 识谱由内置 tools/dolce/dolce.exe 完成，不联网

const {
  app, BrowserWindow, protocol, session, Menu, shell, dialog, ipcMain, screen, nativeTheme
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const APP_NAME = '陶笛谱坊';
const SCHEME = 'ocarina';
const HOST = 'local';
const START_URL = `${SCHEME}://${HOST}/index.html`;
const isSmoke = process.argv.includes('--smoke-test');

// 必须在 app ready 之前注册；标准 + secure + supportFetchAPI 才能像正常网站一样用 fetch/localStorage。
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: {
  standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true
} }]);

const dataDir = path.resolve(process.env.OCARINA_DATA_DIR || path.join(app.getPath('appData'), 'JianpuOcarina'));
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', dataDir);
if (process.platform === 'win32') app.setAppUserModelId('com.taodipufang.desktop');

const LOG_FILE = path.join(dataDir, 'app.log');
try {
  if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1024 * 1024) {
    fs.renameSync(LOG_FILE, LOG_FILE + '.old');
  }
} catch(e) {}
function log(...args) {
  const line = new Date().toISOString() + ' ' + args.map(a => (a && a.stack) ? a.stack : String(a)).join(' ');
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch(e) {}
  process.stdout.write(line + '\n');
}

/* ---------- 全局本地文件存储（store.json） ---------- */
const STORE_FILE = path.join(dataDir, 'store.json');
let storeData = Object.create(null);
let storeDirty = false, storeTimer = null;

function loadStore() {
  const candidates = [STORE_FILE, STORE_FILE + '.bak'];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (obj && typeof obj === 'object' && obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
        storeData = Object.assign(Object.create(null), obj.data);
        if (file !== STORE_FILE) log('store: 主文件损坏，已从备份恢复');
        return;
      }
    } catch(e) { log('store: 读取失败', file, e); }
  }
  storeData = Object.create(null);
}
function writeStoreNow() {
  if (!storeDirty) return;
  clearTimeout(storeTimer); storeTimer = null;
  storeDirty = false;
  try {
    const tmp = STORE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, data: storeData, savedAt: new Date().toISOString() }, null, 2), 'utf8');
    if (fs.existsSync(STORE_FILE)) {
      try { fs.copyFileSync(STORE_FILE, STORE_FILE + '.bak'); } catch(e) {}
    }
    try { fs.renameSync(tmp, STORE_FILE); }
    catch(e) {
      // Windows 上极少数情况不能覆盖：退回复制/替换
      try { fs.rmSync(STORE_FILE, { force: true }); } catch(e2) {}
      fs.renameSync(tmp, STORE_FILE);
    }
  } catch(e) {
    storeDirty = true;
    log('store: 写入失败', e);
  }
}
function scheduleStoreWrite() {
  if (storeTimer) return;
  storeTimer = setTimeout(writeStoreNow, 150);
}

ipcMain.on('store:get', (event, key) => {
  const k = String(key);
  event.returnValue = Object.prototype.hasOwnProperty.call(storeData, k) ? storeData[k] : null;
});
ipcMain.on('store:set', (event, key, value) => {
  storeData[String(key)] = String(value);
  storeDirty = true;
  scheduleStoreWrite();
});
ipcMain.on('store:remove', (event, key) => {
  delete storeData[String(key)];
  storeDirty = true;
  scheduleStoreWrite();
});
ipcMain.on('app:info', event => {
  event.returnValue = {
    name: APP_NAME, version: app.getVersion(), dataDir,
    downloadsDir: getDownloadDir(), isPackaged: app.isPackaged, platform: process.platform
  };
});
ipcMain.on('app:open-data-dir', () => { shell.openPath(dataDir); });

/* ---------- 路径与协议 ---------- */
function getDolceDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'tools', 'dolce')
    : path.join(app.getAppPath(), 'tools', 'dolce');
}
const DOLCE_DIR = getDolceDir();
const DOLCE_EXE = path.join(DOLCE_DIR, process.platform === 'win32' ? 'dolce.exe' : 'dolce');

function getDownloadDir() {
  return path.resolve(process.env.OCARINA_DOWNLOAD_DIR || app.getPath('downloads'));
}

/* ---------- 用户设置（由页面写到 store.json 的 ocarina12.settings.v1） ---------- */
function getAppSettings() {
  try {
    const raw = storeData['ocarina12.settings.v1'];
    if (!raw) return {};
    const o = JSON.parse(raw);
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch(e) { return {}; }
}
function getExportStartDir() {
  const custom = typeof getAppSettings().cacheDir === 'string' ? getAppSettings().cacheDir.trim() : '';
  const candidates = [custom, getDownloadDir(), app.getPath('documents'), app.getPath('home')];
  for (const d of candidates) {
    if (!d) continue;
    try { if (path.isAbsolute(d) && fs.existsSync(d)) return d; } catch(e) {}
  }
  return app.getPath('downloads');
}
function getOcrBaseDir() {
  // 用户设置的“默认缓存位置”是根目录，识谱临时文件放在其 ocr-tmp 子目录；失败则回退软件数据目录。
  const custom = typeof getAppSettings().cacheDir === 'string' ? getAppSettings().cacheDir.trim() : '';
  if (custom && path.isAbsolute(custom)) {
    try {
      const dir = path.join(custom, 'ocr-tmp');
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    } catch(e) { log('OCR 缓存目录不可用，回退到数据目录', e); }
  }
  const dir = path.join(dataDir, 'ocr-tmp');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};
const ALLOWED_STATIC = new Set([
  '/index.html', '/draw.html', '/ocarina-fingering.json', '/ocarina-icon.json',
  '/README.md', '/favicon.ico', '/appicon.png'
]);

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

/* ---------- OCR（与旧 server.mjs 同样的 Dolce CLI 流程） ---------- */
const OCR_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'pdf']);
let ocrChain = Promise.resolve();

function runDolce(inFile, outFile) {
  return new Promise((resolve, reject) => {
    execFile(DOLCE_EXE, ['omr', inFile, '-f', '123', '-o', outFile], {
      cwd: DOLCE_DIR, timeout: 240000, maxBuffer: 16 * 1024 * 1024, windowsHide: true
    }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(String(err.message || err) + (stderr ? '\n' + String(stderr).slice(0, 800) : ''));
        e.stderr = stderr;
        return reject(e);
      }
      resolve({ stdout, stderr });
    });
  });
}

async function handleOcr(request, url) {
  const name = (url.searchParams.get('name') || 'a.png').toLowerCase();
  const ext = path.extname(name).replace('.', '');
  if (!OCR_EXTS.has(ext)) return jsonResponse({ ok: false, error: '只支持 jpg / png / webp / bmp / tif / pdf' }, 400);
  if (!fs.existsSync(DOLCE_EXE)) return jsonResponse({ ok: false, error: '找不到识谱程序：' + DOLCE_EXE }, 500);

  let body;
  try { body = Buffer.from(await request.arrayBuffer()); }
  catch(e) { return jsonResponse({ ok: false, error: '读取上传内容失败：' + e.message }, 400); }
  if (body.length > 40 * 1024 * 1024) return jsonResponse({ ok: false, error: '文件超过 40MB' }, 413);

  const task = async () => {
    let tmpDir = null;
    const started = Date.now();
    try {
      const ocrBase = getOcrBaseDir();
      tmpDir = fs.mkdtempSync(path.join(ocrBase, 'ocr-'));
      const inFile = path.join(tmpDir, 'in.' + ext);
      const outFile = path.join(tmpDir, 'out.123');
      fs.writeFileSync(inFile, body);
      await runDolce(inFile, outFile);
      if (!fs.existsSync(outFile)) throw new Error('识谱没有输出');
      const text = fs.readFileSync(outFile, 'utf8');
      return jsonResponse({ ok: true, text, ms: Date.now() - started });
    } catch(e) {
      log('OCR 失败', e);
      return jsonResponse({ ok: false, error: String(e.message || e) }, 500);
    } finally {
      if (tmpDir) try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch(e) {}
    }
  };

  // 一次只跑一个 Dolce，多页队列由页面顺序提交；其他请求也排队，避免同时抢模型和内存。
  const run = ocrChain.then(task, task);
  ocrChain = run.catch(() => {});
  return run;
}

async function handleAppRequest(request) {
  let url;
  try { url = new URL(request.url); } catch(e) { return new Response('Bad Request', { status: 400 }); }
  if (url.hostname !== HOST) return new Response('Not Found', { status: 404 });

  if (url.pathname === '/health') {
    return jsonResponse({ ok: true, dolce: fs.existsSync(DOLCE_EXE), platform: process.platform, version: app.getVersion() });
  }
  if (url.pathname === '/ocr') {
    if (request.method !== 'POST') return jsonResponse({ ok: false, error: '仅支持 POST' }, 405);
    return handleOcr(request, url);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });

  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch(e) { return new Response('Bad Request', { status: 400 }); }
  if (rel === '/') rel = '/index.html';
  if (!ALLOWED_STATIC.has(rel)) return new Response('Not Found', { status: 404 });

  const file = path.join(app.getAppPath(), rel.slice(1));
  try {
    const data = fs.readFileSync(file);
    const type = STATIC_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return new Response(data, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  } catch(e) {
    log('静态文件读取失败', file, e);
    return new Response('Not Found', { status: 404 });
  }
}

/* ---------- 下载：导出 PNG/PDF/长图/项目文件都落到「下载」文件夹 ---------- */
function uniqueTargetPath(dir, filename) {
  const safe = path.basename(filename || 'download');
  const ext = path.extname(safe);
  const stem = safe.slice(0, safe.length - ext.length) || 'download';
  let candidate = path.join(dir, safe);
  for (let i = 1; fs.existsSync(candidate); i++) candidate = path.join(dir, `${stem} (${i})${ext}`);
  return candidate;
}
function safeExportName(name) {
  let s = path.basename(String(name || 'export'));
  s = s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 180);
  return s || 'export';
}
// 所有导出都先由主进程弹出系统「另存为」/文件夹选择窗口，拿到真实目标后再写盘。
// 仍然绕开 Chromium 的 Blob 下载流（该下载流在部分 Windows 环境会被中断）。
function normalizeFilterExtensions(list) {
  return Array.from(new Set((list || []).map(x => String(x || '').replace(/^\./, '').trim()).filter(Boolean)));
}
ipcMain.handle('export:choose-file', async (event, opts) => {
  opts = opts && typeof opts === 'object' ? opts : {};
  const fileName = safeExportName(opts.fileName || '陶笛谱坊-导出');
  const autoDir = isSmoke ? getDownloadDir() : null;
  if (autoDir) {
    try { fs.mkdirSync(autoDir, { recursive: true }); } catch(e) {}
    return path.join(autoDir, fileName);
  }
  const filters = Array.isArray(opts.filters)
    ? opts.filters.map(f => ({ name: String(f && f.name || '文件'), extensions: normalizeFilterExtensions(f && f.extensions) }))
        .filter(f => f.extensions.length)
    : [];
  const dialogOpts = {
    title: String(opts.title || '导出文件'),
    defaultPath: path.join(getExportStartDir(), fileName),
    properties: ['showOverwriteConfirmation', 'createDirectory']
  };
  if (filters.length) dialogOpts.filters = filters;
  const win = BrowserWindow.fromWebContents(event.sender);
  const res = await dialog.showSaveDialog(win, dialogOpts);
  if (res.canceled || !res.filePath) return null;
  let target = res.filePath;
  if (!path.extname(target) && filters[0] && filters[0].extensions[0]) target += '.' + filters[0].extensions[0];
  return target;
});
ipcMain.handle('export:choose-dir', async (event, opts) => {
  opts = opts && typeof opts === 'object' ? opts : {};
  const autoDir = isSmoke ? getDownloadDir() : null;
  if (autoDir) {
    try { fs.mkdirSync(autoDir, { recursive: true }); } catch(e) {}
    return autoDir;
  }
  const win = BrowserWindow.fromWebContents(event.sender);
  const res = await dialog.showOpenDialog(win, {
    title: String(opts.title || '选择导出文件夹'),
    defaultPath: getExportStartDir(),
    properties: ['openDirectory', 'createDirectory']
  });
  return (!res.canceled && res.filePaths && res.filePaths[0]) ? res.filePaths[0] : null;
});
ipcMain.handle('export:write-file', async (event, target, data) => {
  if (typeof target !== 'string' || !path.isAbsolute(target)) throw new Error('无效的导出路径');
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (buf.length > 200 * 1024 * 1024) throw new Error('导出文件过大');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buf);
  log('export saved ->', target);
  return target;
});
ipcMain.handle('export:write-files', async (event, dir, files) => {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw new Error('无效的导出文件夹');
  if (!Array.isArray(files) || !files.length) throw new Error('没有可导出的内容');
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const f of files) {
    const buf = Buffer.isBuffer(f && f.data) ? f.data : Buffer.from((f && f.data) || []);
    if (buf.length > 200 * 1024 * 1024) throw new Error('导出文件过大');
    const dest = uniqueTargetPath(dir, safeExportName(f && f.name || 'export'));
    fs.writeFileSync(dest, buf);
    log('export saved ->', dest);
    out.push({ name: path.basename(dest), path: dest });
  }
  return out;
});
ipcMain.on('theme:set', (event, mode) => {
  if (mode !== 'system' && mode !== 'light' && mode !== 'dark') return;
  nativeTheme.themeSource = mode;
  const dark = nativeTheme.shouldUseDarkColors;
  try { for (const w of BrowserWindow.getAllWindows()) w.setBackgroundColor(dark ? '#0e1116' : '#f0f1f3'); } catch(e) {}
  log('theme ->', mode, dark ? 'dark' : 'light');
});
function setupDownloads() {
  session.defaultSession.on('will-download', (event, item) => {
    try {
      const dir = getDownloadDir();
      fs.mkdirSync(dir, { recursive: true });
      const dest = uniqueTargetPath(dir, item.getFilename());
      item.setSavePath(dest);
      log('download ->', dest);
      item.once('done', (evt, state) => {
        if (state === 'completed') log('download completed', dest);
        else if (state !== 'cancelled') log('download failed', state, dest);
      });
    } catch(e) { log('download path error', e); }
  });
}

/* ---------- 窗口与 cookie/缓存隔离 ---------- */
const WINDOW_STATE_FILE = path.join(dataDir, 'window-state.json');
function readWindowState() {
  try {
    const o = JSON.parse(fs.readFileSync(WINDOW_STATE_FILE, 'utf8'));
    if (o && Number.isFinite(o.width) && Number.isFinite(o.height)) return o;
  } catch(e) {}
  return null;
}
function saveWindowState(win) {
  try {
    const b = win.getNormalBounds();
    const prev = readWindowState() || {};
    fs.writeFileSync(WINDOW_STATE_FILE, JSON.stringify({
      x: b.x, y: b.y, width: b.width, height: b.height,
      isMaximized: win.isMaximized(), isMinimized: win.isMinimized()
    }, null, 2), 'utf8');
  } catch(e) { log('window-state 写入失败', e); }
}
function windowBoundsFromState() {
  const saved = readWindowState() || {};
  const display = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(1080, Math.min(Number(saved.width) || 1480, display.width - 30));
  const height = Math.max(680, Math.min(Number(saved.height) || 960, display.height - 30));
  const candidate = { width, height };
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const visible = screen.getAllDisplays().some(d => {
      const a = d.workArea;
      return saved.x < a.x + a.width - 120 && saved.x + width > a.x + 120 &&
             saved.y < a.y + a.height - 80 && saved.y + height > a.y + 80;
    });
    if (visible) { candidate.x = saved.x; candidate.y = saved.y; }
  }
  return { bounds: candidate, saved };
}

let mainWindow = null;

function childWindowOptions() {
  return {
    width: 1120, height: 860, minWidth: 900, minHeight: 650,
    backgroundColor: '#f4f4f5', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, spellcheck: false
    }
  };
}

function createMainWindow() {
  const st = windowBoundsFromState();
  mainWindow = new BrowserWindow({
    ...st.bounds,
    title: APP_NAME, show: false, backgroundColor: '#f0f1f3',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, spellcheck: false
    }
  });
  if (st.saved.isMaximized) mainWindow.maximize();

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === SCHEME + ':' && u.hostname === HOST && u.pathname === '/draw.html') {
        return { action: 'allow', overrideBrowserWindowOptions: childWindowOptions() };
      }
      if (u.protocol === 'http:' || u.protocol === 'https:') shell.openExternal(url);
    } catch(e) {}
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url === START_URL) return;
    let ok = false;
    try { const u = new URL(url); ok = u.protocol === SCHEME + ':' && u.hostname === HOST; } catch(e) {}
    if (!ok) { event.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  mainWindow.webContents.on('will-attach-webview', e => e.preventDefault());
  mainWindow.webContents.on('render-process-gone', (event, details) => {
    log('render-process-gone', details);
    dialog.showErrorBox('界面进程已退出', '请重新打开简谱陶笛谱。错误码：' + (details.reason || 'unknown'));
  });
  mainWindow.webContents.on('did-create-window', child => {
    try { child.setMenuBarVisibility(false); } catch(e) {}
  });
  mainWindow.once('ready-to-show', () => {
    if (!isSmoke) mainWindow.show();
    if (isSmoke && process.env.OCARINA_DEVTOOLS) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });
  mainWindow.on('close', () => saveWindowState(mainWindow));
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(START_URL).catch(err => log('loadURL 失败', err));
  if (isSmoke) {
    // 供打包/开发自测用：页面加载完成后在窗口里执行测试，结果写到文件并退出，不显示窗口。
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const smoke = require('./smoke.cjs');
        await smoke.run({ win: mainWindow, app, dataDir, log });
        app.exit(0);
      } catch(err) {
        try { fs.writeFileSync(process.env.OCARINA_SMOKE_OUT || path.join(dataDir, 'smoke-error.txt'), (err && err.stack || err) + '\n'); } catch(e) {}
        app.exit(1);
      }
    });
  }
}

/* ---------- 启动 ---------- */
// 单实例：第二次双击只把已开的窗口拉到前面，不再开第二个进程。
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.on('window-all-closed', () => { writeStoreNow(); if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { writeStoreNow(); });
  app.on('will-quit', () => { writeStoreNow(); });
  app.whenReady().then(async () => {
    log('启动', APP_NAME, app.getVersion(), 'data=' + dataDir, 'dolce=' + fs.existsSync(DOLCE_EXE));
    loadStore();
    protocol.handle(SCHEME, handleAppRequest);
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => callback(false));
    setupDownloads();
    createMainWindow();
  }).catch(err => { log('启动失败', err); app.exit(1); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
}

app.on('before-quit', () => { try { writeStoreNow(); } catch(e) {} });
