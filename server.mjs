#!/usr/bin/env node
/**
 * 沿途记账的本地静态服务器（零依赖）。
 * 仅用于把应用通过 http://127.0.0.1 打开；账本数据仍只保存在浏览器 localStorage。
 */

import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // 云同步 API 在独立域名上：线上是 Cloudflare Worker，本地 E2E 用 8787 的模拟服务。
    "connect-src 'self' https://*.pages.dev https://*.workers.dev http://127.0.0.1:8787",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

function parseArguments(argv) {
  const options = {
    port: process.env.PORT ? Number(process.env.PORT) : 4173,
    host: process.env.HOST || '127.0.0.1',
    open: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--open' || arg === '-o') {
      options.open = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--port' || arg === '-p') {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) throw new Error('--port 后面需要填写端口号。');
      options.port = Number(value);
    } else if (arg.startsWith('--port=')) {
      options.port = Number(arg.slice('--port='.length));
    } else if (arg === '--host') {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined) throw new Error('--host 后面需要填写监听地址。');
      options.host = value;
    } else if (arg.startsWith('--host=')) {
      options.host = arg.slice('--host='.length);
    } else {
      throw new Error(`不认识的参数：${arg}`);
    }
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error('端口号必须是 0 到 65535 之间的整数。');
  }
  if (!options.host || /\s/.test(options.host)) {
    throw new Error('监听地址不能为空，也不能包含空白字符。');
  }
  return options;
}

function printHelp() {
  console.log([
    '沿途记账 · 本地服务器',
    '',
    '用法：',
    '  npm run serve                         在本机 http://127.0.0.1:4173 启动',
    '  npm run serve -- --port 4180          换一个端口',
    '  npm run serve -- --open               启动后自动打开默认浏览器',
    '  npm run serve -- --host 0.0.0.0       允许同一 Wi-Fi 下的手机访问（请自行留意网络安全）',
    '',
    '也可以直接用浏览器打开 index.html；使用服务器可以体验离线缓存与“安装到主屏幕”。',
  ].join('\n'));
}

function sendText(response, statusCode, text, extraHeaders = {}) {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  const body = Buffer.from(text, 'utf8');
  response.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  response.end(body);
}

/**
 * 把 URL 路径解析为 ROOT 内的文件；任何试图离开根目录的路径都会被拒绝。
 */
function resolvePathname(rawUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname);
  } catch (error) {
    return { statusCode: 400, message: '请求地址无法解析。' };
  }
  if (pathname.includes('\0')) {
    return { statusCode: 400, message: '请求地址不合法。' };
  }
  if (pathname === '/favicon.ico') pathname = '/icons/favicon-32.png';
  const candidate = path.resolve(ROOT, `.${pathname}`);
  const relative = path.relative(ROOT, candidate);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return { statusCode: 403, message: '不能访问这个位置。' };
  }
  return { pathname, candidate };
}

async function resolveFile(candidate, pathname) {
  let info;
  try {
    info = await stat(candidate);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
  let filePath = candidate;
  let fileInfo = info;
  if (info.isDirectory()) {
    filePath = path.join(candidate, 'index.html');
    try {
      fileInfo = await stat(filePath);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    }
    if (!fileInfo.isFile()) return null;
  } else if (!info.isFile()) {
    return null;
  }
  return { filePath, fileInfo, pathname };
}

async function handleRequest(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendText(response, 405, '这个本地服务器只支持 GET 和 HEAD。', { Allow: 'GET, HEAD' });
    return;
  }

  const resolved = resolvePathname(request.url || '/');
  if (resolved.statusCode) {
    sendText(response, resolved.statusCode, resolved.message);
    return;
  }

  const file = await resolveFile(resolved.candidate, resolved.pathname);
  if (!file) {
    sendText(response, 404, '没有找到这个文件。', { 'Cache-Control': 'no-store' });
    return;
  }

  const extension = path.extname(file.filePath).toLowerCase();
  const contentType = MIME_TYPES[extension] || 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'Content-Length': file.fileInfo.size,
    // 本地开发时始终向服务器确认更新，离线体验交给 Service Worker。
    'Cache-Control': 'no-cache',
    ...SECURITY_HEADERS,
  };
  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  const stream = createReadStream(file.filePath);
  stream.on('error', (error) => {
    console.error('读取文件失败：', error.message);
    response.destroy();
  });
  stream.pipe(response);
}

function getNetworkAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
    }
  }
  return [...new Set(addresses)];
}

function openBrowser(url) {
  let command;
  let args;
  if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', url];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch (error) {
    console.warn('没能自动打开浏览器，请手动复制上面的地址打开。');
  }
}

function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(`参数有误：${error.message}\n`);
    printHelp();
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    printHelp();
    return;
  }

  const server = http.createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      console.error('处理请求失败：', error);
      if (!response.headersSent) {
        sendText(response, 500, '服务器处理请求时出了点问题。');
      } else {
        response.destroy();
      }
    });
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`端口 ${options.port} 已被占用。换一个端口试试：`);
      console.error(`  npm run serve -- --port ${options.port + 1}`);
    } else if (error.code === 'EACCES') {
      console.error(`没有权限监听端口 ${options.port}，请换一个大于 1024 的端口。`);
    } else {
      console.error('服务器启动失败：', error.message);
    }
    process.exitCode = 1;
  });

  server.listen(options.port, options.host, () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : options.port;
    const wildcard = options.host === '0.0.0.0' || options.host === '::';
    const displayHost = wildcard ? '127.0.0.1' : options.host;
    const localUrl = `http://${displayHost}:${port}/`;
    console.log('沿途记账已经在本机启动：');
    console.log(`  ${localUrl}`);
    if (wildcard) {
      const addresses = getNetworkAddresses();
      if (addresses.length > 0) {
        console.log('同一 Wi-Fi 下的手机或其他设备可以访问：');
        for (const ip of addresses) console.log(`  http://${ip}:${port}/`);
        console.log('（仅在同一可信局域网中使用；账本不会上传到互联网。）');
      }
    }
    console.log('按 Ctrl+C 停止服务器。');
    if (options.open) openBrowser(localUrl);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
