# Tasks

## Batch 1: <!-- 垂直切片名称 --> [Depends: none] [Mode: standard] [Scope: <!-- 目录或模块 -->]

- [ ] 1.1 <!-- 实施任务描述 -->（验证：<!-- 测试命令或可观测结果 -->）
- [ ] 1.2 <!-- 补充本批测试并运行通过 -->（验证：<!-- 具体测试命令 -->）

## Batch 2: <!-- 垂直切片名称 --> [Depends: Batch 1] [Mode: TDD] [Scope: <!-- 目录或模块 -->]

- [ ] 2.1 <!-- 核心逻辑/状态机任务（按 tdd 红绿灯循环落地） -->（验证：<!-- 针对 Test Seam 的测试命令 -->）
- [ ] 2.2 <!-- 覆盖边界与异常场景测试 -->（验证：<!-- 具体测试命令 -->）

## Batch 3: 端到端集成验证 [Depends: Batch 1, Batch 2] [Mode: standard] [Scope: integration]

- [ ] 3.1 <!-- 跨批次联调与回归验证 -->（验证：<!-- 集成测试 / 构建 / 类型检查命令 -->）

## Workflow follow-up

- 触发并行双轴 `/code-review`（规范轴 + OpenSpec 合规轴）并修复阻塞问题。
- 核对是否需要同步更新 `openspec/glossary.md` 或 `openspec/adr/`。
- 向用户汇报最终改动、审查结论与验证结果，经明确确认后再执行 `/opsx:sync` 与 `/opsx:archive`。
