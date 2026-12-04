import fs from 'node:fs';
import path from 'node:path';

import { listAvailableAdapters, renderAdapters } from './adapters.mjs';
import { detectInstalledTools } from './detect.mjs';
import { loadState, runExternalCommand, saveState, syncEntry } from './fs-sync.mjs';
import { applyGlobalRulesTargets, inspectGlobalRulesTargets } from './global-rules.mjs';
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
    '同步本仓库的 Skills、OpenSpec 用户级自定义 Schemas、用户级全局 AGENTS.md 与各工具 SubAgent 适配层。',
    '在交互终端中直接运行 vibe setup 将启动极简交互向导，并自动检测各工具全局规则是否需要更新。',
    '',
    '选项:',
    '  --yes                   跳过交互向导，按默认或显式参数执行',
    '  --interactive           强制启用交互向导',
    '  --copy                  使用复制模式替代默认软链 / Windows Junction 模式',
    '  --dry-run               仅预览将执行的操作，不修改磁盘',
    '  --force                 允许自动备份并覆盖已存在的非链接/非托管手写文件',
    '  --skills-dir <dir>      自定义 Skills 目录（默认: ~/.agents/skills）',
    '  --schemas-dir <dir>     自定义 OpenSpec 用户级 Schema 目录',
    '  --adapter <list>        渲染指定 SubAgent 适配层（cursor/claude/codex/pi/all/none，支持逗号分隔）',
    '  --adapter-dir <dir>     覆盖单个适配器的输出目录（如项目内 .cursor/agents）',
    '  --sync-rules            自动同步所选文件型工具（Codex/Claude/Pi）的用户级全局规则文件',
    '  --sync-agents <paths>   同步本仓库 AGENTS.md 到指定路径（支持逗号分隔多个路径）',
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
    '按本机偏好重渲染已启用的工具适配层、校准 Skills / Schemas，并检测用户级全局规则是否需要更新。',
    '',
    '选项:',
    '  --yes                   非交互确认更新已托管/新建的全局规则',
    '  --interactive           强制启用全局规则更新确认提问',
    '  --adapter <list>        临时覆盖要重渲染的适配器列表（cursor/claude/codex/pi/all）',
    '  --adapter-dir <dir>     覆盖单个适配器的输出目录',
    '  --dry-run               仅预览将执行的操作',
    '  --force                 允许覆盖非托管手写文件（先自动备份）',
    '  -h, --help              显示本帮助信息'
  ];
  console.log(lines.join('\n'));
}

/**
 * 解析逗号分隔列表
 */
function parseCommaList(rawValue) {
  return rawValue
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * 解析适配器参数
 */
function parseAdapterList(rawValue) {
  const parts = parseCommaList(rawValue).map((item) => item.toLowerCase());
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
    syncRules: false,
    syncAgentsPaths: [],
    selectedRulesTargets: null,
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
    } else if (arg === '--sync-rules') {
      options.syncRules = true;
      options.hasExplicitActionFlag = true;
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
      options.syncAgentsPaths.push(...parseCommaList(argv[i]));
      options.hasExplicitActionFlag = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }

  return options;
}

/**
 * 展开适配器列表（将 all 解析为全部可用适配器）
 */
function resolveSelectedAdapters(rawAdapters) {
  if (!rawAdapters || rawAdapters.length === 0) {
    return [];
  }
  if (rawAdapters.includes('all')) {
    return listAvailableAdapters();
  }
  return [...new Set(rawAdapters)];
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
  for (const schemaName of ['vibe-light', 'vibe-full']) {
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
 * 交互式展示全局规则差异并让用户决定要更新的目标
 */
async function promptGlobalRulesSelection(prompter, candidates) {
  const uiNotes = candidates.filter((item) => item.kind === 'ui-only');
  const fileTargets = candidates.filter((item) => item.kind === 'file');

  for (const note of uiNotes) {
    console.log(`   [提示] [${note.label}] ${note.statusText}`);
  }

  if (fileTargets.length === 0) {
    const customPath = (
      await prompter.ask('3) 如需同步全局 AGENTS.md 到自定义文件，请输入路径（直接回车跳过）: ')
    ).trim();
    if (customPath.length === 0) {
      return { targets: [], allowOverwriteUnmanaged: false };
    }
    return {
      targets: inspectGlobalRulesTargets([], parseCommaList(customPath)),
      allowOverwriteUnmanaged: true
    };
  }

  console.log('3) 检测到以下用户级全局规则文件状态：');
  for (let i = 0; i < fileTargets.length; i += 1) {
    const item = fileTargets[i];
    console.log(`   [${i + 1}] (${item.label}) ${item.path} — ${item.statusText}`);
  }

  const pendingIndices = [];
  for (let i = 0; i < fileTargets.length; i += 1) {
    if (fileTargets[i].status !== 'up-to-date') {
      pendingIndices.push(i + 1);
    }
  }

  if (pendingIndices.length === 0) {
    console.log('   以上用户级全局规则均已是最新，无需更新。');
    return { targets: fileTargets, allowOverwriteUnmanaged: false };
  }

  const answer = (
    await prompter.ask(
      `   请选择要同步更新的项（输入 all / 编号如 1,2 / 自定义路径 / none，回车跳过）: `
    )
  ).trim();

  if (answer.length === 0 || answer.toLowerCase() === 'none' || answer.toLowerCase() === 'n') {
    return { targets: [], allowOverwriteUnmanaged: false };
  }
  if (answer.toLowerCase() === 'all' || answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
    return { targets: fileTargets, allowOverwriteUnmanaged: true };
  }

  const chosen = [];
  const customPaths = [];
  for (const token of parseCommaList(answer)) {
    const num = Number(token);
    if (Number.isInteger(num) && num >= 1 && num <= fileTargets.length) {
      chosen.push(fileTargets[num - 1]);
    } else {
      customPaths.push(token);
    }
  }
  if (customPaths.length > 0) {
    chosen.push(...inspectGlobalRulesTargets([], customPaths));
  }
  return { targets: chosen, allowOverwriteUnmanaged: true };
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

    const resolvedAdapters = resolveSelectedAdapters(options.adapters);
    const candidates = inspectGlobalRulesTargets(resolvedAdapters, prevState.globalRulesPaths);
    const rulesChoice = await promptGlobalRulesSelection(prompter, candidates);
    options.selectedRulesTargets = rulesChoice.targets;
    if (rulesChoice.allowOverwriteUnmanaged) {
      options.force = true;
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
    console.warn(`[WARN] 未检测到 grilling 技能 (${grillingSkill})，请按需安装以完整使用 L3 深度追问流`);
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
    console.log('[INFO] 提示: 若尚未全局注册 OpenSpec 技能，请在任意临时目录运行一次 openspec init <临时目录> --scope global --tools <工具>');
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

  // 全局规则同步（交互模式按用户所选；非交互模式按 --sync-rules 或 --sync-agents）
  let syncedRulePaths = [...prevState.globalRulesPaths];
  if (options.selectedRulesTargets !== null) {
    const written = applyGlobalRulesTargets(options.selectedRulesTargets, {
      dryRun: options.dryRun,
      force: options.force
    });
    syncedRulePaths = [...new Set([...syncedRulePaths, ...written])];
  } else if (options.syncRules || options.syncAgentsPaths.length > 0) {
    const adapterList = options.syncRules ? renderedAdapters : [];
    const targets = inspectGlobalRulesTargets(adapterList, options.syncAgentsPaths);
    const written = applyGlobalRulesTargets(targets, {
      dryRun: options.dryRun,
      force: options.force
    });
    syncedRulePaths = [...new Set([...syncedRulePaths, ...written])];
  } else if (renderedAdapters.length > 0) {
    // 未指定同步规则时，检查是否需要提醒用户有可更新的全局规则
    const previewTargets = inspectGlobalRulesTargets(renderedAdapters, prevState.globalRulesPaths);
    for (const item of previewTargets) {
      if (item.kind === 'ui-only') {
        console.log(`[TIP]  [${item.label}] ${item.statusText}`);
      } else if (item.status !== 'up-to-date') {
        console.log(`[TIP]  检测到可同步的全局规则 [${item.label}] ${item.path} (${item.statusText})，可加 --sync-rules 同步`);
      }
    }
  }

  // 自定义项目级 --adapter-dir 时不覆写全局状态记录的默认适配器
  if (!options.adapterDir) {
    const nextState = {
      adapters: renderedAdapters,
      skillsDir,
      schemasDir,
      globalRulesPaths: syncedRulePaths,
      copyMode: options.copy
    };
    saveState(stateFile, nextState, options.dryRun);
  }

  printPostSetupSummary(skillsDir, schemasDir, options.dryRun);
  console.log('[INFO] vibe setup 完成');
}

/**
 * 执行 vibe sync 命令（快速重同步适配层、链接并检测全局规则更新）
 */
export async function runSync(argv) {
  let dryRun = false;
  let force = false;
  let yes = false;
  let interactive = false;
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
    } else if (arg === '--yes' || arg === '-y') {
      yes = true;
    } else if (arg === '--interactive') {
      interactive = true;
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

  const adaptersToRender = explicitAdapters !== null ? resolveSelectedAdapters(explicitAdapters) : state.adapters;
  if (adaptersToRender.length > 0) {
    renderAdapters(adaptersToRender, {
      outDir: adapterDir,
      dryRun,
      force
    });
  } else {
    console.log('[INFO] 未配置需要渲染的 SubAgent 适配层（可运行 vibe setup 或 vibe sync --adapter cursor,pi 启用）');
  }

  // 检查全局规则文件差异（不覆写项目级 --adapter-dir 场景）
  if (!adapterDir) {
    const ruleTargets = inspectGlobalRulesTargets(adaptersToRender, state.globalRulesPaths);
    const uiNotes = ruleTargets.filter((item) => item.kind === 'ui-only');
    const fileTargets = ruleTargets.filter((item) => item.kind === 'file');
    const pendingTargets = fileTargets.filter((item) => item.status !== 'up-to-date');

    for (const note of uiNotes) {
      console.log(`[TIP]  [${note.label}] ${note.statusText}`);
    }

    if (pendingTargets.length === 0 && fileTargets.length > 0) {
      console.log('[INFO] 已配置的用户级全局规则均已是最新');
    } else if (pendingTargets.length > 0) {
      console.log('\n[INFO] 检测到以下用户级全局规则可同步更新：');
      for (const item of pendingTargets) {
        console.log(`  - [${item.label}] ${item.path} (${item.statusText})`);
      }

      const shouldAsk = interactive || (!yes && Boolean(process.stdin.isTTY));
      let allowSync = true;
      let allowOverwriteUnmanaged = force;

      if (shouldAsk) {
        const prompter = createPrompter();
        try {
          const answer = (
            await prompter.ask('是否同步更新上述用户级全局规则？（非托管手写文件将先自动备份）(Y/n): ')
          )
            .trim()
            .toLowerCase();
          allowSync = answer === '' || answer === 'y' || answer === 'yes';
          if (allowSync) {
            allowOverwriteUnmanaged = true;
          }
        } finally {
          prompter.close();
        }
      }

      if (allowSync) {
        const written = applyGlobalRulesTargets(pendingTargets, {
          dryRun,
          force: allowOverwriteUnmanaged
        });
        const mergedPaths = [...new Set([...state.globalRulesPaths, ...written])];
        saveState(stateFile, { ...state, globalRulesPaths: mergedPaths }, dryRun);
      } else {
        console.log('[INFO] 已按选择跳过全局规则更新');
      }
    }
  }

  console.log('[INFO] vibe sync 完成');
}
