import fs from 'node:fs';
import path from 'node:path';

import {
  getAdapterFileExt,
  listAvailableAdapters,
  loadAdapterConfig,
  loadAllAgents
} from './adapters.mjs';
import { loadState, runExternalCommand } from './fs-sync.mjs';
import { inspectGlobalRulesTargets } from './global-rules.mjs';
import {
  expandHomeDir,
  isNodeVersionSupported,
  MIN_NODE_VERSION,
  REPO_ROOT,
  resolveOpenSpecSchemasDir,
  resolveSkillsDir,
  resolveStateFilePath
} from './paths.mjs';

/**
 * 打印 vibe doctor 帮助说明
 */
function printDoctorUsage() {
  const lines = [
    '用法: vibe doctor [选项]',
    '',
    '只读巡检本机环境健康状态（Node 版本、OpenSpec CLI、自定义 Schemas、Skills 与已启用适配层）。',
    '',
    '选项:',
    '  --skills-dir <dir>      指定待检查的 Skills 目录',
    '  --schemas-dir <dir>     指定待检查的 OpenSpec 用户级 Schema 目录',
    '  --adapter <list>        额外指定待检查的适配器名称（逗号分隔或 all）',
    '  -h, --help              显示本帮助信息'
  ];
  console.log(lines.join('\n'));
}

/**
 * 列出配置源仓库应安装的 10 个定制技能名称
 */
function listRepoSkillNames() {
  const names = [];
  const groups = [path.join(REPO_ROOT, 'skills', 'core'), path.join(REPO_ROOT, 'skills', 'toolbox')];
  for (const groupDir of groups) {
    if (!fs.existsSync(groupDir)) {
      continue;
    }
    const entries = fs.readdirSync(groupDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        names.push(entry.name);
      }
    }
  }
  return names.sort();
}

/**
 * 执行 vibe doctor 只读体检
 */
export async function runDoctor(argv) {
  let skillsDirArg = '';
  let schemasDirArg = '';
  let explicitAdapters = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      printDoctorUsage();
      return;
    } else if (arg === '--skills-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('--skills-dir 需要提供目录路径');
      }
      i += 1;
      skillsDirArg = argv[i];
    } else if (arg === '--schemas-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('--schemas-dir 需要提供目录路径');
      }
      i += 1;
      schemasDirArg = argv[i];
    } else if (arg === '--adapter') {
      if (i + 1 >= argv.length) {
        throw new Error('--adapter 需要提供适配器名称');
      }
      i += 1;
      explicitAdapters = argv[i]
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0);
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }

  const stateFile = resolveStateFilePath();
  const state = loadState(stateFile);
  const skillsDir = skillsDirArg
    ? path.resolve(expandHomeDir(skillsDirArg))
    : state.skillsDir || path.resolve(resolveSkillsDir());
  const schemasDir = schemasDirArg
    ? path.resolve(expandHomeDir(schemasDirArg))
    : state.schemasDir || path.resolve(resolveOpenSpecSchemasDir());

  let passCount = 0;
  let warnCount = 0;
  let failCount = 0;

  const pass = (msg) => {
    passCount += 1;
    console.log(`[PASS] ${msg}`);
  };
  const warn = (msg) => {
    warnCount += 1;
    console.log(`[WARN] ${msg}`);
  };
  const fail = (msg) => {
    failCount += 1;
    console.log(`[FAIL] ${msg}`);
  };

  console.log('=== Vibe Workflow 环境体检 ===\n');

  // 1. Node.js 版本
  if (isNodeVersionSupported(process.version)) {
    pass(`Node.js 版本满足要求: ${process.version} (>= v${MIN_NODE_VERSION.major}.${MIN_NODE_VERSION.minor}.${MIN_NODE_VERSION.patch})`);
  } else {
    fail(`Node.js 版本过低: ${process.version}，需要 >= v${MIN_NODE_VERSION.major}.${MIN_NODE_VERSION.minor}.${MIN_NODE_VERSION.patch}`);
  }

  // 2. OpenSpec CLI
  const osRes = runExternalCommand('openspec', ['--version']);
  const hasOpenSpec = osRes.status === 0;
  if (hasOpenSpec) {
    pass(`OpenSpec CLI 已安装: ${(osRes.stdout || '').trim()}`);
  } else {
    fail('未找到 openspec CLI（请执行: npm install -g @fission-ai/openspec@latest）');
  }

  // 3. 自定义 Schemas
  const normalizedSchemasDir = schemasDir.replace(/\\/g, '/').replace(/\/+$/, '');
  const canValidateViaXdg = hasOpenSpec && normalizedSchemasDir.endsWith('/openspec/schemas');
  const derivedXdg = canValidateViaXdg ? path.dirname(path.dirname(schemasDir)) : '';

  for (const schemaName of ['vibe-light', 'vibe-full']) {
    const schemaYaml = path.join(schemasDir, schemaName, 'schema.yaml');
    if (!fs.existsSync(schemaYaml)) {
      fail(`缺失自定义 Schema: ${schemaName} (期望路径: ${schemaYaml}，请运行 vibe setup)`);
      continue;
    }
    if (canValidateViaXdg) {
      const childEnv = { ...process.env, XDG_DATA_HOME: derivedXdg, OPENSPEC_TELEMETRY: '0' };
      const valRes = runExternalCommand('openspec', ['schema', 'validate', schemaName], { env: childEnv });
      if (valRes.status === 0) {
        pass(`Schema [${schemaName}] 存在且通过 openspec schema validate`);
      } else {
        fail(`Schema [${schemaName}] 校验失败: ${(valRes.stderr || valRes.stdout || '').trim()}`);
      }
    } else {
      pass(`Schema [${schemaName}] 文件已落位: ${schemaYaml}`);
    }
  }

  // 4. Skills
  const grillingPath = path.join(skillsDir, 'grilling', 'SKILL.md');
  if (fs.existsSync(grillingPath)) {
    pass(`核心技能 grilling 已就绪 (${grillingPath})`);
  } else {
    warn(`未检测到 grilling 技能 (${grillingPath})，L3 深度追问需要该技能`);
  }

  const repoSkills = listRepoSkillNames();
  const missingSkills = [];
  for (const skillName of repoSkills) {
    if (!fs.existsSync(path.join(skillsDir, skillName, 'SKILL.md'))) {
      missingSkills.push(skillName);
    }
  }
  if (missingSkills.length === 0) {
    pass(`全部 ${repoSkills.length} 个定制 Skills 已就绪 (${skillsDir})`);
  } else {
    fail(`缺失 ${missingSkills.length} 个定制 Skills: ${missingSkills.join(', ')}（请运行 vibe setup）`);
  }

  // 5. 用户级全局规则文件状态检查
  let adaptersToCheck = state.adapters;
  if (explicitAdapters !== null) {
    adaptersToCheck = explicitAdapters.includes('all') ? listAvailableAdapters() : explicitAdapters;
  }

  const ruleTargets = inspectGlobalRulesTargets(adaptersToCheck, state.globalRulesPaths);
  if (ruleTargets.length === 0) {
    warn('未记录用户级全局规则同步目标（可运行 vibe setup --sync-rules 或 --sync-agents <路径>）');
  } else {
    for (const target of ruleTargets) {
      if (target.kind === 'ui-only') {
        warn(`[${target.label}] ${target.statusText}`);
      } else if (target.status === 'up-to-date') {
        pass(`用户级全局规则 [${target.label}] 已是最新: ${target.path}`);
      } else {
        warn(`用户级全局规则 [${target.label}] ${target.statusText}: ${target.path}（可运行 vibe sync 更新）`);
      }
    }
  }

  // 6. 已启用 SubAgent 适配层
  if (adaptersToCheck.length === 0) {
    warn('尚未启用任何 SubAgent 工具适配层（可运行 vibe setup --adapter cursor,pi 按需启用）');
  } else {
    const agents = loadAllAgents();
    for (const adapterName of adaptersToCheck) {
      const cfg = loadAdapterConfig(adapterName);
      const outDir = path.resolve(expandHomeDir(cfg.defaultUserDir));
      const ext = getAdapterFileExt(cfg.format);
      const missingRoles = [];
      for (const agent of agents) {
        if (!fs.existsSync(path.join(outDir, `${agent.name}${ext}`))) {
          missingRoles.push(`${agent.name}${ext}`);
        }
      }
      if (missingRoles.length === 0) {
        pass(`适配器 [${adapterName}] 全部 ${agents.length} 个角色已就绪 (${outDir})`);
      } else {
        fail(`适配器 [${adapterName}] 缺失文件: ${missingRoles.join(', ')}（请运行 vibe sync）`);
      }
    }
  }

  console.log(`\n体检汇总: PASS ${passCount} · WARN ${warnCount} · FAIL ${failCount}`);
  if (failCount > 0) {
    process.exitCode = 1;
  }
}
