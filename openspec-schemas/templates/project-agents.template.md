# 项目开发约束（Project AGENTS）

本文件仅补充本项目特有边界，通用原则与开发分级工作流继承全局 `AGENTS.md`。

## 项目概览

- **项目名称**：`{{PROJECT_NAME}}`
- **技术栈**：{{TECH_STACK}}
- **工作流资产根**：`openspec/`（默认 Schema：`{{SCHEMA}}`）

## 常用验证命令

- **构建**：`{{BUILD_CMD}}`
- **静态/类型检查**：`{{CHECK_CMD}}`
- **测试**：`{{TEST_CMD}}`

## 受保护/禁改路径（未经明确授权禁止修改）

{{PROTECTED_PATHS}}

## 项目特有约定

- 动笔前先阅读目标模块最新源码与 `openspec/config.yaml`；若历史规格文档与源码冲突，以源码为准并局部校正。
- 涉及行为变更或跨模块改动时，按 OpenSpec `openspec/changes/` 流程推进，经确认后再归档。
