import fs from 'node:fs';
import path from 'node:path';

import { listAvailableAdapters, renderAdapters } from './adapters.mjs';
import { detectInstalledTools } from './detect.mjs';
import { loadState, runExternalCommand, saveState, syncEntry } from './fs-sync.mjs';
import {
  expandHomeDir,
  isNodeVersionSupported,
  MIN_NODE_VERSION,
  REPO_ROOT,
  resolveOpenSpecSchemasDir,
  resolveSkillsDir,
  resolveStateFilePath
} from './paths.mjs';
import { createPrompter } from './prompt.mjs';

/**
 * 打印 vibe setup 帮助说明
 */
function printSetupUsage() {
  const lines = [
    '用法: vibe setup [选项]',
    '',
    '同步本仓库的 Skills、OpenSpec 用户级自定义 Schemas、全局 AGENTS.md 与各工具 SubAgent 适配层。',
    '在交互终端中直接运行 vibe setup 将启动极简交互向导。',
    '',
    '选项:',
    '  --yes                   跳过交互向导，按默认或显式参数执行',
    '  --interactive           强制启用交互向导',
    '  --copy                  使用复制模式替代默认软链 / Windows Junction 模式',
    '  --dry-run               仅预览将执行的操作，不修改磁盘',
    '  --force                 目标存在已有非链接/非托管文件时，先备份再覆盖',
    '  --skills-dir <dir>      自定义 Skills 目录（默认: ~/.agents/skills）',
    '  --schemas-dir <dir>     自定义 OpenSpec 用户级 Schema 目录',
    '  --adapter <list>        渲染指定 SubAgent 适配层（cursor/claude/codex/pi/all/none，支持逗号分隔）',
    '  --adapter-dir <dir>     覆盖单个适配器的输出目录（如项目内 .cursor/agents）',
    '  --sync-agents <path>    将本仓库 AGENTS.md 同步到指定全局路径（如 ~/.agents/AGENTS.md）',
    '  -h, --help              显示本帮助信息'
  ];
  console.log(lines.join('\n'));
}

/**
 * 打印 vibe sync 帮助说明
 */
function printSyncUsage() {
  const lines = [
    '用法: vibe sync [选项]',
    '',
    '基于 vibe setup 记录的本机偏好，快速重渲染已启用的工具适配层并校准 Skills / Schemas 链接。',
    '',
    '选项:',
    '  --adapter <list>        临时覆盖要重渲染的适配器列表（cursor/claude/codex/pi/all）',
    '  --adapter-dir <dir>     覆盖单个适配器的输出目录',
    '  --dry-run               仅预览将执行的操作',
    '  --force                 允许覆盖非托管文件（先自动备份）',
    '  -h, --help              显示本帮助信息'
  ];
  console.log(lines.join('\n'));
}

/**
 * 解析逗号分隔的适配器参数
 */
function parseAdapterList(rawValue) {
  const parts = rawValue
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
  if (parts.length === 1 && parts[0] === 'none') {
    return [];
  }
  return parts;
}

/**
 * 解析 setup 命令参数
 */
function parseSetupArgs(argv) {
  const options = {
    yes: false,
    interactive: false,
    copy: false,
    dryRun: false,
    force: false,
    skillsDir: '',
    schemasDir: '',
    adapters: null,
    adapterDir: '',
    syncAgentsPath: '',
    hasExplicitActionFlag: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--yes' || arg === '-y') {
      options.yes = true;
    } else if (arg === '--interactive') {
      options.interactive = true;
    } else if (arg === '--copy') {
      options.copy = true;
      options.hasExplicitActionFlag = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--skills-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('--skills-dir 需要提供目录路径');
      }
      i += 1;
      options.skillsDir = argv[i];
      options.hasExplicitActionFlag = true;
    } else if (arg === '--schemas-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('--schemas-dir 需要提供目录路径');
      }
      i += 1;
      options.schemasDir = argv[i];
      options.hasExplicitActionFlag = true;
    } else if (arg === '--adapter') {
      if (i + 1 >= argv.length) {
        throw new Error('--adapter 需要提供适配器名称');
      }
      i += 1;
      options.adapters = parseAdapterList(argv[i]);
      options.hasExplicitActionFlag = true;
    } else if (arg === '--adapter-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('--adapter-dir 需要提供目录路径');
      }
      i += 1;
      options.adapterDir = argv[i];
      options.hasExplicitActionFlag = true;
    } else if (arg === '--sync-agents') {
      if (i + 1 >= argv.length) {
        throw new Error('--sync-agents 需要提供目标文件路径');
      }
      i += 1;
      options.syncAgentsPath = argv[i];
      options.hasExplicitActionFlag = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }

  return options;
}

/**
 * 同步本仓库全部核心与工具箱 Skills
 */
function syncAllSkills(skillsDir, options) {
  console.log(`[INFO] 开始同步 Skills 到 ${skillsDir}`);
  const groups = [path.join(REPO_ROOT, 'skills', 'core'), path.join(REPO_ROOT, 'skills', 'toolbox')];

  for (const groupDir of groups) {
    if (!fs.existsSync(groupDir)) {
      continue;
    }
    const entries = fs.readdirSync(groupDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const src = path.join(groupDir, entry.name);
      const dst = path.join(skillsDir, entry.name);
      syncEntry(src, dst, {
        copy: options.copy,
        dryRun: options.dryRun,
        force: options.force,
        label: `skill/${entry.name}`
      });
    }
  }
}

/**
 * 同步 OpenSpec 用户级自定义 Schemas
 */
function syncAllSchemas(schemasDir, options) {
  console.log(`[INFO] 开始同步 OpenSpec 用户级 Schemas 到 ${schemasDir}`);
  const schemaNames = ['vibe-light', 'vibe-full'];
  for (const schemaName of schemaNames) {
    const src = path.join(REPO_ROOT, 'openspec-schemas', schemaName);
    const dst = path.join(schemasDir, schemaName);
    syncEntry(src, dst, {
      copy: options.copy,
      dryRun: options.dryRun,
      force: options.force,
      label: `schema/${schemaName}`
    });
  }
}

/**
 * 运行交互式 setup 向导
 */
async function runSetupWizard(options, prevState) {
  const prompter = createPrompter();
  try {
    const availableAdapters = listAvailableAdapters();
    const detectedTools = detectInstalledTools();
    const defaultAdapters = prevState.adapters.length > 0 ? prevState.adapters : detectedTools;

    console.log('\n=== Vibe Workflow 本机部署向导 ===\n');

    const modeAnswer = (
      await prompter.ask('1) Skills 与 Schema 同步方式：[1] 链接模式（推荐，改仓库即生效） / [2] 复制模式 (默认 1): ')
    ).trim();
    if (modeAnswer === '2') {
      options.copy = true;
    }

    const defaultAdapterHint = defaultAdapters.length > 0 ? defaultAdapters.join(',') : 'none';
    const detectedLabel = detectedTools.length > 0 ? detectedTools.join(', ') : '未检测到本地工具目录';
    console.log(`   已探测到本机工具: ${detectedLabel}`);
    console.log(`   可用适配器: ${availableAdapters.join(', ')}（可输入逗号分隔列表、all 或 none）`);
    const adapterAnswer = (
      await prompter.ask(`2) 要渲染同步哪些 SubAgent 适配层？(默认 ${defaultAdapterHint}): `)
    ).trim();
    if (adapterAnswer.length === 0) {
      options.adapters = defaultAdapters;
    } else {
      options.adapters = parseAdapterList(adapterAnswer);
    }

    const defaultAgentsHint = prevState.syncAgentsPath || '跳过';
    const agentsAnswer = (
      await prompter.ask(
        `3) 是否同步全局 AGENTS.md？输入目标文件路径（如 ~/.agents/AGENTS.md），回车默认 [${defaultAgentsHint}]: `
      )
    ).trim();
    if (agentsAnswer.length > 0) {
      options.syncAgentsPath = agentsAnswer;
    } else if (prevState.syncAgentsPath) {
      options.syncAgentsPath = prevState.syncAgentsPath;
    }

    console.log('');
  } finally {
    prompter.close();
  }
}

/**
 * 安装后简要核对环境状态
 */
function printPostSetupSummary(skillsDir, schemasDir, dryRun) {
  console.log('\n[INFO] === 部署后检查 ===');

  if (!isNodeVersionSupported(process.version)) {
    console.warn(
      `[WARN] 当前 Node.js 版本 (${process.version}) 低于 OpenSpec 要求 (>= v${MIN_NODE_VERSION.major}.${MIN_NODE_VERSION.minor}.${MIN_NODE_VERSION.patch})`
    );
  }

  const grillingSkill = path.join(skillsDir, 'grilling', 'SKILL.md');
  if (fs.existsSync(grillingSkill)) {
    console.log(`[INFO] 核心技能 grilling 已就绪: ${grillingSkill}`);
  } else {
    console.warn(`[WARN] 未检测到 grilling 技能 (${grillingSkill})，请按需安装以完整使用 L3 追问流`);
  }

  const osVersionResult = runExternalCommand('openspec', ['--version']);
  if (osVersionResult.status === 0) {
    const versionText = (osVersionResult.stdout || '').trim();
    console.log(`[INFO] 检测到 openspec CLI (${versionText})`);
    if (!dryRun) {
      const normalizedSchemasDir = schemasDir.replace(/\\/g, '/').replace(/\/+$/, '');
      if (normalizedSchemasDir.endsWith('/openspec/schemas')) {
        const derivedXdg = path.dirname(path.dirname(schemasDir));
        const childEnv = { ...process.env, XDG_DATA_HOME: derivedXdg, OPENSPEC_TELEMETRY: '0' };
        for (const schemaName of ['vibe-light', 'vibe-full']) {
          const valRes = runExternalCommand('openspec', ['schema', 'validate', schemaName], { env: childEnv });
          if (valRes.status === 0) {
            console.log(`[INFO] Schema 校验通过: ${schemaName}`);
          } else {
            console.warn(`[WARN] Schema 校验未通过: ${schemaName}，可运行 vibe doctor 查看详情`);
          }
        }
      }
    }
    console.log('[INFO] 提示: 若尚未全局注册 /opsx:* 命令，可运行一次: openspec init --scope global --tools <你的工具列表>');
  } else {
    console.warn('[WARN] 未检测到 openspec CLI，请先安装: npm install -g @fission-ai/openspec@latest');
  }
}

/**
 * 执行 vibe setup 命令
 */
export async function runSetup(argv) {
  const options = parseSetupArgs(argv);
  if (options.help) {
    printSetupUsage();
    return;
  }

  const stateFile = resolveStateFilePath();
  const prevState = loadState(stateFile);

  const shouldPrompt =
    options.interactive || (!options.yes && !options.hasExplicitActionFlag && Boolean(process.stdin.isTTY));
  if (shouldPrompt) {
    await runSetupWizard(options, prevState);
  }

  const skillsDir = options.skillsDir
    ? path.resolve(expandHomeDir(options.skillsDir))
    : path.resolve(resolveSkillsDir());
  const schemasDir = options.schemasDir
    ? path.resolve(expandHomeDir(options.schemasDir))
    : path.resolve(resolveOpenSpecSchemasDir());

  syncAllSkills(skillsDir, options);
  syncAllSchemas(schemasDir, options);

  let resolvedAgentsTarget = '';
  if (options.syncAgentsPath) {
    resolvedAgentsTarget = path.resolve(expandHomeDir(options.syncAgentsPath));
    console.log(`[INFO] 开始同步全局 AGENTS.md 到 ${resolvedAgentsTarget}`);
    syncEntry(path.join(REPO_ROOT, 'AGENTS.md'), resolvedAgentsTarget, {
      copy: options.copy,
      dryRun: options.dryRun,
      force: options.force,
      label: 'AGENTS.md'
    });
  }

  let renderedAdapters = prevState.adapters;
  if (options.adapters !== null) {
    if (options.adapters.length > 0) {
      renderedAdapters = renderAdapters(options.adapters, {
        outDir: options.adapterDir,
        dryRun: options.dryRun,
        force: options.force
      });
    } else {
      renderedAdapters = [];
    }
  }

  // 自定义项目级 --adapter-dir 时不覆写全局状态记录的默认适配器
  if (!options.adapterDir) {
    const nextState = {
      adapters: renderedAdapters,
      skillsDir,
      schemasDir,
      syncAgentsPath: resolvedAgentsTarget || prevState.syncAgentsPath,
      copyMode: options.copy
    };
    saveState(stateFile, nextState, options.dryRun);
  }

  printPostSetupSummary(skillsDir, schemasDir, options.dryRun);
  console.log('[INFO] vibe setup 完成');
}

/**
 * 执行 vibe sync 命令（快速重同步本机已启用适配器与链接）
 */
export async function runSync(argv) {
  let dryRun = false;
  let force = false;
  let explicitAdapters = null;
  let adapterDir = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      printSyncUsage();
      return;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--adapter') {
      if (i + 1 >= argv.length) {
        throw new Error('--adapter 需要提供适配器名称');
      }
      i += 1;
      explicitAdapters = parseAdapterList(argv[i]);
    } else if (arg === '--adapter-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('--adapter-dir 需要提供目录路径');
      }
      i += 1;
      adapterDir = argv[i];
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }

  const stateFile = resolveStateFilePath();
  const state = loadState(stateFile);

  const skillsDir = state.skillsDir || path.resolve(resolveSkillsDir());
  const schemasDir = state.schemasDir || path.resolve(resolveOpenSpecSchemasDir());

  syncAllSkills(skillsDir, { copy: state.copyMode, dryRun, force });
  syncAllSchemas(schemasDir, { copy: state.copyMode, dryRun, force });

  if (state.syncAgentsPath) {
    syncEntry(path.join(REPO_ROOT, 'AGENTS.md'), state.syncAgentsPath, {
      copy: state.copyMode,
      dryRun,
      force,
      label: 'AGENTS.md'
    });
  }

  const adaptersToRender = explicitAdapters !== null ? explicitAdapters : state.adapters;
  if (adaptersToRender.length > 0) {
    renderAdapters(adaptersToRender, {
      outDir: adapterDir,
      dryRun,
      force
    });
  } else {
    console.log('[INFO] 未配置需要渲染的 SubAgent 适配层（可运行 vibe setup 或 vibe sync --adapter cursor,pi 启用）');
  }

  console.log('[INFO] vibe sync 完成');
}
