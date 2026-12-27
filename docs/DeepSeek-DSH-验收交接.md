# Visual Workflow 修复交接与 DSH 实机验收

给在 DSH 中接手的 DeepSeek：请先读项目根目录的 `AGENTS.md`，然后按本文验证当前工作区的修复。优先跑通**领队临时委派、跨会话预览、切换工作目录**三条链路。最后在聊天中逐项报告结果、证据和阻塞点。

## 1. 接手时的状态

- 项目目录为 `C:\Users\maipp\Pictures\插件`，插件为 `@local/dsh-visual-workflow`，目标宿主为 DSH Desktop `0.4.0-alpha.1`。
- 修复前的基线为 `c27e3fc`。7 个 P1 和 9 个 P2 的修复、回归测试与本文一同提交在本地 `main` 分支。请使用包含本次修复的工作区。
- 本轮已通过 `npm test`（61/61）、`npm run check`、`git diff --check`。还用本地 HTTP 路由验证了超限拒绝、旧版本保留和不同会话的事件确认隔离。
- **Desktop 已观察**：A 的既有编队事件显示领队 agent-2 创建临时计算成员并收到 TEMP 391。另在 Generate 实际运行 `/workflow`，生成三节点两连线的 G-预览测试，右侧显示预览，选择保留草稿后切回 A，A 未显示该预览。
- **尚待确认**：Desktop 实际加载的代码版本、领队的 `wait_agent` 调用明细、双窗口并发、同会话工作目录切换及其余实机场景。下文为复验步骤。
- 本次先做验证和报告。遇到缺陷时记录复现步骤，按项目规则等用户明确授权后再修。保留现有源码、配置和用户数据，提交、推送及 npm 发布均需另行授权。

## 2. 准备隔离项目并确认加载版本

在项目根目录用 PowerShell 执行。每次新建独立目录，避免已有工作流改变自动建流分支。

```powershell
git status --short --branch
git rev-parse --short HEAD
git diff --stat
$runDir = Join-Path $PWD ('.tmp\dsh-review-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$env:TEMP = $runDir
$env:TMP = $runDir
$env:npm_config_cache = Join-Path $runDir 'npm-cache'
foreach ($folder in 'A','B','Generate','Cancel') {
    New-Item -ItemType Directory -Path (Join-Path $runDir $folder)
}
npm.cmd test
npm.cmd run check
git diff --check
```

记录输出的实际目录。测试项目、截图、临时脚本和日志都放在本项目的 `.tmp/` 内。只在上述测试项目中创建或修改工作流，避开插件根目录和用户真实项目中的 `.dsh/workflows/`。

1. 用 `cordis_inspect` 或 `plugin_manager` 检查运行中的宿主版本、插件来源、启用状态和工具。以 Desktop 当前实例为准，机器上的全局 `dsh` 命令可能指向旧版本。
2. 按用户授权通过 `plugin_manager` 从本地工作区安装或原地重载。下列为 DSH 工具参数，第二行仅在插件未启用时使用。禁止手改 DSH 安装目录、profile 的 `package.json` 或 `cordis.patch.yml`。

```text
plugin_manager action=install_bundle target="C:\Users\maipp\Pictures\插件"
plugin_manager action=set_plugin target="include:visual-workflow" enabled=true
```

3. 重新检查 `include:visual-workflow` 的 `enabled=true`、`fiberPhase=active`，以及 `workflow_manage`、`/workflow`、左侧入口、主画布、`sidebar.right.pane.tab` 的 `@local/dsh-visual-workflow/preview` 和 `shell.overlay` 的 `visual-workflow-ui-bridge`。刷新客户端，检查预览轮询请求含 `sessionId`，据此识别旧客户端缓存。
4. 缺少工具、模型、可操作页面或加载授权时，标明受阻步骤，继续完成其余可执行项。需要用户点击确认框时写清要选的选项。

## 3. 优先验收的三条链路

### P2-08 领队能否真正创建临时普通 Agent

在 A 中通过左侧 Workflow 入口建图，使用当前可用模型。按下表填写指令，用底部端口连成「队长 → 领队 → 固定普通」。等自动保存成功后刷新，确认 SVG 画布和连线恢复。

| 节点 | 可直接使用的指令 |
| --- | --- |
| 队长 | 汇总领队返回的两项结果，说明各自来源。 |
| 领队 | 保留固定普通节点的结果。必须调用 subagent 创建一个临时普通 Agent，让它计算 17 × 23 并返回 TEMP 和结果。随后调用 wait_agent 收集结果，向队长汇报两项结果。调用失败请原样报告错误，不要代算。 |
| 固定普通 | 计算 13 + 29，返回 FIXED 和结果。 |

在 A 的主会话发送 `/workflow 执行两项计算并汇报来源`，选择刚保存的工作流。

**通过条件**：主会话担任队长，固定普通先完成，领队收到 FIXED 42。真实调用记录中可见领队的 `subagent`、深度 2 的临时子会话、`wait_agent` 和返回给领队的 TEMP 391。队长最终收到两项结果。刷新后画布仍只有三个固定节点。单凭模型答对算式无法证明调用成功。

**失败时检查**：记录宿主 preset、领队会话的工具可见性、实际深度、调用顺序及错误码。重点检查 `src/host/orchestrator.js` 的 `bindLeaderDelegation` 和 `executeNode`。DSH 会在工具调用时重新解析深度。本轮在默认深度为 1、支持本地可续接子会话且两个工具可见时，给该领队会话临时注册局部工具和深度提示。临时普通 Agent 继承领队模型。检查结束后局部注册是否释放，保持宿主全局深度配置原值。

### P2-10 两个不同会话的预览隔离

1. 开两个窗口，分别显示 Generate 和 B 的**不同主会话**。记录会话标识的简短后缀。
2. 仅在空项目 Generate 发送 `/workflow 设计一份含队长、领队和普通成员的文档检查流程`。观察右侧 SVG 预览和执行询问，选择「保留草稿」。
3. 确认只有发起会话打开对应预览，B 无误弹。核对 `ui/events` 请求和 `ui/ack` 请求体中的会话标识。B 的确认不能消费 Generate 的事件。
4. 在新的空测试目录重复一次，生成期间切换到另一会话，在两分钟内切回。过期响应应被丢弃，原会话应能取回待处理事件。

当前隔离粒度是会话 ID。两个窗口同时显示同一会话时共享队列，单独记录观察结果。相关文件为 `src/host/ui-events.js`、`src/host/index.js` 和 `src/client/client.js` 的 `UiBridge`。

### P2-09、P2-16 项目模型与当前工作目录

1. 在 A、B 各保存一份名称明显不同的有效工作流。若有两个可用模型，让两边的主会话分别选择不同模型。
2. 在编辑器快速切换 A → B → A → B，模型目录加载时分别尝试悬浮按钮和右键创建。加载期间应禁用创建，完成后新节点应采用 B 的默认模型。检查保存后的 JSON。
3. 在同一个原属 A 的主会话内，通过 DSH 支持的工作目录切换操作改到 B，确认 `workingDirectory.get(agent.session)` 已指向 B。仅在终端执行 `cd` 无法验证此场景。
4. 分别发送普通新消息、运行 `/workflow`、调用 `workflow_manage action=list`。三处应只列 B 的流程。执行一次，核对子 Agent 实际工作目录为 B，A 的文件保持原值。若宿主不支持同会话切换，标记该项受阻。

## 4. 其余 P2 和 P1 回归

| 场景 | 操作和通过条件 |
| --- | --- |
| P2-11 中文 ID | 在隔离目录用存储接口分别保存 ID 为「设计」「验收」的流程，重读后各自可编辑。另测旧版 `_.json`，无显式 ID 时应保留文件名推导的所有权。 |
| P2-12 体积上限 | 运行 `tests/storage.test.mjs` 的 UTF-8 边界测试。请求体小于 2 MiB、格式化后超限时，保存接口应返回 422，最后有效版本仍可读。正式、独占创建、普通草稿和审批草稿均需覆盖。 |
| P2-13 空白模型 | 用测试数据分别给 provider、model 填纯空白。校验应指出缺失项，正式文件和草稿均拒绝写入。 |
| P2-14 自动建流角色 | 单队长输出应触发带缺失角色说明的重试，最多尝试三次。自动生成成功需有一名队长、至少一名领队和一名普通成员。手动画布仍允许单队长。 |
| P2-15 取消建流 | 在空项目 Cancel 发起建流，在模型输出期间停止。确认无新工作流、无预览、无确认框、无子任务。临时文件写完但尚未发布的时间点由 `tests/command.test.mjs` 覆盖。生成完成后选择「保留草稿」应保留生成结果。 |
| P1 编辑竞态 | 刷新请求返回前编辑并新建流程，确认修改保留。A 删除响应晚到时，B 中同 ID 流程及其自动保存应正常。 |
| P1 保存失败与同名创建 | 用存储测试模拟 Windows 重命名失败，确认原文件仍可读。并发自动建流返回相同 ID 时，两份文件、预览与对应任务应一一匹配。 |
| P1 审批隔离 | 两个主会话通过 `workflow_manage save` 修改同一测试流程，分别写入标记甲、乙。批准甲、拒绝乙。正式版应为甲，乙的独立修订仍在 `.dsh/workflows/.drafts/`。 |
| P1 模型与任务来源 | 当前模型不可用时应停止自动生成。先聊任务甲，再用 `/workflow` 执行任务乙，随后批准队长修改并重跑，确认仍执行乙。 |
| 基础交互 | 检查 SVG 缩放、底部连线、角色切换、非法连线和缺指令提示。无效编辑应保留最后有效文件。普通新消息和忙碌时的 steering 各询问一次，重复消息、子会话与工作流汇报不再触发。 |

两个保存入口的行为不同。空项目执行 `/workflow` 成功后，当前实现将生成结果保存到测试项目的 `.dsh/workflows/*.json`，选择保留后下次可从列表选取。队长工具的修改先写入 `.drafts/`，只有批准后才替换正式版。

## 5. 向用户回报

在聊天中按下表汇报，区分真实 DSH、路由测试、Node 模拟。截图和日志只保留与验收相关的片段，证据路径指向本项目的 `.tmp/`。没有真实调用证据的项目列为待验证。

| 验收项 | 结果（通过 / 失败 / 受阻 / 未执行） | 验证环境与证据 | 失败复现或下一步 |
| --- | --- | --- | --- |
| 宿主版本、插件来源与激活状态 | | | |
| P2-08 领队委派及等待 | | | |
| P2-10 预览隔离 | | | |
| P2-09、16 项目模型与目录 | | | |
| P2-11 至 15（逐项填写） | | | |
| P1 回归及基础交互 | | | |
| 测试、检查与工作区状态 | | | |

最后列出实际变更、剩余阻塞和需要用户操作的具体步骤。若发现新问题，给出最短复现、预期与实际结果、影响范围和相关源码位置。
