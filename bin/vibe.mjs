#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { runDoctor } from '../lib/doctor.mjs';
import { runInit } from '../lib/init.mjs';
import { REPO_ROOT } from '../lib/paths.mjs';
import { runSetup, runSync } from '../lib/setup.mjs';

/**
 * 读取 package.json 版本号
 */
function readVersion() {
  const pkgPath = path.join(REPO_ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  return pkg.version || '1.0.0';
}

/**
 * 打印主命令总览帮助
 */
function printMainUsage() {
  const lines = [
    `vibe v${readVersion()} — 跨平台 AI 工程工作流 CLI（Linux / macOS / Windows PowerShell 7）`,
    '',
    '用法: vibe <子命令> [选项]',
    '',
    '子命令:',
    '  setup    本机部署：交互式同步 Skills、OpenSpec 自定义 Schemas、全局 AGENTS.md 与工具适配层',
    '  init     项目初始化：自动探测技术栈，交互或按参数创建 repo / store / local 统一 openspec/ 目录',
    '  sync     快速同步：按本机偏好重渲染已启用的工具适配层并校准 Skills / Schemas',
    '  doctor   只读体检：检查 Node 版本、OpenSpec CLI、Schemas、Skills 与适配层健康状态',
    '  help     显示帮助信息（也支持 vibe <子命令> --help）',
    '',
    '常用示例:',
    '  vibe setup                      # 交互式部署本机环境',
    '  vibe doctor                     # 一键体检本机配置状态',
    '  vibe init                       # 在任意业务目录启动交互初始化向导',
    '  vibe init --mode store          # 公司主力仓库一键无痕外置初始化',
    '  vibe sync                       # 改动 agents/ 或 adapters/ 后一键重渲染'
  ];
  console.log(lines.join('\n'));
}

async function main() {
  const args = process.argv.slice(2);
  const subcommand = args[0];

  if (!subcommand || subcommand === '-h' || subcommand === '--help' || subcommand === 'help') {
    printMainUsage();
    return;
  }

  if (subcommand === '-v' || subcommand === '--version') {
    console.log(readVersion());
    return;
  }

  const restArgs = args.slice(1);
  if (subcommand === 'setup') {
    await runSetup(restArgs);
  } else if (subcommand === 'init') {
    await runInit(restArgs);
  } else if (subcommand === 'sync') {
    await runSync(restArgs);
  } else if (subcommand === 'doctor') {
    await runDoctor(restArgs);
  } else {
    throw new Error(`未知子命令: ${subcommand}（运行 vibe --help 查看可用命令）`);
  }
}

try {
  await main();
} catch (err) {
  console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
