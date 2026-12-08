---
name: parallel-apply
description: 多独立子任务并行施工编排。适用于存在 2 个及以上无依赖冲突、修改作用域互不重叠的任务批次（既可直接读取 OpenSpec tasks.md，也可按主 Agent/用户拆分好的独立任务清单运行），将批次隔离派发给并行 SubAgent 并在验证后统一整合。
---

# 并行批次施工（parallel-apply）

当大型变更的 `tasks.md` 拆出了多个**前置依赖已满足、修改文件互不重叠**的独立 Batch 时，使用并行子 Agent 提速实施，同时严防文件冲突与失控漂移。

## 准入条件（缺一不可）

1. 各任务批次的目标、边界与验收标准已明确并由用户确认（来自 OpenSpec `tasks.md` 或当前会话已确认的拆分清单均可）。
2. 至少存在 2 个满足以下条件的待办批次：
   - 前置依赖均已全部完成并验证通过；
   - 修改目录/模块作用域完全无交集，且不共享需同时修改的公共注册表、schema 迁移文件或核心配置文件。
3. 若批次之间存在隐式共享文件冲突风险，放弃并行、改为串行执行。

## 编排流程（主 Agent 执行）

### Step 1：波次规划（Wave Planning）
- 解析待办任务列表（如 OpenSpec `tasks.md` 的 `[Depends]`/`[Scope]` 或人工确认的拆分清单），按拓扑顺序编排为若干**波次（Wave 1, Wave 2, ...）**。
- 向用户简短展示本波次拟并行执行的批次、各自修改范围与对应子 Agent 角色（跨栈按需使用 `backend` / `frontend`，其余按工具默认子 Agent 委派），获得确认后启动。

### Step 2：隔离派发（Isolated Dispatch）
- 为当前波次的每个独立 Batch 派发一个子 Agent（优先使用隔离分支/工作区模式如 `branch` / `share` 或独立 `git worktree`，禁止多个子 Agent 同时写入同一个工作目录）。
- 每个子 Agent 的任务交办必须显式包含：
  1. 所属 Batch 的精确任务项与验收标准；
  2. 只读上下文路径（`proposal.md`、相关 `specs/`、`design.md` 中的模块边界与 Test Seams）；
  3. 严格的修改白名单（仅允许修改其 `[Scope]` 内文件）；
  4. 若标为 `[Mode: TDD]`，必须遵循 `tdd` 垂直切片红绿灯循环；
  5. 完成后必须跑通本批 Checkpoint 测试并返回改动摘要与实测命令结果；禁止自行创建下一级子 Agent，禁止直接修改 `tasks.md` 公共进度文件。

### Step 3：逐批核验与整合（Integrate & Verify）
- 等当前波次所有子 Agent 返回后，由**主 Agent 独占整合**：
  1. 逐个检查 diff，确认无越界修改、无偏离 `design.md` 的临时妥协；
  2. 按顺序合并到当前工作分支，如遇意外冲突由主 Agent 显式审慎解决；
  3. 在整合后的分支上复跑本波次涉及的所有 Checkpoint 验证命令与构建/类型检查；
  4. 确认全绿后，由主 Agent 统一将本波次已通过的条目在 `tasks.md` 勾选为 `- [x]`。

### Step 4：推进下一波次与收尾
- 重复 Step 1–3 推进下一波次，直至全部批次完成（若关联 OpenSpec，由主 Agent 统一勾选 `tasks.md`）。
- 所有波次结束后执行最终集成验证，按需进入双轴 `code-review`。
