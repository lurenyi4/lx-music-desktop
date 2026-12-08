# ADR-0004: 轻量缺陷修复直接落地验证，不启用 Triad 多模型重型盲审

## 1. 元信息
- **状态**：已采纳（Accepted）
- **决策日期**：2026-12-08
- **决策人**：用户
- **适用仓库 / 范围**：`lx-music-desktop`（本仓库日常缺陷修复与小改动交付流程）

## 2. 适用场景（Scenario）
在本仓库中处理定位清晰、范围有限的 Bug 修复、UI 展示修补或常规迭代改动时，决定是否启用 `triad-delivery` 重型多模型协同交付流程（独立 worktree + 双模型预审 + 多轮并行四席盲审）。

## 3. 用户原始输入（User Input）
> 1. 「这个小问题就不需要triad的复杂审核了，测试通过就行。」
> 2. 「另外不要用triad这个skill了，这个应该就是个小bug。」

## 4. 决策结论（Decision）
1. 在本仓库执行小 bug 修复或局部功能修正时，**不要自动启用 `triad-delivery` skill**，也不要套用多轮跨模型盲审与重型 worktree/ledger 仪式。
2. 直接在当前工作目录完成定位、修复与回归测试，确保 `npm run typecheck`、`npm run lint`、`npm test`（以及涉及 UI/运行时行为时的构建与必要冒烟验证）全部通过即可交付。
3. 当用户本机已安装 `/Applications/lx-music-desktop.app` 且询问或需要验证最新桌面端效果时，按需打包更新（并在安装后清理仓库 `build/` 目录避免 macOS Spotlight/LaunchServices 索引出重复 App）。

## 5. 被否决方案与理由（Rejected Alternatives）
- **对所有修复默认启动 `triad-delivery` 完整模式（双模型预审 + 多轮并行盲审）**：耗时过长、流程过重，与常规小 bug 修复的投入产出比不匹配，已明确被用户否决。

## 6. 生效边界与例外（Scope & Exceptions）
- 仅当用户**明确要求**使用 `triad-delivery` 或显式提出需要跨模型多轮盲审时，才启用该重型流程。
- 不因简化流程而跳过基础质量门禁：类型检查、Lint 与自动化测试（及必要的构建/冒烟校验）仍必须真实执行并通过。
