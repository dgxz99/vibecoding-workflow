import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { detectProjectProfile } from '../lib/detect.mjs';
import {
  getDangerousDirReason,
  isNodeVersionSupported,
  REPO_ROOT,
  resolveOpenSpecSchemasDir,
  resolveSkillsDir,
  resolveStateFilePath
} from '../lib/paths.mjs';

const VIBE_BIN = path.join(REPO_ROOT, 'bin', 'vibe.mjs');

/**
 * 创建隔离测试临时目录并在回调结束后自动清理
 */
function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-cli-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * 在隔离环境变量下运行 vibe CLI
 */
function runVibe(args, options = {}) {
  return spawnSync(process.execPath, [VIBE_BIN, ...args], {
    cwd: options.cwd || REPO_ROOT,
    env: options.env || process.env,
    input: options.input,
    encoding: 'utf8'
  });
}

test('全部 Skills 与 Agents 的 YAML frontmatter 合法（防未引号冒号破坏严格解析器）', () => {
  const skillGroups = [path.join(REPO_ROOT, 'skills', 'core'), path.join(REPO_ROOT, 'skills', 'toolbox')];
  const mdFiles = [];
  for (const groupDir of skillGroups) {
    for (const entry of fs.readdirSync(groupDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        mdFiles.push(path.join(groupDir, entry.name, 'SKILL.md'));
      }
    }
  }
  for (const entry of fs.readdirSync(path.join(REPO_ROOT, 'agents'), { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      mdFiles.push(path.join(REPO_ROOT, 'agents', entry.name));
    }
  }

  for (const filePath of mdFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(match, `缺少 YAML frontmatter: ${filePath}`);
    for (const line of match[1].split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith('#')) {
        continue;
      }
      const colonIdx = trimmed.indexOf(':');
      assert.ok(colonIdx > 0, `无效 frontmatter 行 "${trimmed}" (${filePath})`);
      const value = trimmed.slice(colonIdx + 1).trim();
      const isQuoted =
        (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
      if (!isQuoted) {
        assert.equal(
          value.includes(': '),
          false,
          `未加引号的 YAML 值包含 ": " 会触发严格解析器报错: ${filePath} -> ${line}`
        );
      }
    }
  }
});

test('跨平台路径解析：Linux 与 Windows 均符合各自规范', () => {
  assert.equal(
    resolveOpenSpecSchemasDir({ platform: 'linux', homedir: '/home/dev', env: {} }),
    '/home/dev/.local/share/openspec/schemas'
  );
  assert.equal(
    resolveOpenSpecSchemasDir({
      platform: 'linux',
      homedir: '/home/dev',
      env: { XDG_DATA_HOME: '/custom/data' }
    }),
    '/custom/data/openspec/schemas'
  );
  assert.equal(
    resolveOpenSpecSchemasDir({
      platform: 'win32',
      homedir: 'C:\\Users\\dev',
      env: { LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local' }
    }),
    'C:\\Users\\dev\\AppData\\Local\\openspec\\schemas'
  );
  assert.equal(
    resolveStateFilePath({
      platform: 'win32',
      homedir: 'C:\\Users\\dev',
      env: { APPDATA: 'C:\\Users\\dev\\AppData\\Roaming' }
    }),
    'C:\\Users\\dev\\AppData\\Roaming\\vibecoding-workflow\\state.json'
  );
  assert.equal(
    resolveSkillsDir({ platform: 'win32', homedir: 'C:\\Users\\dev' }),
    'C:\\Users\\dev\\.agents\\skills'
  );
});

test('Node 版本检查与危险目录防呆（Linux + Windows）', () => {
  assert.equal(isNodeVersionSupported('v22.20.0'), true);
  assert.equal(isNodeVersionSupported('v26.13.1'), true);
  assert.equal(isNodeVersionSupported('v22.19.9'), false);
  assert.equal(isNodeVersionSupported('v20.11.0'), false);

  assert.ok(getDangerousDirReason('/', { platform: 'linux', homedir: '/home/dev' }));
  assert.ok(getDangerousDirReason('/home/dev', { platform: 'linux', homedir: '/home/dev' }));
  assert.ok(getDangerousDirReason('/tmp', { platform: 'linux', homedir: '/home/dev' }));
  assert.equal(getDangerousDirReason('/home/dev/projects/app', { platform: 'linux', homedir: '/home/dev' }), null);

  assert.ok(getDangerousDirReason('C:\\', { platform: 'win32', homedir: 'C:\\Users\\dev' }));
  assert.ok(getDangerousDirReason('C:\\Users\\dev', { platform: 'win32', homedir: 'C:\\Users\\dev' }));
  assert.ok(getDangerousDirReason('C:\\Windows', { platform: 'win32', homedir: 'C:\\Users\\dev' }));
  assert.equal(
    getDangerousDirReason('C:\\Users\\dev\\Projects\\demo', { platform: 'win32', homedir: 'C:\\Users\\dev' }),
    null
  );
});

test('项目技术栈自动探测：Node+pnpm、Java+Maven 与 Go', () => {
  withTempDir((root) => {
    // 1. Node + TypeScript + pnpm + Prisma
    const nodeDir = path.join(root, 'web-app');
    fs.mkdirSync(path.join(nodeDir, 'prisma', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(nodeDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
    fs.writeFileSync(
      path.join(nodeDir, 'package.json'),
      JSON.stringify({
        dependencies: { react: '^19.0.0' },
        devDependencies: { typescript: '^5.7.0', vite: '^6.0.0' },
        scripts: { build: 'vite build', typecheck: 'tsc --noEmit', lint: 'eslint .', test: 'vitest run' }
      })
    );
    const nodeProfile = detectProjectProfile(nodeDir);
    assert.match(nodeProfile.techStack, /TypeScript/);
    assert.match(nodeProfile.techStack, /React/);
    assert.equal(nodeProfile.buildCmd, 'pnpm build');
    assert.equal(nodeProfile.checkCmd, 'pnpm typecheck && pnpm lint');
    assert.equal(nodeProfile.testCmd, 'pnpm test');
    assert.ok(nodeProfile.protectedPaths.some((item) => item.includes('pnpm-lock.yaml')));
    assert.ok(nodeProfile.protectedPaths.some((item) => item.includes('prisma/migrations')));

    // 2. Java Maven + Go
    const javaDir = path.join(root, 'backend-svc');
    fs.mkdirSync(path.join(javaDir, 'src', 'main', 'resources', 'db'), { recursive: true });
    fs.writeFileSync(path.join(javaDir, 'pom.xml'), '<project></project>');
    const javaProfile = detectProjectProfile(javaDir);
    assert.match(javaProfile.techStack, /Java \/ Maven/);
    assert.equal(javaProfile.testCmd, 'mvn test');
    assert.ok(javaProfile.protectedPaths.some((item) => item.includes('src/main/resources/db')));

    const goDir = path.join(root, 'go-svc');
    fs.mkdirSync(goDir, { recursive: true });
    fs.writeFileSync(path.join(goDir, 'go.mod'), 'module example.com/demo\n');
    const goProfile = detectProjectProfile(goDir);
    assert.equal(goProfile.techStack, 'Go');
    assert.equal(goProfile.checkCmd, 'go vet ./...');
    assert.equal(goProfile.testCmd, 'go test ./...');
  });
});

test('端到端 CLI：setup / sync / doctor 与 init 三种模式 + 交互向导', () => {
  withTempDir((root) => {
    const fakeHome = path.join(root, 'home');
    const xdgConfig = path.join(root, 'xdg-config');
    const xdgData = path.join(root, 'xdg-data');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(xdgConfig, { recursive: true });
    fs.mkdirSync(xdgData, { recursive: true });

    const isolatedEnv = {
      ...process.env,
      HOME: fakeHome,
      USERPROFILE: fakeHome,
      XDG_CONFIG_HOME: xdgConfig,
      XDG_DATA_HOME: xdgData,
      OPENSPEC_TELEMETRY: '0'
    };

    // 1. vibe setup（全量 4 适配器 + --sync-rules 自动同步 Codex/Claude/Pi 全局规则 + 自定义路径）
    // 预置一个手写旧 ~/.codex/AGENTS.md，验证默认不覆盖且加 --force 先备份再覆盖
    const codexRulesPath = path.join(fakeHome, '.codex', 'AGENTS.md');
    fs.mkdirSync(path.dirname(codexRulesPath), { recursive: true });
    fs.writeFileSync(codexRulesPath, '# old manual codex rules\n');

    const setupRes = runVibe(
      [
        'setup',
        '--yes',
        '--adapter',
        'all',
        '--sync-rules',
        '--sync-agents',
        path.join(fakeHome, '.agents', 'AGENTS.md')
      ],
      { env: isolatedEnv }
    );
    assert.equal(setupRes.status, 0, setupRes.stderr + setupRes.stdout);
    assert.ok(fs.existsSync(path.join(fakeHome, '.agents', 'skills', 'grill', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.cursor', 'agents', 'reviewer.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'agents', 'reviewer.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.codex', 'agents', 'reviewer.toml')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.pi', 'agent', 'agents', 'reviewer.md')));
    const agyReviewerPath = path.join(fakeHome, '.gemini', 'config', 'agents', 'reviewer.md');
    const agyBackendPath = path.join(fakeHome, '.gemini', 'config', 'agents', 'backend.md');
    assert.ok(fs.existsSync(agyReviewerPath));
    assert.ok(fs.existsSync(agyBackendPath));
    assert.match(fs.readFileSync(agyReviewerPath, 'utf8'), /^enable_write_tools: false$/m);
    assert.match(fs.readFileSync(agyBackendPath, 'utf8'), /^enable_write_tools: true$/m);
    // Claude / Pi / AGY / ~/.agents/AGENTS.md 自动创建，Cursor 输出 UI 提示，旧手写 Codex 规则未被静默覆盖
    assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'CLAUDE.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.pi', 'agent', 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.agents', 'AGENTS.md')));
    assert.match(setupRes.stdout, /User Rules/);
    assert.equal(fs.readFileSync(codexRulesPath, 'utf8'), '# old manual codex rules\n');

    // 2. vibe sync --interactive：交互确认后自动备份并更新旧手写 Codex 规则
    const syncInteractiveRes = runVibe(['sync', '--interactive'], {
      env: isolatedEnv,
      input: 'y\n'
    });
    assert.equal(syncInteractiveRes.status, 0, syncInteractiveRes.stderr + syncInteractiveRes.stdout);
    assert.match(fs.readFileSync(codexRulesPath, 'utf8'), /managed-by: vibecoding-workflow/);
    const codexBackups = fs
      .readdirSync(path.dirname(codexRulesPath))
      .filter((name) => name.startsWith('AGENTS.md.bak.'));
    assert.equal(codexBackups.length, 1);

    // 2b. 再次 vibe sync（零参数幂等同步，所有全局规则均已是最新）
    const syncRes = runVibe(['sync', '--yes'], { env: isolatedEnv });
    assert.equal(syncRes.status, 0, syncRes.stderr + syncRes.stdout);
    assert.match(syncRes.stdout, /已配置的用户级全局规则均已是最新/);

    // 3. vibe doctor（全部通过且零 FAIL）
    const doctorRes = runVibe(['doctor'], { env: isolatedEnv });
    assert.equal(doctorRes.status, 0, doctorRes.stderr + doctorRes.stdout);
    assert.match(doctorRes.stdout, /FAIL 0/);

    // 4. vibe init 防呆拦截：禁止在 fakeHome 目录初始化
    const dangerRes = runVibe(['init', '--mode', 'repo', fakeHome], { env: isolatedEnv });
    assert.notEqual(dangerRes.status, 0);
    assert.match(dangerRes.stderr, /防呆拦截/);

    // 5. vibe init --mode repo --with-glossary --with-project-agents（带技术栈探测与 OpenSpec 实测）
    const repoProj = path.join(root, 'proj-repo');
    fs.mkdirSync(repoProj, { recursive: true });
    spawnSync('git', ['-C', repoProj, 'init', '-q'], { env: isolatedEnv });
    fs.writeFileSync(path.join(repoProj, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
    fs.writeFileSync(
      path.join(repoProj, 'package.json'),
      JSON.stringify({ scripts: { build: 'tsc', test: 'node --test' }, devDependencies: { typescript: '^5.0.0' } })
    );

    const initRepoRes = runVibe(
      ['init', '--mode', 'repo', '--with-glossary', '--with-project-agents', repoProj],
      { env: isolatedEnv }
    );
    assert.equal(initRepoRes.status, 0, initRepoRes.stderr + initRepoRes.stdout);
    const repoConfig = fs.readFileSync(path.join(repoProj, 'openspec', 'config.yaml'), 'utf8');
    assert.match(repoConfig, /构建: pnpm build/);
    assert.match(repoConfig, /受保护\/禁改路径/);
    assert.ok(fs.existsSync(path.join(repoProj, 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(repoProj, 'openspec', 'glossary.md')));

    const osNewRepo = spawnSync('openspec', ['new', 'change', 'feat-a', '--json'], {
      cwd: repoProj,
      env: isolatedEnv,
      encoding: 'utf8'
    });
    assert.equal(osNewRepo.status, 0, osNewRepo.stderr + osNewRepo.stdout);
    assert.equal(osNewRepo.stderr.trim(), '', `不应出现 config.yaml 警告: ${osNewRepo.stderr}`);
    assert.match(osNewRepo.stdout, /"schema": "vibe-light"/);

    // 6. vibe init --mode local --schema vibe-full（公司临时无痕，不污染 git 且拒绝写项目 AGENTS.md）
    const localProj = path.join(root, 'proj-local');
    fs.mkdirSync(localProj, { recursive: true });
    spawnSync('git', ['-C', localProj, 'init', '-q'], { env: isolatedEnv });
    const initLocalRes = runVibe(
      ['init', '--mode', 'local', '--schema', 'vibe-full', '--with-project-agents', localProj],
      { env: isolatedEnv }
    );
    assert.equal(initLocalRes.status, 0, initLocalRes.stderr + initLocalRes.stdout);
    assert.equal(fs.existsSync(path.join(localProj, 'AGENTS.md')), false);
    const localGitStatus = spawnSync('git', ['-C', localProj, 'status', '--short'], { encoding: 'utf8' });
    assert.equal(localGitStatus.stdout.trim(), '');

    // 7. vibe init --mode store（无 Git 身份自动降级 + 正常带 Git 身份两种路径均通过）
    const corpProj = path.join(root, 'proj-corp');
    const corpStore = path.join(root, 'corp-store');
    fs.mkdirSync(corpProj, { recursive: true });
    spawnSync('git', ['-C', corpProj, 'init', '-q'], { env: isolatedEnv });
    const initStoreRes = runVibe(
      ['init', '--mode', 'store', '--store-id', 'corp-demo', '--store-path', corpStore, '--with-glossary', corpProj],
      { env: isolatedEnv }
    );
    assert.equal(initStoreRes.status, 0, initStoreRes.stderr + initStoreRes.stdout);
    assert.match(initStoreRes.stderr, /--no-init-git/);
    const corpGitStatus = spawnSync('git', ['-C', corpProj, 'status', '--short'], { encoding: 'utf8' });
    assert.equal(corpGitStatus.stdout.trim(), '');
    const osNewCorp = spawnSync('openspec', ['new', 'change', 'corp-feat', '--json'], {
      cwd: corpProj,
      env: isolatedEnv,
      encoding: 'utf8'
    });
    assert.equal(osNewCorp.status, 0, osNewCorp.stderr + osNewCorp.stdout);
    assert.match(osNewCorp.stdout, /"store_id": "corp-demo"/);
    assert.match(osNewCorp.stdout, /"schema": "vibe-light"/);

    // 7b. 已配置 Git 身份的 Store 初始化（含 Git 仓库与初始提交）
    fs.writeFileSync(path.join(fakeHome, '.gitconfig'), '[user]\n\tname = Test Dev\n\temail = dev@example.com\n');
    const corpProj2 = path.join(root, 'proj-corp-git');
    const corpStore2 = path.join(root, 'corp-store-git');
    fs.mkdirSync(corpProj2, { recursive: true });
    spawnSync('git', ['-C', corpProj2, 'init', '-q'], { env: isolatedEnv });
    const initStoreGitRes = runVibe(
      ['init', '--mode', 'store', '--store-id', 'corp-git', '--store-path', corpStore2, corpProj2],
      { env: isolatedEnv }
    );
    assert.equal(initStoreGitRes.status, 0, initStoreGitRes.stderr + initStoreGitRes.stdout);
    assert.ok(fs.existsSync(path.join(corpStore2, '.git')));

    // 8. 交互式向导实测：vibe init --interactive
    const wizardProj = path.join(root, 'proj-wizard');
    fs.mkdirSync(wizardProj, { recursive: true });
    spawnSync('git', ['-C', wizardProj, 'init', '-q'], { env: isolatedEnv });
    const wizardRes = runVibe(['init', '--interactive', wizardProj], {
      env: isolatedEnv,
      input: '1\n2\ny\ny\n'
    });
    assert.equal(wizardRes.status, 0, wizardRes.stderr + wizardRes.stdout);
    const wizardCfg = fs.readFileSync(path.join(wizardProj, 'openspec', 'config.yaml'), 'utf8');
    assert.match(wizardCfg, /^schema: vibe-full$/m);
    assert.ok(fs.existsSync(path.join(wizardProj, 'openspec', 'glossary.md')));
    assert.ok(fs.existsSync(path.join(wizardProj, 'AGENTS.md')));
  });
});
