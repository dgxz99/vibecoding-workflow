# 日常开发工作流操作手册（WORKFLOW）

本手册面向开发者本人查阅，帮助你快速判断任务级别、触发对应命令与技能，并安全处理个人项目与公司团队协作项目。

> **使用原则、命令名与对话节奏说明**：
> - **Skills 与流程解耦**：下方的 L1 / L2 / L3 只是**推荐组合配方**，并非硬性限制。全部 11 个 Skills 均可随时脱离 OpenSpec 独立使用（例如非代码决策用 `/grill`、小修直接用 `/tdd` 或 `/code-review`）；仅当项目存在 `openspec/` 时自动联动上下文与归档资产。
> - **命令名以工具补全为准**：OpenSpec 的斜杠命令在不同工具下可能显示为 `/opsx:explore` 或 `/openspec-explore`（`propose` / `apply-change` / `verify-change` / `sync-specs` / `archive-change` 同理），输入 `/` 以补全菜单为准。
> - **命令只在“切换阶段”的第 1 句话发一次**：进入探索、追问或实施阶段后，同一会话内的后续多轮对话直接用自然语言交流即可，无需每句话重复添加斜杠命令。

---

## 一、端到端全景流程

```text
[ 宪法层：全局 AGENTS.md ]
  通用工程红线 + 源码最高事实源铁律 + 半自动分级建议（AI 建议、你拍板或显式指定）

[ 同一套底座 openspec/，按任务复杂度控制“写的深度” ]

  收到需求 / 问题
        │
        ├── L1 微改（单文件/局部低风险/简单小修）
        │     └── 不建变更目录：读码 → 修改 → 最小验证 → 交付
        │         └─ 遇疑难 Bug / 性能回退 ──▶ /diagnosing-bugs + /tdd
        │
        ├── L2 中改（常规多文件功能/明确行为变更/需分批验证）── Schema: vibe-light
        │     ├── 1. 摸底（可选）──▶ /opsx:explore（先读最新源码，发现旧文档漂移顺手懒校正）
        │     ├── 2. 建提案与切片──▶ /opsx:propose（proposal + 按需 specs + 分批 tasks，无 design.md）
        │     ├── 3. 分批施工验证──▶ /opsx:apply（逐 Batch 推进，每批跑通 Checkpoint 再进下一批）
        │     └── 4. 核对与归档  ──▶ /opsx:verify → [你明确确认] → /opsx:sync & /opsx:archive
        │
        └── L3 重改（模糊需求/跨模块架构/DB与并发/公开契约/高风险重构）── Schema: vibe-full
              ├── 1. 探索与逼问  ──▶ /opsx:explore（陌生模块可选；拿不准 UI/状态机 → /prototype）
              │                      → /grill（设计树分轮追问，术语/ADR 对齐，共识后可沉淀 glossary/adr）
              ├── 2. 完整定稿    ──▶ /opsx:propose --schema vibe-full
              │                      （proposal + specs + design[/arch-design 含 Test Seams]
              │                        + tasks[垂直切片 + Depends + Scope + [TDD] 标记]）
              ├── 3. 纪律施工    ──▶ /opsx:apply（独立无重叠批次可用 /parallel-apply 并行推进；
              │                      [Mode: TDD] 批次严格走 /tdd 红绿灯循环；每批必跑 Checkpoint）
              └── 4. 强门禁收尾  ──▶ 强制并行双轴 /code-review（规范轴 + Spec 合规轴）
                                     → 修完 Blocker → [你明确确认] → /opsx:sync & /opsx:archive

[ 交付与持续进化（按需触发） ]
  提 MR/PR → /pr · 长对话快满 → /handoff · 老项目重构体检 → /improve-codebase-architecture
  阶段复盘 → /retro（将系统性摩擦精准反哺到 config.yaml / Schema / Skills / AGENTS.md）
```

---

## 二、L1 / L2 / L3 分级决策速查表

| 级别 | 典型场景 | 规划产物 | 实现期验证 | 收尾门禁 |
| :--- | :--- | :--- | :--- | :--- |
| **L1 微改** | 改文案、单文件小修、简单配置调整、明确局部 Bug | **无**（不建目录） | 最小必要测试/构建 | 直接交付 |
| **L2 中改** (`vibe-light`) | 常规业务功能、跨 2–5 个文件、需求较清晰但需分批验证 | `proposal.md` + 按需 `specs/` + 分批 `tasks.md` | 按 Batch 逐批跑通 Checkpoint；核心批可标 `[Mode: TDD]` | `/opsx:verify` + **人工确认**后归档 |
| **L3 重改** (`vibe-full`) | 需求有模糊区、跨模块/DB/并发/公开 API、重要重构 | `proposal.md` + `specs/` + `design.md`（深模块/Test Seams）+ 带依赖图 `tasks.md` | 逐批 Checkpoint；核心批 `[Mode: TDD]`；无冲突批可 `/parallel-apply` | **强制并行双轴 `/code-review`** + **人工确认**后归档 |

> **如何切换级别**：平时直接跟 AI 说需求即可，非 L1 时 AI 会先用一句话给建议等你点头；你也可以在开场直接锁定（例如“走 L2 `vibe-light`”或直接输入 `/grill` / `/openspec-propose`）。
>
> **纯重构/工具类改动（无对外行为变化）**：在对应变更的 `.openspec.yaml` 中设置 `skip_specs: true`，不要为了通过校验而编造假需求。

---

## 三、两层 Skills 触发速查

### 常用核心层（5 个，独立可用，存在 OpenSpec 时自动增强）

| Skill | 适用场景（不限于特定级别） | 核心价值 |
| :--- | :--- | :--- |
| **`grill`** | 任何模糊需求、重大方案拍板、架构权衡或非代码决策前 | 设计树分轮追问 + 术语/ADR 纠偏；达成共识后可按需沉淀 `glossary.md`/`adr/` |
| **`arch-design`** | 复杂模块拆分、重构或编写 `design.md` 时 | 深模块边界、删减测试、Test Seams 定义、按需沉淀 `glossary.md` / `adr/` |
| **`tdd`** | 核心业务逻辑、状态机、边界规则开发或 Bug 修复 | 严格垂直切片红绿循环（一次 1 个失败测试 → 最少实现通过） |
| **`code-review`** | 任意 PR、分支 diff、高风险改动或 L3 收尾门禁 | 并行双轴只读审查（轴 1 查代码规范/坏味道，轴 2 查意图/Spec 合规） |
| **`retro`** | 完成重要改动或连续几次会话后 | 复盘真实流程摩擦，克制地反哺 `config.yaml` / Schema / Skills / `AGENTS.md` |

### 按需特种工具箱（6 个，独立可用，遇场景唤起）

| Skill | 适用场景（不限于特定级别） | 核心价值 |
| :--- | :--- | :--- |
| **`diagnosing-bugs`** | 疑难 Bug、偶发问题、性能回退 | 6 步排障铁律：没建出稳定红→绿最小复现闭环前，禁止凭空猜原因 |
| **`parallel-apply`** | 存在多个无依赖冲突、作用域不重叠的独立任务批次时 | 按波次派发隔离工作区并行子 Agent 提速施工，主 Agent 独占核验整合 |
| **`prototype`** | 探索期拿不准复杂状态机手感或前端 UI 布局形态 | 生成一次性可丢弃交互 HTML 沙盒或 UI 多变体切换器，试完拍板即扔 |
| **`improve-codebase-architecture`** | 接手老仓库、准备周期性重构前 | 只读扫描热点与浅模块，输出可视化 HTML 体检报告，筛选后转 OpenSpec 落地 |
| **`pr`** | 准备提 PR / MR 给同事审查前 | 生成高信噪比描述：可视化改动摘要 + 实测证据 + 合并风险评级 |
| **`handoff`** | 长会话上下文快满、需要开新会话接力时 | 手动触发，在工作区外生成结构化热交接文档并强制脱敏密钥/Token |

---

## 四、统一资产根与个人 / 公司双模式管理

全项目统一只维护 `openspec/` 这一个资产根目录，不再在仓库内散落多套记忆或任务目录：

```text
openspec/
├── config.yaml       # 项目背景、构建/测试命令、环境踩坑备忘、Schema 与规则
├── glossary.md       # 核心领域术语表（按需创建，只收易混淆业务词）
├── adr/              # 架构决策记录（按需创建，只记高争议或难逆转拍板）
├── specs/            # 活规格库（系统可观测行为契约）
└── changes/          # 进行中变更与 archive/ 历史归档
```

### 模式 1：个人项目 / 全员共用 SDD 的团队仓库（`--mode repo`）
- 整棵 `openspec/` 随业务代码一起提交到 Git 仓库。
- 所有改动均经本流程，`openspec/specs/` 作为真正的活规格事实源，归档时执行 `/opsx:sync` 持续演进。

### 模式 2：公司多人协作仓库（无痕模式 `--mode store` 或 `--mode local`）
- **物理无痕**：
  - 长期主力仓库用 `--mode store`：所有资产存在你本地独立的私有 Store Git 仓库（如 `~/openspec-stores/<project>`，可自行推送到个人私有 Git 远端实现换机同步）；公司仓库里只有 1 行 `openspec/config.yaml` 指针，并通过 `.git/info/exclude` 隐藏，**不修改公司 `.gitignore`、`git status` 100% 干净**。
  - 临时/一次性仓库用 `--mode local`：本地 `openspec/` 直接写入 `.git/info/exclude` 隐藏。
- **防团队改动失真三原则（Change-First + Code-is-King + Lazy Sync）**：
  1. **源码永远高于私有文档**：每次 `/opsx:explore` 或起草 `proposal` 前必须先读涉及模块最新源码，绝不盲信历史私有 `specs/`。
  2. **动到才懒校正**：仅在改动到某模块且发现旧 `specs/` 或 `glossary.md` 与现行代码冲突时，按最新源码顺手局部修正，不强求全量追平同事的每次提交。
  3. **聚焦耐腐烂资产**：公司场景 90% 的收益来自**短周期的 `changes/<本次需求>/`** 以及变化极慢的 **`config.yaml`（命令与环境坑）、`glossary.md`、核心 `adr/`**。

---

## 五、三个典型场景走查

### 场景 A：常规多文件功能（L2 `vibe-light`）
1. 描述需求，AI 建议走 L2，你确认。
2. `/opsx:propose`（或先 `/opsx:explore` 摸底）：生成 `proposal.md`、按需 Delta `specs/` 与分批 `tasks.md`。
3. 审阅确认切片与边界无误后，执行 `/opsx:apply` 逐 Batch 推进，每批跑通 Checkpoint 测试。
4. 全部完成后跑 `/opsx:verify`，你验收通过后确认执行 `/opsx:sync` 与 `/opsx:archive`；需提 PR 时唤起 `/pr`。

### 场景 B：跨模块复杂功能（L3 `vibe-full`）
1. 陌生模块先 `/openspec-explore` 摸底（熟悉项目可直接跳过进入第 2 步）；拿不准交互或状态机先用 `/prototype` 跑一次性沙盒拍板。
2. `/grill` 分轮追问敲定全部边界与术语口径；达成共识确认后可顺手将长期术语与重大拍板沉淀到 `openspec/glossary.md` / `openspec/adr/`。
3. `/openspec-propose` 指定 `vibe-full` schema（搭配 `/arch-design`）：生成锁定决策的 `proposal.md`、`specs/`、含深模块与 Test Seams 的 `design.md`，以及带 `[Depends]` / `[Scope]` / `[Mode: TDD]` 的 `tasks.md`。
4. 审阅定稿后施工：单栈常规由主 Agent 逐批直写；独立无重叠批次可用 `/parallel-apply` 按波次并行推进；核心逻辑批次严格走 `/tdd`；每批必过 Checkpoint。
5. 全批完成后跑并行双轴 `/code-review`，修完 Blocker 并经你确认后 `/openspec-sync-specs` & `/openspec-archive-change`；大改动收官后可跑一次 `/retro`。

### 场景 C：疑难 Bug / 性能回退（L1 + 特种工具箱）
1. 直接唤起 `/diagnosing-bugs`（不建繁琐变更目录）。
2. 先建出稳定 Red 的最小复现闭环并压缩复现面 → 排序假设并插桩取证 → 配合 `/tdd` 将复现固化为回归测试 → 实施最小修复转 Green → 清理全部临时调试日志 → 交付根因与验证结果。
