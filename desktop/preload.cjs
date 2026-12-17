'use strict';

// 只在沙箱 preload 里暴露两个很窄的桥：
// - ocarinaStore：同步读、异步入队的本地文件 key/value 存储（主进程写 userData/store.json）
// - ocarinaDesktop：版本/数据目录/下载目录等只读信息
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ocarinaStore', {
  available: true,
  getItem(key) {
    const v = ipcRenderer.sendSync('store:get', String(key));
    return v === undefined ? null : v;
  },
  setItem(key, value) {
    ipcRenderer.send('store:set', String(key), String(value));
  },
  removeItem(key) {
    ipcRenderer.send('store:remove', String(key));
  }
});

contextBridge.exposeInMainWorld('ocarinaDesktop', {
  info() { return ipcRenderer.sendSync('app:info'); },
  openDataDir() { ipcRenderer.send('app:open-data-dir'); },
  chooseExportFile(opts) { return ipcRenderer.invoke('export:choose-file', opts || {}); },
  chooseExportDir(opts) { return ipcRenderer.invoke('export:choose-dir', opts || {}); },
  writeExportFile(targetPath, arrayBuffer) {
    return ipcRenderer.invoke('export:write-file', String(targetPath), arrayBuffer);
  },
  writeExportFiles(dirPath, files) {
    return ipcRenderer.invoke('export:write-files', String(dirPath), files || []);
  },
  setTheme(mode) { ipcRenderer.send('theme:set', String(mode || 'system')); }
});
