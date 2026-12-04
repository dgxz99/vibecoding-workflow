import fs from 'node:fs';
import path from 'node:path';

import { detectProjectProfile } from './detect.mjs';
import { formatTimestamp, runExternalCommand } from './fs-sync.mjs';
import {
  expandHomeDir,
  getDangerousDirReason,
  isNodeVersionSupported,
  MIN_NODE_VERSION,
  REPO_ROOT,
  resolveDefaultStoresRoot,
  toKebabCase
} from './paths.mjs';
import { createPrompter } from './prompt.mjs';

const TEMPLATE_CONFIG_PATH = path.join(REPO_ROOT, 'openspec-schemas', 'config.template.yaml');
const TEMPLATE_GLOSSARY_PATH = path.join(REPO_ROOT, 'openspec-schemas', 'templates', 'glossary.template.md');
const TEMPLATE_PROJECT_AGENTS_PATH = path.join(
  REPO_ROOT,
  'openspec-schemas',
  'templates',
  'project-agents.template.md'
);

/**
 * 打印 vibe init 帮助说明
 */
function printInitUsage() {
  const lines = [
    '用法: vibe init [选项] [项目目录]',
    '',
    '为业务项目一键初始化统一 openspec/ 工作流目录，自动探测项目技术栈与命令并预填配置。',
    '在交互终端中直接运行 vibe init 将启动极简 3 步交互向导。',
    '',
    '选项:',
    '  --mode <mode>           托管模式: repo（入库）| store（公司外置无痕）| local（本地隐藏无痕）',
    '  --schema <name>         默认 Schema（默认: vibe-light；可选 vibe-full）',
    '  --store-id <id>         store 模式下的外部 Store ID（默认基于项目目录名生成）',
    '  --store-path <path>     store 模式下的独立 Store 目录（默认: ~/openspec-stores/<store-id>）',
    '  --with-glossary         初始化 openspec/glossary.md 领域术语表模板',
    '  --with-project-agents   仅 repo 模式有效：在项目根生成极薄项目级 AGENTS.md',
    '  --init-tools <tools>    可选：额外在项目内运行 openspec init --scope project --tools <tools>',
    '  --interactive           强制启用交互向导',
    '  --force                 允许覆盖已有 config.yaml（覆盖前自动备份）',
    '  --dry-run               仅预览将执行的操作，不修改文件',
    '  -h, --help              显示本帮助信息'
  ];
  console.log(lines.join('\n'));
}

/**
 * 解析 init 命令参数
 */
function parseInitArgs(argv) {
  const options = {
    mode: '',
    schema: 'vibe-light',
    storeId: '',
    storePath: '',
    withGlossary: false,
    withProjectAgents: false,
    initTools: '',
    interactive: false,
    force: false,
    dryRun: false,
    targetDir: '.',
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--mode') {
      if (i + 1 >= argv.length) {
        throw new Error('--mode 需要提供参数 (repo | store | local)');
      }
      i += 1;
      options.mode = argv[i].trim().toLowerCase();
    } else if (arg === '--schema') {
      if (i + 1 >= argv.length) {
        throw new Error('--schema 需要提供 Schema 名称');
      }
      i += 1;
      options.schema = argv[i].trim();
    } else if (arg === '--store-id') {
      if (i + 1 >= argv.length) {
        throw new Error('--store-id 需要提供 ID');
      }
      i += 1;
      options.storeId = argv[i].trim();
    } else if (arg === '--store-path') {
      if (i + 1 >= argv.length) {
        throw new Error('--store-path 需要提供路径');
      }
      i += 1;
      options.storePath = argv[i].trim();
    } else if (arg === '--with-glossary') {
      options.withGlossary = true;
    } else if (arg === '--with-project-agents') {
      options.withProjectAgents = true;
    } else if (arg === '--init-tools') {
      if (i + 1 >= argv.length) {
        throw new Error('--init-tools 需要提供工具列表');
      }
      i += 1;
      options.initTools = argv[i].trim();
    } else if (arg === '--interactive') {
      options.interactive = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`未知选项: ${arg}`);
    } else {
      options.targetDir = arg;
    }
  }

  return options;
}

/**
 * 运行交互式项目初始化向导
 */
async function runInitWizard(options, projectName, detectedProfile) {
  const prompter = createPrompter();
  try {
    console.log(`\n=== Vibe 项目初始化向导 (${projectName}) ===`);
    console.log(`已自动探测技术栈: ${detectedProfile.techStack}\n`);

    const modeAnswer = (
      await prompter.ask(
        '1) 选择文档托管模式：\n' +
          '   [1] repo  - 个人/全员项目（openspec/ 直接随代码提交 Git）\n' +
          '   [2] store - 公司主力无痕模式（资产外置私有 Store，公司库零污染，推荐）\n' +
          '   [3] local - 公司临时无痕模式（本地 .git/info/exclude 隐藏）\n' +
          '   请输入编号 (默认 1): '
      )
    ).trim();

    if (modeAnswer === '2' || modeAnswer === 'store') {
      options.mode = 'store';
    } else if (modeAnswer === '3' || modeAnswer === 'local') {
      options.mode = 'local';
    } else {
      options.mode = 'repo';
    }

    const schemaAnswer = (
      await prompter.ask('2) 选择默认 Schema：[1] vibe-light（推荐，L2 轻量） / [2] vibe-full（L3 完整） (默认 1): ')
    ).trim();
    if (schemaAnswer === '2' || schemaAnswer === 'vibe-full') {
      options.schema = 'vibe-full';
    } else {
      options.schema = 'vibe-light';
    }

    const glossaryAnswer = (await prompter.ask('3) 是否同时初始化领域术语表 openspec/glossary.md？(y/N): '))
      .trim()
      .toLowerCase();
    if (glossaryAnswer === 'y' || glossaryAnswer === 'yes') {
      options.withGlossary = true;
    }

    if (options.mode === 'repo') {
      const agentsAnswer = (
        await prompter.ask('4) 是否在项目根生成极薄项目级 AGENTS.md（含技术栈、命令与禁改路径）？(y/N): ')
      )
        .trim()
        .toLowerCase();
      if (agentsAnswer === 'y' || agentsAnswer === 'yes') {
        options.withProjectAgents = true;
      }
    }

    if (options.mode === 'store') {
      const defaultId = toKebabCase(projectName);
      const idAnswer = (await prompter.ask(`4) 外部 Store ID (回车默认 ${defaultId}): `)).trim();
      options.storeId = idAnswer || defaultId;

      const defaultPath = path.join(resolveDefaultStoresRoot(), options.storeId);
      const pathAnswer = (await prompter.ask(`5) 外部 Store 目录 (回车默认 ${defaultPath}): `)).trim();
      options.storePath = pathAnswer || defaultPath;
    }

    console.log('');
  } finally {
    prompter.close();
  }
}

/**
 * 基于自动探测结果生成填充后的 config.yaml 文本
 */
function buildConfigYaml(schema, modeLabel, profile) {
  const template = fs.readFileSync(TEMPLATE_CONFIG_PATH, 'utf8');
  const protectedLines = profile.protectedPaths.map((item) => `    - ${item}`).join('\n');

  return template
    .replace(/^schema: .*$/m, `schema: ${schema}`)
    .replace('  技术栈: <语言 / 框架 / 数据库 / 关键中间件>', `  技术栈: ${profile.techStack}`)
    .replace('    - 构建: <build command>', `    - 构建: ${profile.buildCmd}`)
    .replace('    - 类型/静态检查: <typecheck / lint command>', `    - 类型/静态检查: ${profile.checkCmd}`)
    .replace('    - 单测/聚焦测试: <focused test command>', `    - 单测/聚焦测试: ${profile.testCmd}`)
    .replace(
      '    - <例：历史数据库迁移脚本、自动生成代码目录、生产部署与密钥配置、锁文件>',
      protectedLines
    )
    .replace(
      '  托管模式: <repo（个人/全员共用） | stealth（公司无痕：变更优先 + 源码为准 + 懒校正）>',
      `  托管模式: ${modeLabel}`
    );
}

/**
 * 写入 openspec/config.yaml（保留已有配置除非显式 --force 或刚新建的默认 Store）
 */
function writeConfigFile(configPath, content, options, allowOverwrite = false) {
  if (fs.existsSync(configPath)) {
    if (!options.force && !allowOverwrite) {
      console.warn(`[WARN] 保留已有配置: ${configPath}（如需覆盖请加 --force）`);
      return;
    }
    if (options.force && !allowOverwrite) {
      const backupPath = `${configPath}.bak.${formatTimestamp()}`;
      if (options.dryRun) {
        console.log(`[DRY-RUN] 备份已有配置: ${configPath} -> ${backupPath}`);
      } else {
        fs.renameSync(configPath, backupPath);
        console.log(`[INFO] 已备份已有配置: ${configPath} -> ${backupPath}`);
      }
    }
  }

  if (options.dryRun) {
    console.log(`[DRY-RUN] 写入配置: ${configPath} (schema=${options.schema})`);
    return;
  }

  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, content, 'utf8');
  console.log(`[INFO] 已生成配置: ${configPath} (schema=${options.schema})`);
}

/**
 * 建立统一 openspec/ 目录结构与可选术语表
 */
function scaffoldOpenSpecRoot(openspecRoot, modeLabel, profile, options, allowConfigOverwrite = false) {
  const dirs = [
    path.join(openspecRoot, 'specs'),
    path.join(openspecRoot, 'changes', 'archive'),
    path.join(openspecRoot, 'adr')
  ];

  for (const dir of dirs) {
    if (options.dryRun) {
      console.log(`[DRY-RUN] mkdir -p ${dir}`);
    } else {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const configContent = buildConfigYaml(options.schema, modeLabel, profile);
  writeConfigFile(path.join(openspecRoot, 'config.yaml'), configContent, options, allowConfigOverwrite);

  if (options.withGlossary) {
    const glossaryPath = path.join(openspecRoot, 'glossary.md');
    if (fs.existsSync(glossaryPath) && !options.force) {
      console.log(`[INFO] 保留已有术语表: ${glossaryPath}`);
    } else if (options.dryRun) {
      console.log(`[DRY-RUN] 初始化术语表: ${glossaryPath}`);
    } else {
      fs.copyFileSync(TEMPLATE_GLOSSARY_PATH, glossaryPath);
      console.log(`[INFO] 已初始化术语表: ${glossaryPath}`);
    }
  }
}

/**
 * 仅在 repo 模式下按需生成极薄项目级 AGENTS.md
 */
function writeProjectAgentsFile(projectDir, projectName, profile, options) {
  if (!options.withProjectAgents) {
    return;
  }
  if (options.mode !== 'repo') {
    console.warn(`[WARN] 当前为无痕模式 (${options.mode})，已跳过生成项目级 AGENTS.md 以防污染公司仓库`);
    return;
  }

  const targetPath = path.join(projectDir, 'AGENTS.md');
  if (fs.existsSync(targetPath) && !options.force) {
    console.warn(`[WARN] 保留已有项目级 AGENTS.md: ${targetPath}（如需覆盖请加 --force）`);
    return;
  }

  const protectedList = profile.protectedPaths.map((item) => `- ${item}`).join('\n');
  const template = fs.readFileSync(TEMPLATE_PROJECT_AGENTS_PATH, 'utf8');
  const content = template
    .replaceAll('{{PROJECT_NAME}}', projectName)
    .replaceAll('{{TECH_STACK}}', profile.techStack)
    .replaceAll('{{SCHEMA}}', options.schema)
    .replaceAll('{{BUILD_CMD}}', profile.buildCmd)
    .replaceAll('{{CHECK_CMD}}', profile.checkCmd)
    .replaceAll('{{TEST_CMD}}', profile.testCmd)
    .replaceAll('{{PROTECTED_PATHS}}', protectedList);

  if (options.dryRun) {
    console.log(`[DRY-RUN] 生成项目级 AGENTS.md: ${targetPath}`);
    return;
  }

  if (fs.existsSync(targetPath) && options.force) {
    const backupPath = `${targetPath}.bak.${formatTimestamp()}`;
    fs.renameSync(targetPath, backupPath);
    console.log(`[INFO] 已备份已有 AGENTS.md: ${targetPath} -> ${backupPath}`);
  }
  fs.writeFileSync(targetPath, content, 'utf8');
  console.log(`[INFO] 已生成极薄项目级 AGENTS.md: ${targetPath}`);
}

/**
 * 将 /openspec/ 写入仓库本地 .git/info/exclude（兼容普通仓库与 worktree，不碰 .gitignore）
 */
function ensureGitLocalExclude(projectDir, options) {
  const insideCheck = runExternalCommand('git', ['-C', projectDir, 'rev-parse', '--is-inside-work-tree']);
  if (insideCheck.status !== 0) {
    console.warn(`[WARN] 目标目录不是 Git 仓库，跳过 .git/info/exclude 配置: ${projectDir}`);
    return;
  }

  const gitPathRes = runExternalCommand('git', ['-C', projectDir, 'rev-parse', '--git-path', 'info/exclude']);
  if (gitPathRes.status !== 0) {
    throw new Error(`无法定位 .git/info/exclude: ${(gitPathRes.stderr || '').trim()}`);
  }

  let excludeFile = (gitPathRes.stdout || '').trim();
  if (!path.isAbsolute(excludeFile)) {
    excludeFile = path.resolve(projectDir, excludeFile);
  }

  if (options.dryRun) {
    console.log(`[DRY-RUN] 确保 ${excludeFile} 包含 /openspec/`);
    return;
  }

  fs.mkdirSync(path.dirname(excludeFile), { recursive: true });
  const existing = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
  const lines = existing.split(/\r?\n/);
  if (lines.includes('/openspec/')) {
    console.log(`[INFO] 本地排除规则已存在: ${excludeFile} (/openspec/)`);
    return;
  }

  const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(excludeFile, `${prefix}\n# vibecoding-workflow stealth mode\n/openspec/\n`, 'utf8');
  console.log(`[INFO] 已写入本地排除规则（未修改 .gitignore）: ${excludeFile}`);
}

/**
 * 确保外部独立 Store 已创建并注册
 */
function ensureExternalStore(storeId, storePath, profile, options) {
  const versionCheck = runExternalCommand('openspec', ['--version']);
  if (versionCheck.status !== 0) {
    throw new Error('store 模式依赖 openspec CLI，请先安装: npm install -g @fission-ai/openspec@latest');
  }

  const listRes = runExternalCommand('openspec', ['store', 'list', '--json']);
  let stores = [];
  if (listRes.status === 0 && listRes.stdout) {
    try {
      const parsed = JSON.parse(listRes.stdout);
      stores = Array.isArray(parsed) ? parsed : (parsed.stores || []);
    } catch (err) {
      throw new Error(`解析 openspec store list 输出失败: ${err.message}`);
    }
  }

  const existing = stores.find((item) => item && item.id === storeId);
  let actualStoreRoot = path.resolve(expandHomeDir(storePath));
  let storeCreated = false;

  if (existing) {
    console.log(`[INFO] 检测到已注册的外部 Store: ${storeId}`);
    if (existing.path) {
      actualStoreRoot = existing.path;
    }
  } else {
    console.log(`[INFO] 创建并注册外部私有 Store: id=${storeId}, path=${actualStoreRoot}`);
    if (options.dryRun) {
      console.log(`[DRY-RUN] openspec store setup ${storeId} --path ${actualStoreRoot} --json`);
    } else {
      const setupRes = runExternalCommand('openspec', ['store', 'setup', storeId, '--path', actualStoreRoot, '--json']);
      if (setupRes.status !== 0) {
        const errMsg = (setupRes.stderr || setupRes.stdout || '未知错误').trim();
        if (errMsg.includes('store_git_identity_missing')) {
          console.warn(
            '[WARN] 当前环境尚未配置全局 git user.name / user.email，自动降级为 --no-init-git 创建 Store（后续配置 Git 身份后可自行在该 Store 目录执行 git init）'
          );
          const fallbackRes = runExternalCommand('openspec', [
            'store',
            'setup',
            storeId,
            '--path',
            actualStoreRoot,
            '--no-init-git',
            '--json'
          ]);
          if (fallbackRes.status !== 0) {
            const fallbackErr = (fallbackRes.stderr || fallbackRes.stdout || '未知错误').trim();
            throw new Error(`创建外部 Store 失败: ${fallbackErr}`);
          }
        } else {
          throw new Error(`创建外部 Store 失败: ${errMsg}`);
        }
      }
    }
    storeCreated = true;
  }

  scaffoldOpenSpecRoot(
    path.join(actualStoreRoot, 'openspec'),
    'stealth（外部独立 Store：变更优先 + 源码为准 + 懒校正）',
    profile,
    options,
    storeCreated
  );

  return actualStoreRoot;
}

/**
 * 在公司项目中写入 1 行外部 Store 指针文件
 */
function writeStorePointer(projectOpenSpecDir, storeId, options) {
  const pointerPath = path.join(projectOpenSpecDir, 'config.yaml');
  const expectedLine = `store: ${storeId}`;

  if (fs.existsSync(pointerPath) && !options.force) {
    const existing = fs.readFileSync(pointerPath, 'utf8');
    if (existing.split(/\r?\n/).includes(expectedLine)) {
      console.log(`[INFO] Store 指针已就绪: ${pointerPath} -> ${storeId}`);
      return;
    }
    console.warn(`[WARN] 项目内已存在 ${pointerPath} 且内容不同；如需覆写为 Store 指针请加 --force`);
    return;
  }

  if (options.dryRun) {
    console.log(`[DRY-RUN] 写入 Store 指针: ${pointerPath} (${expectedLine})`);
    return;
  }

  fs.mkdirSync(projectOpenSpecDir, { recursive: true });
  const content = [
    '# 无痕外置 Store 指针（该目录已通过 .git/info/exclude 本地排除，不会提交到公司仓库）',
    expectedLine,
    ''
  ].join('\n');
  fs.writeFileSync(pointerPath, content, 'utf8');
  console.log(`[INFO] 已写入外置 Store 指针: ${pointerPath} -> ${storeId}`);
}

/**
 * 执行 vibe init 命令
 */
export async function runInit(argv) {
  const options = parseInitArgs(argv);
  if (options.help) {
    printInitUsage();
    return;
  }

  if (!isNodeVersionSupported(process.version)) {
    console.warn(
      `[WARN] 当前 Node.js 版本 (${process.version}) 低于 OpenSpec 要求 (>= v${MIN_NODE_VERSION.major}.${MIN_NODE_VERSION.minor}.${MIN_NODE_VERSION.patch})`
    );
  }

  const absTarget = path.resolve(expandHomeDir(options.targetDir));
  if (!fs.existsSync(absTarget) || !fs.statSync(absTarget).isDirectory()) {
    throw new Error(`目标项目目录不存在或不是目录: ${absTarget}`);
  }

  const dangerReason = getDangerousDirReason(absTarget);
  if (dangerReason) {
    throw new Error(`防呆拦截：${dangerReason} (${absTarget})`);
  }

  const projectName = path.basename(absTarget);
  const profile = detectProjectProfile(absTarget);

  const shouldPrompt = options.interactive || (!options.mode && Boolean(process.stdin.isTTY));
  if (shouldPrompt) {
    await runInitWizard(options, projectName, profile);
  }

  if (!options.mode) {
    throw new Error('非交互环境下必须通过 --mode 指定托管模式 (repo | store | local)');
  }
  if (!['repo', 'store', 'local'].includes(options.mode)) {
    throw new Error(`无效的 --mode 值: ${options.mode}（仅支持 repo | store | local）`);
  }

  console.log(`[INFO] 初始化项目: ${absTarget} (mode=${options.mode}, schema=${options.schema})`);
  console.log(`[INFO] 探测技术栈: ${profile.techStack}`);

  let resolvedStoreRoot = '';
  if (options.mode === 'repo') {
    scaffoldOpenSpecRoot(
      path.join(absTarget, 'openspec'),
      'repo（随代码提交 Git，specs/ 作为活规格事实源）',
      profile,
      options
    );
    writeProjectAgentsFile(absTarget, projectName, profile, options);
  } else if (options.mode === 'local') {
    scaffoldOpenSpecRoot(
      path.join(absTarget, 'openspec'),
      'stealth（本地隐藏：变更优先 + 源码为准 + 懒校正）',
      profile,
      options
    );
    writeProjectAgentsFile(absTarget, projectName, profile, options);
    ensureGitLocalExclude(absTarget, options);
  } else if (options.mode === 'store') {
    const storeId = options.storeId || toKebabCase(projectName);
    const storePath = options.storePath || path.join(resolveDefaultStoresRoot(), storeId);
    resolvedStoreRoot = ensureExternalStore(storeId, storePath, profile, options);
    writeStorePointer(path.join(absTarget, 'openspec'), storeId, options);
    writeProjectAgentsFile(absTarget, projectName, profile, options);
    ensureGitLocalExclude(absTarget, options);
  }

  if (options.initTools) {
    if (options.mode !== 'repo') {
      console.warn(`[WARN] 当前为无痕模式 (${options.mode})，项目内运行 --init-tools 会生成工具目录，请注意避免误提交`);
    }
    if (options.dryRun) {
      console.log(`[DRY-RUN] openspec init ${absTarget} --scope project --tools ${options.initTools} --no-animation`);
    } else {
      const initRes = runExternalCommand(
        'openspec',
        ['init', absTarget, '--scope', 'project', '--tools', options.initTools, '--no-animation'],
        { inheritStdio: true }
      );
      if (initRes.status !== 0) {
        throw new Error('执行 openspec init 失败');
      }
    }
  }

  console.log('\n[INFO] 初始化完成！');
  if (options.mode === 'store') {
    console.log(`[INFO] 外部 Store 目录: ${resolvedStoreRoot}`);
    console.log('[INFO] 后续直接在项目目录运行 /opsx:* 或 openspec 即可自动路由到外部 Store，公司仓库零污染');
  } else if (options.mode === 'local') {
    console.log('[INFO] 已通过 .git/info/exclude 隐藏 /openspec/，git status 洁净且未改动 .gitignore');
  } else {
    console.log('[INFO] 已按探测结果预填 openspec/config.yaml，核对后可将 openspec/ 纳入 Git 提交');
  }
  console.log(
    '[TIP]  进阶补全：在 AI 对话中说一句「请结合仓库现状核实并补全 openspec/config.yaml 的项目定位、测试命令与受保护路径」，即可自动精修语义上下文。'
  );
}
