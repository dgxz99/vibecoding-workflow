import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** 托管文件标记，用于安全区分本工具生成的文件与用户手写文件 */
export const MANAGED_MARKER = 'managed-by: vibecoding-workflow';

/**
 * 生成紧凑时间戳后缀用于自动备份
 */
export function formatTimestamp() {
  const now = new Date();
  const pad = (num) => String(num).padStart(2, '0');
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join('');
}

/**
 * 检查路径是否存在（包含断链的符号链接本身）
 */
export function pathExistsOrSymlink(targetPath) {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

/**
 * 递归复制文件或目录
 */
function copyEntry(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.cpSync(src, dst, { recursive: true, force: true });
  } else {
    fs.copyFileSync(src, dst);
  }
}

/**
 * 同步单个文件或目录到目标位置（支持跨平台软链/Windows Junction 及无权限自动回退复制）
 */
export function syncEntry(src, dst, options = {}) {
  const copy = Boolean(options.copy);
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const label = options.label || path.basename(dst);

  if (!fs.existsSync(src)) {
    throw new Error(`源路径不存在: ${src}`);
  }

  const srcAbs = path.resolve(src);
  const dstAbs = path.resolve(dst);
  const srcIsDir = fs.statSync(srcAbs).isDirectory();

  if (pathExistsOrSymlink(dstAbs)) {
    const dstStat = fs.lstatSync(dstAbs);
    if (dstStat.isSymbolicLink()) {
      const currentTarget = path.resolve(path.dirname(dstAbs), fs.readlinkSync(dstAbs));
      if (!copy && currentTarget === srcAbs) {
        console.log(`[INFO] 已就绪（链接一致）: ${label} -> ${dstAbs}`);
        return { status: 'unchanged', target: dstAbs };
      }
      if (dryRun) {
        console.log(`[DRY-RUN] 移除旧链接: ${dstAbs}`);
      } else {
        fs.unlinkSync(dstAbs);
      }
    } else {
      if (!force) {
        console.warn(
          `[WARN] 跳过 ${label}：目标已存在且非链接 (${dstAbs})。如需覆盖请加 --force（覆盖前会自动备份）`
        );
        return { status: 'skipped', target: dstAbs };
      }
      const backupPath = `${dstAbs}.bak.${formatTimestamp()}`;
      if (dryRun) {
        console.log(`[DRY-RUN] 备份已有路径: ${dstAbs} -> ${backupPath}`);
      } else {
        fs.renameSync(dstAbs, backupPath);
        console.log(`[INFO] 已备份已有路径: ${dstAbs} -> ${backupPath}`);
      }
    }
  }

  if (dryRun) {
    const verb = copy ? '复制' : '链接';
    console.log(`[DRY-RUN] ${verb}: ${label} -> ${dstAbs}`);
    return { status: 'dry-run', target: dstAbs };
  }

  fs.mkdirSync(path.dirname(dstAbs), { recursive: true });

  if (copy) {
    copyEntry(srcAbs, dstAbs);
    console.log(`[INFO] 已复制: ${label} -> ${dstAbs}`);
    return { status: 'copied', target: dstAbs };
  }

  try {
    let linkType = 'file';
    if (srcIsDir) {
      // Windows 上使用 junction 免管理员权限创建目录链接
      linkType = process.platform === 'win32' ? 'junction' : 'dir';
    }
    fs.symlinkSync(srcAbs, dstAbs, linkType);
    console.log(`[INFO] 已链接: ${label} -> ${dstAbs}`);
    return { status: 'linked', target: dstAbs };
  } catch (err) {
    if (process.platform === 'win32' && err && (err.code === 'EPERM' || err.code === 'EACCES')) {
      copyEntry(srcAbs, dstAbs);
      console.log(`[INFO] Windows 无符号链接权限，已自动回退为复制: ${label} -> ${dstAbs}`);
      return { status: 'copied-fallback', target: dstAbs };
    }
    throw err;
  }
}

/**
 * 安全写入托管渲染文件：同内容跳过，已托管自动更新，非托管需 --force 先备份
 */
export function writeManagedFile(targetPath, content, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const marker = options.marker || MANAGED_MARKER;
  const targetAbs = path.resolve(targetPath);

  if (pathExistsOrSymlink(targetAbs)) {
    const stat = fs.lstatSync(targetAbs);
    if (stat.isSymbolicLink()) {
      if (dryRun) {
        console.log(`[DRY-RUN] 替换旧链接并渲染写入: ${targetAbs}`);
        return { status: 'dry-run', target: targetAbs };
      }
      fs.unlinkSync(targetAbs);
    } else {
      const existingContent = fs.readFileSync(targetAbs, 'utf8');
      if (existingContent === content) {
        console.log(`[INFO] 已是最新: ${targetAbs}`);
        return { status: 'unchanged', target: targetAbs };
      }
      const isManaged = existingContent.includes(marker);
      if (!isManaged) {
        if (!force) {
          console.warn(
            `[WARN] 跳过非托管文件: ${targetAbs}（如需覆盖请加 --force，覆盖前会自动备份）`
          );
          return { status: 'skipped', target: targetAbs };
        }
        const backupPath = `${targetAbs}.bak.${formatTimestamp()}`;
        if (dryRun) {
          console.log(`[DRY-RUN] 备份非托管文件: ${targetAbs} -> ${backupPath}`);
        } else {
          fs.renameSync(targetAbs, backupPath);
          console.log(`[INFO] 已备份非托管文件: ${targetAbs} -> ${backupPath}`);
        }
      }
    }
  }

  if (dryRun) {
    console.log(`[DRY-RUN] 渲染写入: ${targetAbs}`);
    return { status: 'dry-run', target: targetAbs };
  }

  fs.mkdirSync(path.dirname(targetAbs), { recursive: true });
  fs.writeFileSync(targetAbs, content, 'utf8');
  console.log(`[INFO] 已渲染写入: ${targetAbs}`);
  return { status: 'written', target: targetAbs };
}

/**
 * 读取本机 vibe 状态偏好文件
 */
export function loadState(stateFilePath) {
  if (!fs.existsSync(stateFilePath)) {
    return {
      adapters: [],
      skillsDir: '',
      schemasDir: '',
      globalRulesPaths: [],
      copyMode: false
    };
  }
  const raw = fs.readFileSync(stateFilePath, 'utf8');
  const parsed = JSON.parse(raw);
  const paths = Array.isArray(parsed.globalRulesPaths) ? [...parsed.globalRulesPaths] : [];
  if (typeof parsed.syncAgentsPath === 'string' && parsed.syncAgentsPath.length > 0) {
    if (!paths.includes(parsed.syncAgentsPath)) {
      paths.push(parsed.syncAgentsPath);
    }
  }
  return {
    adapters: Array.isArray(parsed.adapters) ? parsed.adapters : [],
    skillsDir: typeof parsed.skillsDir === 'string' ? parsed.skillsDir : '',
    schemasDir: typeof parsed.schemasDir === 'string' ? parsed.schemasDir : '',
    globalRulesPaths: paths,
    copyMode: Boolean(parsed.copyMode)
  };
}

/**
 * 保存本机 vibe 状态偏好文件
 */
export function saveState(stateFilePath, state, dryRun = false) {
  if (dryRun) {
    console.log(`[DRY-RUN] 保存状态偏好: ${stateFilePath}`);
    return;
  }
  fs.mkdirSync(path.dirname(stateFilePath), { recursive: true });
  fs.writeFileSync(stateFilePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

/**
 * 跨平台执行外部命令（Windows 自动兼容 .cmd/.ps1 包装命令）
 */
export function runExternalCommand(command, args, options = {}) {
  const spawnOptions = {
    cwd: options.cwd || process.cwd(),
    env: options.env || process.env,
    encoding: 'utf8',
    stdio: options.inheritStdio ? 'inherit' : 'pipe',
    shell: process.platform === 'win32'
  };
  return spawnSync(command, args, spawnOptions);
}
