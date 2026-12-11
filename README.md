# Vibecoding Workflow

个人跨平台（Linux / macOS / Windows PowerShell 7）的 AI 辅助工程工作流配置源：以 **OpenSpec** 承担统一文档资产与状态机底座，结合精简全局 **`AGENTS.md`**、分层按需加载的标准 **`SKILL.md`**、以及单源多工具 SubAgent 适配层，同时覆盖个人项目与公司团队无痕协作场景。

> **文件定位说明**：本仓库中的 `README.md` 与 [`WORKFLOW.md`](./WORKFLOW.md) 仅用于人类查阅、环境部署与日常速查，**不会**拷贝进任何业务项目，也不参与业务开发时的 AI 上下文。真正进入日常运行层的只有三部分：全局 `AGENTS.md`、OpenSpec 用户级自定义 Schemas 以及按需触发的 `skills/`（与各工具适配渲染出的 SubAgents）。

## 目录结构

```text
vibecoding-workflow/
├── README.md                          # 跨平台部署指南与 vibe CLI 说明
├── WORKFLOW.md                        # 给“人”看的完整日常操作手册与速查表
├── AGENTS.md                          # 全局宪法（通用规则 + 软件开发专属规则与三级路由）
├── package.json                       # 零第三方依赖 ESM 包，注册全局命令 vibe
├── bin/
│   └── vibe.mjs                       # 跨平台统一 CLI 入口（setup / init / sync / doctor）
├── lib/                               # CLI 模块（跨平台路径、安全同步、技术栈探测、适配渲染等）
├── agents/                            # 工具与技术栈无关的单源 SubAgent 角色定义
│                                      # （planner / backend / frontend / ui-designer / reviewer）
├── adapters/                          # 薄工具适配层（仅放各工具专有的模型路由与权限映射）
│   ├── cursor/config.json             # Cursor 模型绑定与只读配置（渲染为 .md）
│   ├── claude/config.json             # Claude Code 模型与 tools 映射（渲染为 .md）
│   ├── codex/config.json              # OpenAI Codex 模型、推理档位与 sandbox 映射（渲染为 .toml）
│   ├── pi/config.json                 # Pi（pi-subagents）模型、thinking 与 tools 映射（渲染为 .md）
│   └── agy/config.json                # Antigravity（agy）模型与 enable_write_tools 映射（渲染为 .md）
├── openspec-schemas/                  # OpenSpec 2.3+ 用户级自定义 Schema 与模板
│   ├── config.template.yaml           # 项目级 openspec/config.yaml 模板（含受保护/禁改路径）
│   ├── templates/                     # glossary.md、ADR 与极薄项目级 AGENTS.md 模板
│   ├── vibe-light/                    # L2 中级变更 Schema（proposal → specs → 分批 tasks）
│   └── vibe-full/                     # L3 重级变更 Schema（含 design、深模块、Test Seams 与依赖图）
├── skills/                            # 全部 11 个标准 Agent Skills（独立可用，存在 OpenSpec 时自动增强）
│   ├── core/                          # 常用核心层（5 个）：grill / arch-design / tdd / code-review / retro
│   └── toolbox/                       # 按需工具箱（6 个）：diagnosing-bugs / parallel-apply / prototype /
│                                      #                     improve-codebase-architecture / pr / handoff
└── tests/                             # 跨平台路径、技术栈探测与端到端 CLI 测试
```

## 首次本机部署（Linux / macOS / Windows PowerShell 7 通用）

### 1. 前置要求：Node.js `>= 22.20.0` 与 OpenSpec CLI

```bash
npm install -g @fission-ai/openspec@latest
```

建议一次性在本机全局注册 OpenSpec 技能，这样公司仓库无需落盘 `.claude/` 或 `.agents/` 工具目录。**注意：`openspec init` 禁止在 `~` 主目录直接运行**，推荐用一个即用即删的临时目录执行一次即可：

```bash
# Linux / macOS / Git Bash（按实际工具替换 --tools，如 cursor,antigravity-cli,agents,claude,codex,pi）
tmp=$(mktemp -d) && openspec init "$tmp" --scope global --tools cursor --language zh-CN && rm -rf "$tmp"
```

```powershell
# Windows PowerShell 7
$tmp = Join-Path $env:TEMP "openspec-global-init"; New-Item -ItemType Directory -Force $tmp | Out-Null; openspec init $tmp --scope global --tools cursor --language zh-CN; Remove-Item -Recurse -Force $tmp
```

*(如需启用 `/openspec-verify-change` / `/opsx:verify`，再运行一次 `openspec config profile` 勾选 `verify` 即可。)*

### 2. 注册全局 `vibe` 命令（不联网、零依赖）

在本仓库根目录执行一次 `npm link`（把当前本地目录链接为全局 `vibe` 命令；Linux/macOS 自动生成 `vibe`，Windows PowerShell 7 / CMD 自动生成 `vibe.ps1` 与 `vibe.cmd`）：

```bash
npm link
```

*(如不想注册全局命令，也可在任意位置直接用 `node /path/to/vibecoding-workflow/bin/vibe.mjs <子命令>` 执行。)*

### 3. 运行本机部署向导与一键体检

```bash
# 启动极简交互向导（自动探测本机已装的 Cursor/Claude/Codex/Pi/AGY，一步同步 Skills、Schemas、AGENTS.md 与适配层）
vibe setup

# 一键只读巡检本机环境（Node 版本、OpenSpec CLI、Schemas 校验、Skills、适配层）
vibe doctor
```

常用非交互参数示例（脚本/自动化或精确控制时使用）：

```bash
# 先预览，再同步并渲染 Cursor、Codex 与 Pi 适配层，同时自动同步各文件型工具的用户级全局规则
vibe setup --adapter cursor,codex,pi --sync-rules --dry-run
vibe setup --adapter cursor,codex,pi --sync-rules --force

# 后续修改了 AGENTS.md、agents/*.md 或 adapters/*/config.json 后，一行检测差异并按确认重同步
vibe sync
```

> **各工具用户级全局规则说明**：
> - **Codex**（`~/.codex/AGENTS.md`）、**Claude Code**（`~/.claude/CLAUDE.md`）、**Pi**（`~/.pi/agent/AGENTS.md`）、**AGY**（`~/.gemini/config/AGENTS.md`）均支持由 `vibe setup` / `vibe sync` 自动检测差异并在你确认后托管同步（已有手写旧文件会先自动备份；Windows 复制模式下也可正常热更新）。
> - **Cursor** 的用户级全局规则保存在软件设置 **Settings → Rules → User Rules**（账号云同步），请将本仓库 `AGENTS.md` 内容手动复制粘贴到 User Rules 中。

> **Windows 兼容性说明**：
> - OpenSpec 用户级 Schema 在 Linux/macOS 默认同步到 `~/.local/share/openspec/schemas`（或 `$XDG_DATA_HOME/openspec/schemas`），在 Windows 自动同步到 `%LOCALAPPDATA%\openspec\schemas`。
> - Windows 普通用户无管理员权限时，目录自动使用免权限 `junction`，文件软链遇权限拒绝自动回退为复制；也可显式传 `--copy`。
> - 通用个人 SubAgent 建议放用户级目录（如 `~/.cursor/agents`、`~/.pi/agent/agents`、`~/.gemini/config/agents`）；仅在需团队共享或使用 Cursor CLI / Cloud Agents 时，通过 `vibe sync --adapter cursor --adapter-dir <项目>/.cursor/agents` 输出到项目目录。

## 业务项目一键初始化（每项目一次）

进入任意业务项目根目录，直接运行 `vibe init` 即可进入 **3 步交互向导**（自带 `$HOME` / 系统根目录防呆保护，并自动探测 Node/TS、Java Maven/Gradle、Go、Python、Rust 技术栈与真实命令预填进 `openspec/config.yaml`）：

```bash
cd /path/to/your-project
vibe init
```

也可以直接传参一行完成：

| 场景 | 命令 | 效果与 Git 影响 |
| :--- | :--- | :--- |
| **个人 / 全员认同 SDD 项目** | `vibe init --mode repo` | 创建 `openspec/` 随代码提交 Git；可加 `--with-project-agents` 生成极薄项目级 `AGENTS.md` |
| **公司主力仓库（无痕推荐）** | `vibe init --mode store` | 创建外部独立私有 Store（默认 `~/openspec-stores/<项目名>`）；公司库内仅留 1 行指针并通过 `.git/info/exclude` 隐藏，**不改 `.gitignore`、零污染** |
| **公司临时仓库（无痕）** | `vibe init --mode local` | 本地创建 `openspec/` 并写入 `.git/info/exclude` 隐藏，**不改 `.gitignore`** |

更多可选参数示例：

```bash
# 个人复杂项目：默认 L3 Schema + 术语表 + 极薄项目级 AGENTS.md
vibe init --mode repo --schema vibe-full --with-glossary --with-project-agents

# 公司主力项目：自定义 Store ID 与私有仓库路径
vibe init --mode store --store-id billing-core --store-path ~/my-private-stores/billing-core --with-glossary
```

初始化完成后，如需进一步精修复杂存量项目的语义上下文，只需在 AI 对话中说一句：
> 「请结合当前仓库现状核实并补全 `openspec/config.yaml` 的项目定位、核心验证命令与受保护路径。」

## 日常使用手册

完整全景流程图、L1/L2/L3 分级决策表、核心 5 技能 + 工具箱 6 技能的触发速查以及公司多人仓库防失真策略，请查阅 [`WORKFLOW.md`](./WORKFLOW.md)。
