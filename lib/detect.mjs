import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 探测本机已安装或存在配置目录的 AI 编程工具
 */
export function detectInstalledTools(runtime = {}) {
  const home = runtime.homedir || os.homedir();
  const candidates = [
    { name: 'cursor', markerDirs: [path.join(home, '.cursor')] },
    { name: 'claude', markerDirs: [path.join(home, '.claude')] },
    { name: 'codex', markerDirs: [path.join(home, '.codex')] },
    { name: 'pi', markerDirs: [path.join(home, '.pi')] },
    { name: 'agy', markerDirs: [path.join(home, '.gemini', 'config'), path.join(home, '.gemini', 'antigravity-cli')] }
  ];

  const detected = [];
  for (const item of candidates) {
    if (item.markerDirs.some((dir) => fs.existsSync(dir))) {
      detected.push(item.name);
    }
  }
  return detected;
}

/**
 * 根据锁文件判断 Node 项目使用的包管理器
 */
function detectNodePackageManager(projectDir) {
  if (fs.existsSync(path.join(projectDir, 'pnpm-lock.yaml'))) {
    return 'pnpm';
  }
  if (fs.existsSync(path.join(projectDir, 'yarn.lock'))) {
    return 'yarn';
  }
  if (fs.existsSync(path.join(projectDir, 'bun.lock')) || fs.existsSync(path.join(projectDir, 'bun.lockb'))) {
    return 'bun';
  }
  return 'npm';
}

/**
 * 组装包管理器的脚本运行命令
 */
function formatScriptCmd(pm, scriptName) {
  if (pm === 'npm') {
    return `npm run ${scriptName}`;
  }
  return `${pm} ${scriptName}`;
}

/**
 * 从 package.json 探测 Node / TypeScript 项目特征
 */
function inspectNodeProject(projectDir) {
  const pkgPath = path.join(projectDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return null;
  }

  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch (err) {
    console.warn(`[WARN] 解析 ${pkgPath} 失败，已降级为默认模板占位: ${err.message}`);
    return null;
  }

  const pm = detectNodePackageManager(projectDir);
  const allDeps = {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {})
  };
  const scripts = pkg.scripts || {};

  const stackParts = ['Node.js'];
  if (allDeps.typescript || fs.existsSync(path.join(projectDir, 'tsconfig.json'))) {
    stackParts.push('TypeScript');
  }
  if (allDeps.next) {
    stackParts.push('Next.js');
  } else if (allDeps.nuxt) {
    stackParts.push('Nuxt');
  } else if (allDeps.react) {
    stackParts.push('React');
  } else if (allDeps.vue) {
    stackParts.push('Vue');
  }
  if (allDeps.vite) {
    stackParts.push('Vite');
  }
  if (allDeps.nestjs || allDeps['@nestjs/core']) {
    stackParts.push('NestJS');
  } else if (allDeps.express) {
    stackParts.push('Express');
  }
  stackParts.push(`包管理器: ${pm}`);

  let buildCmd = '<build command>';
  if (scripts.build) {
    buildCmd = formatScriptCmd(pm, 'build');
  }

  let checkCmd = '<typecheck / lint command>';
  const checkScripts = [];
  if (scripts.typecheck) {
    checkScripts.push(formatScriptCmd(pm, 'typecheck'));
  } else if (scripts['type-check']) {
    checkScripts.push(formatScriptCmd(pm, 'type-check'));
  }
  if (scripts.lint) {
    checkScripts.push(formatScriptCmd(pm, 'lint'));
  }
  if (checkScripts.length > 0) {
    checkCmd = checkScripts.join(' && ');
  }

  let testCmd = '<focused test command>';
  if (scripts.test) {
    testCmd = formatScriptCmd(pm, 'test');
  }

  const protectedPaths = [];
  const lockFiles = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'];
  for (const lockFile of lockFiles) {
    if (fs.existsSync(path.join(projectDir, lockFile))) {
      protectedPaths.push(`${lockFile}（仅在依赖变更时由包管理器更新）`);
    }
  }
  if (fs.existsSync(path.join(projectDir, 'prisma', 'migrations'))) {
    protectedPaths.push('prisma/migrations/（历史迁移文件禁止直接修改）');
  }

  return {
    techStack: stackParts.join(' / '),
    buildCmd,
    checkCmd,
    testCmd,
    protectedPaths
  };
}

/**
 * 探测 Java (Maven / Gradle)、Go、Python、Rust 等项目特征
 */
export function detectProjectProfile(projectDir) {
  const stacks = [];
  let buildCmd = '';
  let checkCmd = '';
  let testCmd = '';
  const protectedPaths = [];

  const nodeInfo = inspectNodeProject(projectDir);
  if (nodeInfo) {
    stacks.push(nodeInfo.techStack);
    if (!nodeInfo.buildCmd.startsWith('<')) {
      buildCmd = nodeInfo.buildCmd;
    }
    if (!nodeInfo.checkCmd.startsWith('<')) {
      checkCmd = nodeInfo.checkCmd;
    }
    if (!nodeInfo.testCmd.startsWith('<')) {
      testCmd = nodeInfo.testCmd;
    }
    protectedPaths.push(...nodeInfo.protectedPaths);
  }

  if (fs.existsSync(path.join(projectDir, 'pom.xml'))) {
    stacks.push('Java / Maven');
    const mvn = fs.existsSync(path.join(projectDir, 'mvnw')) ? './mvnw' : 'mvn';
    if (!buildCmd) {
      buildCmd = `${mvn} -DskipTests compile`;
    }
    if (!testCmd) {
      testCmd = `${mvn} test`;
    }
    if (fs.existsSync(path.join(projectDir, 'src', 'main', 'resources', 'db'))) {
      protectedPaths.push('src/main/resources/db/（已发布历史数据库迁移脚本禁止修改）');
    }
  } else if (
    fs.existsSync(path.join(projectDir, 'build.gradle')) ||
    fs.existsSync(path.join(projectDir, 'build.gradle.kts'))
  ) {
    stacks.push('Java/Kotlin / Gradle');
    const gradle = fs.existsSync(path.join(projectDir, 'gradlew')) ? './gradlew' : 'gradle';
    if (!buildCmd) {
      buildCmd = `${gradle} compileJava`;
    }
    if (!testCmd) {
      testCmd = `${gradle} test`;
    }
  }

  if (fs.existsSync(path.join(projectDir, 'go.mod'))) {
    stacks.push('Go');
    if (!buildCmd) {
      buildCmd = 'go build ./...';
    }
    if (!checkCmd) {
      checkCmd = 'go vet ./...';
    }
    if (!testCmd) {
      testCmd = 'go test ./...';
    }
  }

  if (
    fs.existsSync(path.join(projectDir, 'pyproject.toml')) ||
    fs.existsSync(path.join(projectDir, 'requirements.txt'))
  ) {
    stacks.push('Python');
    if (!checkCmd) {
      checkCmd = 'ruff check .';
    }
    if (!testCmd) {
      testCmd = 'pytest';
    }
  }

  if (fs.existsSync(path.join(projectDir, 'Cargo.toml'))) {
    stacks.push('Rust / Cargo');
    if (!buildCmd) {
      buildCmd = 'cargo build';
    }
    if (!checkCmd) {
      checkCmd = 'cargo clippy --all-targets';
    }
    if (!testCmd) {
      testCmd = 'cargo test';
    }
  }

  if (fs.existsSync(path.join(projectDir, 'migrations'))) {
    protectedPaths.push('migrations/（已发布历史数据库迁移脚本禁止修改）');
  }

  if (protectedPaths.length === 0) {
    protectedPaths.push('<例：历史数据库迁移脚本、自动生成代码目录、生产部署与密钥配置>');
  }

  return {
    techStack: stacks.length > 0 ? stacks.join(' + ') : '<语言 / 框架 / 数据库 / 关键中间件>',
    buildCmd: buildCmd || '<build command>',
    checkCmd: checkCmd || '<typecheck / lint command>',
    testCmd: testCmd || '<focused test command>',
    protectedPaths
  };
}
