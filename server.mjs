// 简谱 → 陶笛谱 本地服务：静态页面 + /ocr（调用 tools/dolce/dolce.exe 离线识谱）
// 用法：node server.mjs   （端口默认 8765，可用环境变量 PORT 改）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8765);
const DOLCE_DIR = path.join(__dirname, 'tools', 'dolce');
const DOLCE = path.join(DOLCE_DIR, process.platform === 'win32' ? 'dolce.exe' : 'dolce');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function json(res, status, obj){
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function handleOcr(req, res, u){
  const name = (u.searchParams.get('name') || 'a.png').toLowerCase();
  const ext = path.extname(name).replace('.', '');
  const allowed = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'pdf'];
  if (!allowed.includes(ext)) {
    return json(res, 400, { ok: false, error: '只支持 jpg / png / webp / bmp / tif / pdf' });
  }
  if (!fs.existsSync(DOLCE)) {
    return json(res, 500, { ok: false, error: '找不到识谱程序：' + DOLCE });
  }

  const chunks = [];
  let size = 0;
  req.on('data', c => {
    size += c.length;
    if (size > 40 * 1024 * 1024) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    // 临时目录放在项目内，避免系统 TEMP 权限问题
    const baseTmp = path.join(__dirname, '_tmp');
    try { fs.mkdirSync(baseTmp, { recursive: true }); } catch (e) {}
    const tmpDir = fs.mkdtempSync(path.join(baseTmp, 'ocr-'));
    const inFile = path.join(tmpDir, 'in.' + ext);
    const outFile = path.join(tmpDir, 'out.123');
    try { fs.writeFileSync(inFile, Buffer.concat(chunks)); }
    catch (e) { return json(res, 500, { ok: false, error: '写临时文件失败：' + e.message }); }

    const started = Date.now();
    execFile(DOLCE, ['omr', inFile, '-f', '123', '-o', outFile], {
      cwd: DOLCE_DIR,
      timeout: 240000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true
    }, (err, stdout, stderr) => {
      const cleanup = () => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {} };
      if (err) {
        cleanup();
        return json(res, 500, { ok: false, error: String(err.message || err) + (stderr ? '\n' + String(stderr).slice(0, 800) : '') });
      }
      if (!fs.existsSync(outFile)) {
        cleanup();
        return json(res, 500, { ok: false, error: '识谱没有输出：' + String(stderr || stdout).slice(0, 800) });
      }
      const text = fs.readFileSync(outFile, 'utf8');
      cleanup();
      json(res, 200, { ok: true, text, ms: Date.now() - started });
    });
  });
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');

  if (u.pathname === '/ocr' && req.method === 'POST') return handleOcr(req, res, u);
  if (u.pathname === '/health') {
    return json(res, 200, { ok: true, dolce: fs.existsSync(DOLCE), platform: process.platform });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); return res.end('Method Not Allowed');
  }

  let rel = decodeURIComponent(u.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(__dirname, path.normalize(rel));
  if (!file.startsWith(__dirname)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log('简谱→陶笛谱 已启动：' + url);
  console.log('识谱程序：' + (fs.existsSync(DOLCE) ? DOLCE : '未找到（识谱按钮将不可用）'));
  console.log('按 Ctrl+C 结束。');
  if (!process.env.NO_OPEN) {
    try {
      if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', url], { windowsHide: true });
      else if (process.platform === 'darwin') execFile('open', [url]);
      else execFile('xdg-open', [url]);
    } catch (e) {}
  }
});
