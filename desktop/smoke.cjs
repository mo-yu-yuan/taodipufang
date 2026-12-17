'use strict';

// 开发和打包后的自测入口：electron . --smoke-test（由 main.cjs 在隐藏窗口里执行）
// 正式用户不会触发，只有带 --smoke-test 参数才运行。
const fs = require('node:fs');
const path = require('node:path');

async function run({ win, app, dataDir, log }) {
  const checks = [];
  let failed = false;
  const check = (name, ok, detail) => {
    checks.push({ name, ok: !!ok, detail: detail === undefined ? '' : detail });
    if (!ok) failed = true;
    try { log((ok ? 'SMOKE OK ' : 'SMOKE FAIL ') + name + (detail ? ' :: ' + detail : '')); } catch(e) {}
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const root = app.getAppPath();
  const dlDir = path.resolve(process.env.OCARINA_DOWNLOAD_DIR || app.getPath('downloads'));
  let source = '';
  try { source = fs.readFileSync(path.join(root, 'gaosini-corrected.123'), 'utf8'); } catch(e) {}
  if (!source) {
    source = 'T: 桌面自测\n1=C 4/4\n' + Array.from({ length: 90 }, () => '1 2 3 4').join(' | ');
  }
  let imgB64 = '';
  const imageFile = process.env.OCARINA_SMOKE_IMAGE || path.join(__dirname, 'assets', 'smoke-star.png');
  try { if (fs.existsSync(imageFile)) imgB64 = fs.readFileSync(imageFile).toString('base64'); } catch(e) {}
  check('smoke image fixture exists', !!imgB64, imageFile);

  const script = `
(async () => {
  const out = { alerts: [] };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const realAlert = window.alert;
  window.alert = m => { out.alerts.push(String(m)); };
  try {
    for (let i = 0; i < 120; i++) {
      if (document.querySelector('#info').textContent.includes('音符')) break;
      await sleep(50);
    }
    out.href = location.href;
    out.protocol = location.protocol;
    out.hasStore = !!(window.ocarinaStore && window.ocarinaStore.available);
    out.desktopInfo = window.ocarinaDesktop ? window.ocarinaDesktop.info() : null;
    out.requireType = typeof window.require;
    out.initialInfo = document.querySelector('#info').textContent.replace(/\\s+/g, ' ').trim();
    out.scriptError = document.querySelector('#warnings').textContent.includes('脚本错误');
    out.initialStoreValue = window.ocarinaStore ? window.ocarinaStore.getItem('ocarina12.test.smoke') : null;

    out.health = await (await fetch('/health')).json();
    if (out.hasStore) window.ocarinaStore.setItem('ocarina12.test.smoke', 'smoke-ok');

    const mt = document.getElementById('mTop');
    mt.value = '20';
    mt.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(60);

    if (${JSON.stringify(imgB64)}){
      const raw = atob(${JSON.stringify(imgB64)});
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      window.__smokeStarBytes = bytes;
      const r = await fetch('/ocr?name=smoke-star.png', { method: 'POST', body: bytes });
      const j = await r.json();
      out.ocr = { ok: !!j.ok, ms: j.ms || 0, len: (j.text || '').length, error: j.error || null };
      if (j.ok) out.ocrTextHead = (j.text || '').slice(0, 100);
    }

    const ta = document.getElementById('src');
    ta.value = ${JSON.stringify(source)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(800);
    out.sourceInfo = document.querySelector('#info').textContent.replace(/\\s+/g, ' ').trim();
    out.sourcePages = document.querySelectorAll('#pagesWrap > .page').length;
    out.sourceWarnings = document.querySelector('#warnings').textContent.replace(/\\s+/g, ' ').trim().slice(0, 300);
    out.sourceScriptError = document.querySelector('#warnings').textContent.includes('脚本错误');

    const longBtn = document.getElementById('btnLongPng');
    longBtn.click();
    for (let i = 0; i < 800 && longBtn.disabled; i++) await sleep(50);
    await sleep(300);
    out.longInfo = window.__lastLongInfo || null;
    out.longName = window.__lastLongName || null;
    out.longBlobSize = window.__lastLongBlob ? window.__lastLongBlob.size : 0;
    out.longSavedPath = window.__lastSavedPath || null;
    out.longToast = window.__lastToast || '';

    // 历史记录：自动快照、历史页、载入
    await sleep(1100);
    let hist = [];
    try { hist = JSON.parse(window.ocarinaStore.getItem('ocarina12.history.v1') || '[]'); } catch(e) {}
    out.historyCount = hist.length;
    out.historyTopTitle = hist[0] ? hist[0].title : '';
    out.historyTopNotes = hist[0] ? hist[0].notes : 0;
    out.historyBadge = (document.getElementById('historyCount') || {}).textContent || '';
    document.querySelector('[data-panel-tab="history"]').click();
    await sleep(80);
    out.historyTabVisible = document.getElementById('tabHistory').classList.contains('active') && getComputedStyle(document.getElementById('tabHistory')).display !== 'none';
    out.historyRows = document.querySelectorAll('#historyList .hist-item').length;
    const loadHistBtn = document.querySelector('#historyList [data-hist-act="load"]');
    if (loadHistBtn) loadHistBtn.click();
    await sleep(750);
    out.historyLoaded = !!hist[0] && document.getElementById('src').value === hist[0].source;
    out.historyLoadedTab = (document.querySelector('.panel-tab.active') || {}).dataset ? document.querySelector('.panel-tab.active').dataset.panelTab : '';

    // 设置页：黑夜模式 + 默认缓存位置
    document.querySelector('[data-panel-tab="settings"]').click();
    await sleep(80);
    out.settingsVisible = document.getElementById('tabSettings').classList.contains('active') && getComputedStyle(document.getElementById('tabSettings')).display !== 'none';
    const themeSel = document.getElementById('selTheme');
    themeSel.value = 'dark';
    themeSel.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(180);
    out.darkAttr = document.documentElement.dataset.theme || '';
    out.darkBodyBg = getComputedStyle(document.body).backgroundColor;
    document.getElementById('btnChooseCacheDir').click();
    await sleep(500);
    let st = {};
    try { st = JSON.parse(window.ocarinaStore.getItem('ocarina12.settings.v1') || '{}'); } catch(e) {}
    out.settingsAfter = st;
    out.cachePathText = (document.getElementById('settingsCachePath') || {}).textContent || '';
    out.cachePicked = st.cacheDir === out.desktopInfo.downloadsDir;
    if (window.__smokeStarBytes){
      const r2 = await fetch('/ocr?name=smoke-after-cache.png', { method: 'POST', body: window.__smokeStarBytes });
      const j2 = await r2.json();
      out.ocrAfterCache = { ok: !!j2.ok, error: j2.error || null };
    }

    // PNG 批量导出：先选文件夹，再写入并提示成功
    document.querySelector('[data-panel-tab="edit"]').click();
    await sleep(60);
    ta.value = 'T: PNG导出测试\\n1=C 4/4\\n1 2 3 4 |';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(800);
    const pngBtn = document.getElementById('btnPng');
    pngBtn.click();
    for (let i = 0; i < 400 && pngBtn.disabled; i++) await sleep(50);
    for (let i = 0; i < 120 && !(window.__lastSavedPaths && window.__lastSavedPaths.length); i++) await sleep(50);
    out.pngSavedPaths = window.__lastSavedPaths || [];
    out.pngToast = window.__lastToast || '';
    out.pngName = window.__lastSavedName || '';
    out.finalScriptError = document.querySelector('#warnings').textContent.includes('脚本错误');
  } catch (err) {
    out.error = String(err && err.stack || err);
  }
  window.alert = realAlert;
  return out;
})()
`;
  let r = null;
  try { r = await win.webContents.executeJavaScript(script, true); }
  catch(e) { r = { error: String(e && e.stack || e) }; }

  check('renderer returned a result', !!(r && !r.error), r && r.error || '');
  if (r) {
    check('protocol is ocarina:', r.protocol === 'ocarina:', r.protocol);
    check('no JS error during startup', !r.scriptError);
    check('preload store bridge is available', r.hasStore);
    check('Node require is not exposed to the page', r.requireType === 'undefined', r.requireType);
    check('app info is readable', !!(r.desktopInfo && r.desktopInfo.dataDir), r.desktopInfo && r.desktopInfo.dataDir);
    check('/health responds OK', !!(r.health && r.health.ok && r.health.dolce), JSON.stringify(r.health || {}));
    check('OCR via ocarina:// protocol succeeded', !!(r.ocr && r.ocr.ok && r.ocr.len > 10), JSON.stringify(r.ocr || {}));
    check('score source rendered', (r.sourcePages || 0) >= 1 && !r.sourceScriptError, r.sourceInfo || '');
    check('long image rendered', !!(r.longInfo && r.longInfo.height > 1000 && r.longInfo.width === 1588), JSON.stringify(r.longInfo || {}));
    check('renderer saw no alerts', !(r.alerts && r.alerts.length), (r.alerts || []).join(' | '));
    check('long export showed “导出…到…成功” toast at chosen path',
      !!(r.longSavedPath && r.longToast && r.longToast.includes('导出 长图 到 ') && r.longToast.endsWith(' 成功') && r.longToast.includes(r.longSavedPath)),
      r.longToast || '');
    check('history auto-captured the edited score',
      r.historyCount >= 1 && r.historyRows >= 1 && r.historyTopNotes > 0 && r.historyBadge === String(r.historyCount),
      JSON.stringify({count:r.historyCount, rows:r.historyRows, title:r.historyTopTitle, notes:r.historyTopNotes, badge:r.historyBadge}));
    check('history tab load restores source and returns to editor',
      !!(r.historyLoaded && r.historyLoadedTab === 'edit'),
      JSON.stringify({loaded:r.historyLoaded, tab:r.historyLoadedTab}));
    check('settings dark mode applied to app and paper',
      r.darkAttr === 'dark' && r.darkBodyBg === 'rgb(14, 17, 22)',
      r.darkAttr + ' ' + r.darkBodyBg);
    check('default cache location picked in settings',
      !!(r.cachePicked && r.settingsAfter && r.settingsAfter.cacheDir === dlDir && r.cachePathText.includes(dlDir)),
      JSON.stringify({picked:r.cachePicked, cache:r.settingsAfter && r.settingsAfter.cacheDir, text:r.cachePathText}));
    check('OCR still works after cache location change', !!(r.ocrAfterCache && r.ocrAfterCache.ok), JSON.stringify(r.ocrAfterCache || {}));
    check('PNG export prompts folder and shows success toast',
      !!(r.pngSavedPaths && r.pngSavedPaths.length >= 1 && r.pngToast && r.pngToast.includes('导出 PNG 到 ') && r.pngToast.includes('成功') && r.pngToast.includes(dlDir)),
      r.pngToast || '');
    let pngFilesOk = !!(r.pngSavedPaths && r.pngSavedPaths.length >= 1);
    if (pngFilesOk) for (const p of r.pngSavedPaths) if (!fs.existsSync(p)) pngFilesOk = false;
    check('PNG export wrote the chosen files', pngFilesOk, (r.pngSavedPaths || []).join(' | '));
    check('no JS error after history/settings/export actions', !r.finalScriptError, String(r.finalScriptError));
  }

  // 等主进程把 store 写盘（setItem 是异步批量写）
  await sleep(500);
  let storeObj = null;
  try { storeObj = JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8')); } catch(e) {}
  check('store.json exists', !!storeObj);
  check('store.json saved test key', !!(storeObj && storeObj.data && storeObj.data['ocarina12.test.smoke'] === 'smoke-ok'));
  let marginsSaved = null;
  try { marginsSaved = JSON.parse(storeObj.data['ocarina12.pageMargins.v1']); } catch(e) {}
  check('UI margin setting reached store.json', !!(marginsSaved && marginsSaved.top === 20), JSON.stringify(marginsSaved || null));
  let settingsSaved = null;
  try { settingsSaved = JSON.parse(storeObj.data['ocarina12.settings.v1'] || 'null'); } catch(e) {}
  check('settings reached store.json (dark + cacheDir)', !!(settingsSaved && settingsSaved.theme === 'dark' && settingsSaved.cacheDir === dlDir), JSON.stringify(settingsSaved || null));
  let historySaved = [];
  try { historySaved = JSON.parse(storeObj.data['ocarina12.history.v1'] || '[]'); } catch(e) {}
  check('history reached store.json', Array.isArray(historySaved) && historySaved.length >= 1 && historySaved.some(h => h.title === (r && r.historyTopTitle)), 'entries=' + (historySaved.length || 0) + ' title=' + (r && r.historyTopTitle));

  // 等 electron 的下载事件把长图写入临时下载目录
  let longFile = null;
  for (let i = 0; i < 200 && !longFile; i++) {
    try {
      longFile = fs.readdirSync(dlDir).find(f => f.endsWith('-长图.png')) || null;
    } catch(e) {}
    if (!longFile) await sleep(100);
  }
  check('long image was downloaded to downloads dir', !!longFile, longFile || '');
  if (longFile) {
    const b = fs.readFileSync(path.join(dlDir, longFile));
    let w = 0, h = 0;
    if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      w = b.readUInt32BE(16); h = b.readUInt32BE(20);
    }
    check('downloaded long image is a valid PNG', w === (r && r.longInfo ? r.longInfo.width : 0) && h === (r && r.longInfo ? r.longInfo.height : 0), w + 'x' + h + ' ' + b.length + ' bytes');
  }
  check('custom cache dir was used for OCR temp files', fs.existsSync(path.join(dlDir, 'ocr-tmp')), path.join(dlDir, 'ocr-tmp'));

  const result = { passed: !failed, checks, renderer: r || null };
  const outFile = process.env.OCARINA_SMOKE_OUT || path.join(dataDir, 'smoke-result.json');
  try { fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8'); } catch(e) {}
  log('SMOKE SUMMARY: ' + (failed ? 'FAILED' : 'PASSED') + ' -> ' + outFile);
  if (failed) throw new Error('desktop smoke test failed');
  return result;
}

module.exports = { run };
