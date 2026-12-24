// 发布前统一给源码中的本地资源引用写入时间戳版本号 ?v=...
// 用法: node scripts/stamp-version.js [--version=xxx]
// 参考 MovieEngine 的 stamp-version.js，针对本项目：
//   1) 所有 HTML 中的本地 href/src/poster（带扩展名的资源）追加或更新 ?v=版本号
//   2) index.html 中的 DEFAULT_VERSION 常量（驱动运行时加载的 JS / CSS / 音频 ?v=）
//   3) CSS 中的本地 url(...) 资源（如有）

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function makeTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
}

function parseArgs(argv) {
  let version = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--version=')) version = arg.slice('--version='.length);
    else if (arg === '--version' && argv[i + 1]) version = argv[++i];
  }
  if (version && !/^[A-Za-z0-9._-]+$/.test(version)) {
    throw new Error(`非法版本号: ${version}`);
  }
  return version;
}

const version = parseArgs(process.argv.slice(2)) || makeTimestamp();

function withVersionParam(url) {
  if (!url) return url;
  if (/^(https?:|data:|blob:|mailto:|javascript:|\/\/|#)/i.test(url)) return url;
  const hashIndex = url.indexOf('#');
  let pathPart = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashPart = hashIndex >= 0 ? url.slice(hashIndex) : '';
  pathPart = pathPart
    .replace(/([?&])v=[^&]*&?/g, (match, sep) => (sep === '?' ? '?' : '&'))
    .replace(/[?&]$/, '');
  const sep = pathPart.includes('?') ? '&' : '?';
  return `${pathPart}${sep}v=${encodeURIComponent(version)}${hashPart}`;
}

function rewriteHtml(html) {
  // 1) 静态属性 href / src / poster
  html = html.replace(/\b(href|src|poster)="([^"]+)"/g, (match, attr, value) => {
    if (!value) return match;
    if (/^(https?:|data:|blob:|mailto:|javascript:|tel:|#|\/\/)/i.test(value)) return match;
    const pathPart = value.split('#')[0].split('?')[0];
    if (!pathPart) return match;
    // 只给带扩展名的本地资源/页面加版本号
    if (!/\.[A-Za-z0-9]{1,8}$/.test(pathPart)) return match;
    return `${attr}="${withVersionParam(value)}"`;
  });
  // 2) 默认版本常量（运行时拼到 JS / CSS / 音频 URL 上）
  html = html.replace(/(var\s+DEFAULT_VERSION\s*=\s*['"])[^'"]*(['"])/, (m, a, b) => `${a}${version}${b}`);
  return html;
}

function rewriteCss(css) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, quote, value) => {
    if (!value) return match;
    if (/^(https?:|data:|blob:|\/\/|#)/i.test(value)) return match;
    const pathPart = value.split('#')[0].split('?')[0];
    if (!/\.[A-Za-z0-9]{1,8}$/.test(pathPart)) return match;
    return `url(${quote}${withVersionParam(value)}${quote})`;
  });
}

function rewriteFile(filePath, rewriter) {
  const before = fs.readFileSync(filePath, 'utf8');
  const after = rewriter(before);
  if (after !== before) {
    fs.writeFileSync(filePath, after);
    return true;
  }
  return false;
}

const SKIP_DIRS = new Set(['.git', 'dist', 'node_modules']);

function walk(dir, extensions, rewriter) {
  let changed = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      changed += walk(full, extensions, rewriter);
    } else if (entry.isFile() && extensions.includes(path.extname(entry.name).toLowerCase())) {
      if (rewriteFile(full, rewriter)) changed++;
    }
  }
  return changed;
}

let changed = 0;
changed += walk(ROOT, ['.html', '.htm'], rewriteHtml);
changed += walk(path.join(ROOT, 'css'), ['.css'], rewriteCss);

console.log(`[stamp-version] 版本号: ${version}`);
console.log(`[stamp-version] 已更新 ${changed} 个文件`);
