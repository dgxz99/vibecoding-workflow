import fs from 'node:fs';
import path from 'node:path';

import { loadAdapterConfig } from './adapters.mjs';
import { MANAGED_MARKER, pathExistsOrSymlink, writeManagedFile } from './fs-sync.mjs';
import { expandHomeDir, REPO_ROOT } from './paths.mjs';

const SOURCE_AGENTS_PATH = path.join(REPO_ROOT, 'AGENTS.md');

/**
 * 构建带托管标记的全局 AGENTS.md 目标内容（兼容 Windows 复制模式热更新）
 */
export function buildManagedGlobalRulesContent() {
  const raw = fs.readFileSync(SOURCE_AGENTS_PATH, 'utf8').trimEnd();
  return `${raw}\n\n<!-- ${MANAGED_MARKER} -->\n`;
}

/**
 * 去除文件末尾托管标记与空白，用于判断实际规则正文是否一致
 */
function stripManagedMarker(content) {
  return content
    .replace(new RegExp(`\\r?\\n?<!--\\s*${MANAGED_MARKER}\\s*-->\\s*$`), '')
    .replace(/\r\n/g, '\n')
    .trimEnd();
}

/**
 * 检查单个全局规则目标文件的当前状态
 */
export function inspectSingleRulesTarget(label, rawPath, expectedContent) {
  const resolvedPath = path.resolve(expandHomeDir(rawPath));
  const expectedBody = stripManagedMarker(expectedContent);

  if (!pathExistsOrSymlink(resolvedPath)) {
    return {
      kind: 'file',
      label,
      path: resolvedPath,
      status: 'missing',
      statusText: '尚未存在（可新建）'
    };
  }

  const stat = fs.lstatSync(resolvedPath);
  if (stat.isSymbolicLink()) {
    const linkTarget = path.resolve(path.dirname(resolvedPath), fs.readlinkSync(resolvedPath));
    if (linkTarget === path.resolve(SOURCE_AGENTS_PATH)) {
      return {
        kind: 'file',
        label,
        path: resolvedPath,
        status: 'up-to-date',
        statusText: '已是最新（软链指向仓库）'
      };
    }
    return {
      kind: 'file',
      label,
      path: resolvedPath,
      status: 'outdated-managed',
      statusText: '旧符号链接（需更新）'
    };
  }

  const existingContent = fs.readFileSync(resolvedPath, 'utf8');
  const existingBody = stripManagedMarker(existingContent);
  const isManaged = existingContent.includes(MANAGED_MARKER);

  if (existingBody === expectedBody) {
    return {
      kind: 'file',
      label,
      path: resolvedPath,
      status: 'up-to-date',
      statusText: '已是最新'
    };
  }

  if (isManaged) {
    return {
      kind: 'file',
      label,
      path: resolvedPath,
      status: 'outdated-managed',
      statusText: '有更新（已托管，可自动更新）'
    };
  }

  return {
    kind: 'file',
    label,
    path: resolvedPath,
    status: 'outdated-unmanaged',
    statusText: '存在手写旧文件（覆盖前自动备份）'
  };
}

/**
 * 汇总选定适配器与自定义路径对应的全部全局规则状态
 */
export function inspectGlobalRulesTargets(adapterNames = [], extraPaths = []) {
  const expectedContent = buildManagedGlobalRulesContent();
  const results = [];
  const seenPaths = new Set();

  for (const adapterName of adapterNames) {
    const cfg = loadAdapterConfig(adapterName);
    if (cfg.globalRulesPath) {
      const target = inspectSingleRulesTarget(adapterName, cfg.globalRulesPath, expectedContent);
      if (!seenPaths.has(target.path)) {
        seenPaths.add(target.path);
        results.push(target);
      }
    } else if (cfg.globalRulesNote) {
      results.push({
        kind: 'ui-only',
        label: adapterName,
        path: '',
        status: 'ui-only',
        statusText: cfg.globalRulesNote
      });
    }
  }

  for (const rawPath of extraPaths) {
    if (!rawPath || rawPath.trim().length === 0) {
      continue;
    }
    const target = inspectSingleRulesTarget('custom', rawPath.trim(), expectedContent);
    if (!seenPaths.has(target.path)) {
      seenPaths.add(target.path);
      results.push(target);
    }
  }

  return results;
}

/**
 * 按选定目标列表执行全局规则写入（统一托管写入，Windows 复制模式亦可自动热更新）
 */
export function applyGlobalRulesTargets(targets, options = {}) {
  const expectedContent = buildManagedGlobalRulesContent();
  const syncedPaths = [];

  for (const target of targets) {
    if (target.kind === 'ui-only') {
      console.log(`[TIP]  [${target.label}] ${target.statusText}`);
      continue;
    }
    if (target.status === 'up-to-date') {
      console.log(`[INFO] 全局规则已是最新: [${target.label}] ${target.path}`);
      syncedPaths.push(target.path);
      continue;
    }
    const res = writeManagedFile(target.path, expectedContent, {
      dryRun: options.dryRun,
      force: options.force
    });
    if (res.status !== 'skipped') {
      syncedPaths.push(target.path);
    }
  }

  return syncedPaths;
}
