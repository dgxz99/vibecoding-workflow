import fs from 'node:fs';
import path from 'node:path';

import { MANAGED_MARKER, writeManagedFile } from './fs-sync.mjs';
import { expandHomeDir, REPO_ROOT } from './paths.mjs';

const AGENTS_DIR = path.join(REPO_ROOT, 'agents');
const ADAPTERS_DIR = path.join(REPO_ROOT, 'adapters');

/**
 * 解析单源角色 Markdown 的 YAML frontmatter 与正文
 */
export function parseAgentSource(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    throw new Error(`角色文件缺少有效 YAML frontmatter: ${filePath}`);
  }

  const frontmatterLines = match[1].split(/\r?\n/);
  const body = match[2].trim();
  const meta = {};

  for (const line of frontmatterLines) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    const colonIndex = trimmed.indexOf(':');
    if (colonIndex === -1) {
      throw new Error(`无法解析 frontmatter 行 "${trimmed}" (${filePath})`);
    }
    const key = trimmed.slice(0, colonIndex).trim();
    let value = trimmed.slice(colonIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    meta[key] = value;
  }

  if (!meta.name || !meta.description) {
    throw new Error(`角色文件必须声明 name 与 description: ${filePath}`);
  }

  return {
    name: meta.name,
    description: meta.description,
    readonly: meta.readonly === 'true',
    body
  };
}

/**
 * 读取仓库内全部单源角色定义
 */
export function loadAllAgents() {
  if (!fs.existsSync(AGENTS_DIR)) {
    throw new Error(`未找到角色源目录: ${AGENTS_DIR}`);
  }
  const files = fs
    .readdirSync(AGENTS_DIR)
    .filter((file) => file.endsWith('.md'))
    .sort();

  const agents = [];
  for (const file of files) {
    agents.push(parseAgentSource(path.join(AGENTS_DIR, file)));
  }
  return agents;
}

/**
 * 列出 adapters/ 目录下全部可用适配器名称
 */
export function listAvailableAdapters() {
  if (!fs.existsSync(ADAPTERS_DIR)) {
    return [];
  }
  const entries = fs.readdirSync(ADAPTERS_DIR, { withFileTypes: true });
  const names = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const configPath = path.join(ADAPTERS_DIR, entry.name, 'config.json');
    if (fs.existsSync(configPath)) {
      names.push(entry.name);
    }
  }
  return names.sort();
}

/**
 * 读取指定适配器配置 JSON
 */
export function loadAdapterConfig(adapterName) {
  const configPath = path.join(ADAPTERS_DIR, adapterName, 'config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(`未找到适配器配置: ${configPath}`);
  }
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

/**
 * 获取适配器生成的目标文件扩展名
 */
export function getAdapterFileExt(format) {
  if (format === 'codex-toml') {
    return '.toml';
  }
  return '.md';
}

/**
 * 按需为 YAML 标量添加引号，防止特殊字符破坏解析
 */
function formatYamlScalar(value) {
  const needsQuotes =
    value.includes(': ') ||
    value.includes(' #') ||
    value.startsWith('#') ||
    value.startsWith('"') ||
    value.startsWith("'") ||
    value.includes('\n');
  if (needsQuotes) {
    return JSON.stringify(value);
  }
  return value;
}

/**
 * 转义 TOML 多行基础字符串正文中的反斜杠与连续三引号
 */
function escapeTomlMultiline(text) {
  return text.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
}

/**
 * 渲染 Cursor 原生 SubAgent Markdown 文件
 */
function renderCursorAgent(agent, roleConfig) {
  const lines = ['---'];
  lines.push(`name: ${agent.name}`);
  if (roleConfig.model) {
    lines.push(`model: ${roleConfig.model}`);
  }
  lines.push(`description: ${formatYamlScalar(agent.description)}`);
  if (agent.readonly) {
    lines.push('readonly: true');
  }
  lines.push('---');
  lines.push('');
  lines.push(agent.body);
  lines.push('');
  lines.push(`<!-- ${MANAGED_MARKER} -->`);
  return `${lines.join('\n')}\n`;
}

/**
 * 渲染 Claude Code 原生 SubAgent Markdown 文件
 */
function renderClaudeAgent(agent, roleConfig, adapterConfig) {
  const lines = ['---'];
  lines.push(`name: ${agent.name}`);
  lines.push(`description: ${formatYamlScalar(agent.description)}`);
  if (roleConfig.model) {
    lines.push(`model: ${roleConfig.model}`);
  }
  if (agent.readonly) {
    const readonlyTools = roleConfig.tools || adapterConfig.readonlyTools || 'Read, Grep, Glob';
    lines.push(`tools: ${readonlyTools}`);
  } else if (roleConfig.tools) {
    lines.push(`tools: ${roleConfig.tools}`);
  }
  lines.push('---');
  lines.push('');
  lines.push(agent.body);
  lines.push('');
  lines.push(`<!-- ${MANAGED_MARKER} -->`);
  return `${lines.join('\n')}\n`;
}

/**
 * 渲染 Pi（pi-subagents）原生 SubAgent Markdown 文件
 */
function renderPiAgent(agent, roleConfig, adapterConfig) {
  const lines = ['---'];
  lines.push(`name: ${agent.name}`);
  lines.push(`description: ${formatYamlScalar(agent.description)}`);
  if (agent.readonly) {
    const readonlyTools = roleConfig.tools || adapterConfig.readonlyTools || 'read, grep, find, ls';
    lines.push(`tools: ${readonlyTools}`);
  } else if (roleConfig.tools) {
    lines.push(`tools: ${roleConfig.tools}`);
  }
  if (roleConfig.model) {
    lines.push(`model: ${roleConfig.model}`);
  }
  if (roleConfig.thinking) {
    lines.push(`thinking: ${roleConfig.thinking}`);
  }
  if (roleConfig.maxTurns) {
    lines.push(`max_turns: ${roleConfig.maxTurns}`);
  }
  lines.push('---');
  lines.push('');
  lines.push(agent.body);
  lines.push('');
  lines.push(`<!-- ${MANAGED_MARKER} -->`);
  return `${lines.join('\n')}\n`;
}

/**
 * 渲染 Antigravity（agy）原生自定义 SubAgent Markdown 文件
 */
function renderAgyAgent(agent, roleConfig) {
  const lines = ['---'];
  lines.push(`name: ${agent.name}`);
  lines.push(`description: ${formatYamlScalar(agent.description)}`);
  if (roleConfig.model) {
    lines.push(`model: ${formatYamlScalar(roleConfig.model)}`);
  }
  lines.push(`enable_write_tools: ${agent.readonly ? 'false' : 'true'}`);
  if (typeof roleConfig.enableMcpTools === 'boolean') {
    lines.push(`enable_mcp_tools: ${roleConfig.enableMcpTools ? 'true' : 'false'}`);
  }
  if (roleConfig.maxTurns) {
    lines.push(`max_turns: ${roleConfig.maxTurns}`);
  }
  if (roleConfig.timeoutMins) {
    lines.push(`timeout_mins: ${roleConfig.timeoutMins}`);
  }
  lines.push('---');
  lines.push('');
  lines.push(agent.body);
  lines.push('');
  lines.push(`<!-- ${MANAGED_MARKER} -->`);
  return `${lines.join('\n')}\n`;
}

/**
 * 渲染 OpenAI Codex 原生 SubAgent TOML 文件
 */
function renderCodexAgent(agent, roleConfig) {
  const sandboxMode = agent.readonly ? 'read-only' : 'workspace-write';
  const lines = [`# ${MANAGED_MARKER}`];
  lines.push(`name = ${JSON.stringify(agent.name)}`);
  lines.push(`description = ${JSON.stringify(agent.description)}`);
  if (roleConfig.model) {
    lines.push(`model = ${JSON.stringify(roleConfig.model)}`);
  }
  if (roleConfig.reasoningEffort) {
    lines.push(`model_reasoning_effort = ${JSON.stringify(roleConfig.reasoningEffort)}`);
  }
  lines.push(`sandbox_mode = ${JSON.stringify(sandboxMode)}`);
  lines.push('developer_instructions = """');
  lines.push(escapeTomlMultiline(agent.body));
  lines.push('"""');
  return `${lines.join('\n')}\n`;
}

/**
 * 渲染指定适配器列表到用户目录或自定义输出目录
 */
export function renderAdapters(adapterNames, options = {}) {
  const available = listAvailableAdapters();
  let selected = [];
  if (adapterNames.includes('all')) {
    selected = available;
  } else {
    selected = [...new Set(adapterNames)];
  }

  if (options.outDir && selected.length > 1) {
    throw new Error('--adapter-dir 仅允许在指定单个适配器时使用');
  }

  const agents = loadAllAgents();
  for (const adapterName of selected) {
    const adapterConfig = loadAdapterConfig(adapterName);
    const outputDir = options.outDir
      ? path.resolve(expandHomeDir(options.outDir))
      : path.resolve(expandHomeDir(adapterConfig.defaultUserDir));

    console.log(`[INFO] 开始渲染适配器 [${adapterName}] (${adapterConfig.format}) -> ${outputDir}`);

    const rolesMap = adapterConfig.roles || {};
    const ext = getAdapterFileExt(adapterConfig.format);

    for (const agent of agents) {
      const roleConfig = rolesMap[agent.name] || {};
      let rendered = '';

      if (adapterConfig.format === 'cursor-md') {
        rendered = renderCursorAgent(agent, roleConfig);
      } else if (adapterConfig.format === 'claude-md') {
        rendered = renderClaudeAgent(agent, roleConfig, adapterConfig);
      } else if (adapterConfig.format === 'pi-md') {
        rendered = renderPiAgent(agent, roleConfig, adapterConfig);
      } else if (adapterConfig.format === 'agy-md') {
        rendered = renderAgyAgent(agent, roleConfig);
      } else if (adapterConfig.format === 'codex-toml') {
        rendered = renderCodexAgent(agent, roleConfig);
      } else {
        throw new Error(`不支持的适配器渲染格式: ${adapterConfig.format}`);
      }

      const targetPath = path.join(outputDir, `${agent.name}${ext}`);
      writeManagedFile(targetPath, rendered, {
        dryRun: options.dryRun,
        force: options.force
      });
    }
  }

  return selected;
}
