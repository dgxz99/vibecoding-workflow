import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

/** 配置源仓库根目录 */
export const REPO_ROOT = path.resolve(LIB_DIR, '..');

/** OpenSpec 官方最低 Node.js 版本要求 */
export const MIN_NODE_VERSION = { major: 22, minor: 20, patch: 0 };

/**
 * 将路径开头的 ~ 展开为目标用户主目录
 */
export function expandHomeDir(rawPath, runtime = {}) {
  const home = runtime.homedir || os.homedir();
  const pathLib = runtime.platform === 'win32' ? path.win32 : path;
  if (rawPath === '~') {
    return home;
  }
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return pathLib.join(home, rawPath.slice(2));
  }
  return rawPath;
}

/**
 * 解析跨平台 OpenSpec 用户级自定义 Schema 目录
 * 优先级：XDG_DATA_HOME > Windows LOCALAPPDATA > ~/.local/share
 */
export function resolveOpenSpecSchemasDir(runtime = {}) {
  const platform = runtime.platform || process.platform;
  const env = runtime.env || process.env;
  const home = runtime.homedir || os.homedir();
  const pathLib = platform === 'win32' ? path.win32 : path.posix;

  if (env.XDG_DATA_HOME && env.XDG_DATA_HOME.trim().length > 0) {
    return pathLib.join(env.XDG_DATA_HOME.trim(), 'openspec', 'schemas');
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA && env.LOCALAPPDATA.trim().length > 0
      ? env.LOCALAPPDATA.trim()
      : pathLib.join(home, 'AppData', 'Local');
    return pathLib.join(localAppData, 'openspec', 'schemas');
  }
  return pathLib.join(home, '.local', 'share', 'openspec', 'schemas');
}

/**
 * 解析跨平台标准 Agent Skills 目录
 */
export function resolveSkillsDir(runtime = {}) {
  const platform = runtime.platform || process.platform;
  const home = runtime.homedir || os.homedir();
  const pathLib = platform === 'win32' ? path.win32 : path.posix;
  return pathLib.join(home, '.agents', 'skills');
}

/**
 * 解析本机 vibe CLI 状态记录文件路径（保存已启用的适配器等偏好）
 */
export function resolveStateFilePath(runtime = {}) {
  const platform = runtime.platform || process.platform;
  const env = runtime.env || process.env;
  const home = runtime.homedir || os.homedir();
  const pathLib = platform === 'win32' ? path.win32 : path.posix;

  if (env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim().length > 0) {
    return pathLib.join(env.XDG_CONFIG_HOME.trim(), 'vibecoding-workflow', 'state.json');
  }
  if (platform === 'win32') {
    const appData = env.APPDATA && env.APPDATA.trim().length > 0
      ? env.APPDATA.trim()
      : pathLib.join(home, 'AppData', 'Roaming');
    return pathLib.join(appData, 'vibecoding-workflow', 'state.json');
  }
  return pathLib.join(home, '.config', 'vibecoding-workflow', 'state.json');
}

/**
 * 解析默认外部私有 Store 根目录
 */
export function resolveDefaultStoresRoot(runtime = {}) {
  const platform = runtime.platform || process.platform;
  const home = runtime.homedir || os.homedir();
  const pathLib = platform === 'win32' ? path.win32 : path.posix;
  return pathLib.join(home, 'openspec-stores');
}

/**
 * 解析语义化 Node 版本号（如 v26.13.1）
 */
export function parseNodeVersion(versionStr = process.version) {
  const match = String(versionStr).trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3])
  };
}

/**
 * 判断当前 Node.js 版本是否满足 OpenSpec 最低版本要求
 */
export function isNodeVersionSupported(versionStr = process.version) {
  const parsed = parseNodeVersion(versionStr);
  if (!parsed) {
    return false;
  }
  if (parsed.major !== MIN_NODE_VERSION.major) {
    return parsed.major > MIN_NODE_VERSION.major;
  }
  if (parsed.minor !== MIN_NODE_VERSION.minor) {
    return parsed.minor > MIN_NODE_VERSION.minor;
  }
  return parsed.patch >= MIN_NODE_VERSION.patch;
}

/**
 * 检查目标目录是否为禁止初始化的系统根、盘符根、用户主目录或系统目录
 */
export function getDangerousDirReason(targetDir, runtime = {}) {
  const platform = runtime.platform || process.platform;
  const home = runtime.homedir || os.homedir();
  const pathLib = platform === 'win32' ? path.win32 : path.posix;

  const normalize = (value) => {
    const resolved = pathLib.resolve(value);
    const trimmed = resolved.length > pathLib.parse(resolved).root.length
      ? resolved.replace(/[\\/]+$/, '')
      : resolved;
    if (platform === 'win32') {
      return trimmed.toLowerCase();
    }
    return trimmed;
  };

  const normalizedTarget = normalize(targetDir);
  const normalizedRoot = normalize(pathLib.parse(pathLib.resolve(targetDir)).root);
  const normalizedHome = normalize(home);

  if (normalizedTarget === normalizedRoot) {
    return '目标目录是系统或盘符根目录，禁止在此初始化项目';
  }
  if (normalizedTarget === normalizedHome) {
    return '目标目录是当前用户主目录，禁止将整个主目录初始化为业务项目';
  }

  if (platform === 'win32') {
    const blockedWin = ['c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\users'];
    if (blockedWin.includes(normalizedTarget)) {
      return '目标目录是 Windows 系统目录，禁止初始化';
    }
  } else {
    const blockedPosix = ['/etc', '/usr', '/var', '/bin', '/sbin', '/opt', '/root', '/home', '/tmp'];
    if (blockedPosix.includes(normalizedTarget)) {
      return '目标目录是系统公共目录，禁止直接初始化（请在具体子项目目录中运行）';
    }
  }

  return null;
}

/**
 * 将目录名规范化为 kebab-case 标识（用于默认 Store ID）
 */
export function toKebabCase(rawName) {
  const cleaned = String(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (cleaned.length === 0) {
    return 'project-store';
  }
  return cleaned;
}
