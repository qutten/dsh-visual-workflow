# 项目规则

本文件由 `~/.dsh/AGENTS.md` 细化而来，适用于当前项目 `C:\Users\maipp\Pictures\插件`。

## 目标

实现并维护 `@local/dsh-visual-workflow`：一个在 DeepSeek Harness 左侧栏提供固定入口的可视化 Workflow 插件，支持 SVG 矢量画布、三级 Agent（队长/领队/普通）、项目内 JSON 自动保存、普通新消息询问、`/workflow` 指令、自动建流与右侧栏预览，并按层级运行真实 DSH 子 Agent 把汇报交回主 Agent（队长）。

## 硬性约束

- 只做用户明确交代的事：未经用户明确要求，不得修改代码、文档或修复问题；发现 bug 时只报告并按要求测试，任何额外改动必须先询问用户。
- 所有生成物、临时文件、测试数据都留在本项目目录内，禁止写入 C 盘其他位置。
- Git 只跟踪源码、测试、文档与静态资源；`.dsh/`、`.tmp/`、`node_modules/` 等运行时或临时数据不提交。
- 不修改 DSH 安装目录，不修改 profile 的 `package.json` 或 `cordis.patch.yml`；安装和启用只通过 `plugin_manager`。
- 运行中的 DSH 版本是 `0.4.0-alpha.1`，接口以该版本的源码和 `cordis_inspect` 为准。
- 工作流文件只能位于项目内 `.dsh/workflows/*.json`，每个 workflow 一个 JSON；队长修改草稿位于 `.dsh/workflows/.drafts/*.json`，未经用户批准不得覆盖可运行版本。
- 只有有效图才会落盘；存在未填写指令、缺少模型、缺少/多个队长、非法层级连线、不可达节点、循环依赖等问题时保留磁盘上的最后一个有效版本，并在界面显示未保存原因。
- 每个非空 workflow 恰好一个队长（captain）；队长由当前对话主 Agent 担任，不通过 `startActivation` 启动，直接向用户生成最终回复。
- 领队（leader）与普通（worker）节点必须是真实 DSH 子 Agent（`ctx.subagents.startActivation`）；领队激活传 `maxDepth=2`，允许其通过 `subagent` + `wait_agent` 临时创建普通 Agent。
- 图方向是指令方向：`captain -> leader/worker`、`leader -> worker`；不允许连向队长、普通节点出边、领队直连领队，所有非队长节点必须从队长可达。
- 聊天调用只对主会话中用户直接发送的新消息触发（包括忙碌时的 steering 消息）；子 Agent 会话、非用户来源和已处理过的同一条消息不触发。
- `/workflow`：已有可用 workflow 时弹列表选择；没有时由当前模型生成并保存草稿、打开右侧栏预览、询问是否执行；不执行时保留草稿。
- 队长工具 `workflow_manage`：`save` 先写草稿，再主动询问是否使用修改后的版本；拒绝时保留草稿、不覆盖当前版本。
- 画布必须保持整张 SVG 矢量渲染；右侧栏预览复用同一矢量组件，样式表需在客户端插件级注入并随卸载清理。

## 目录约定

- `src/host/`：插件入口、存储与角色校验、模型目录、分层执行器、提示词、`/workflow` 命令、自动建流器、队长工具、UI 事件桥。
- `src/client/`：浏览器端单文件模块 `client.js`，由 DSH 客户端加载。
- `locale/`：插件元数据与界面语言文件。
- `assets/`：插件图标。
- `docs/`：索引、主文档、插件详情页与验证截图。
- `tests/`：Node 内置测试运行器测试。
- `scripts/`：一次性验证或维护脚本。
- `refs/`：参考资料。
- `data/`：样例数据。
- `.tmp/`：临时测试目录，可随时清空。

## 验证要求

- 修改后运行 `npm test` 和 `npm run check`。
- 安装/重载后用 `cordis_inspect` 或 `plugin_manager` 检查插件行、工具与槽位激活状态，并在真实 DSH 页面验证 SVG 画布、底部连线、角色限制、自动保存、`/workflow`、右侧栏预览与聊天调用。
- 未实际运行的验证不得写成已通过。

## GitHub 与 npm 同步发布

- 每次向 GitHub 的 `main` 分支推送更新时，必须同步发布 npm 包 `dsh-plugin-visual-workflow`，包括仅修改 README 或其他文档的更新。
- 发布前按语义化版本规则递增根目录 `package.json` 的版本号，将版本变更与本次更新一同提交。完成上述测试和检查后，从同一提交运行 `npm run build:npm`，核对构建输出中的版本、README 和资源，仅发布生成的公开包，保留根包的私有配置。
- 发布后核对 GitHub 远端提交、npm 官方源的 `latest` 版本和 `npx dsh-plugin-visual-workflow@latest --version` 的输出。若任一端失败或仍待审批，明确报告已完成的步骤、阻塞原因和待办事项，核验两端一致后才能报告同步完成。
