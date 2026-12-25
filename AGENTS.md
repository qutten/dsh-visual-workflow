# 项目规则

本文件由 `~/.dsh/AGENTS.md` 细化而来，适用于当前项目 `C:\Users\maipp\Pictures\插件`。

## 目标

实现并维护 `@local/dsh-visual-workflow`：一个在 DeepSeek Harness 左侧栏提供固定入口的可视化 Workflow 插件，支持画布编辑、项目内 JSON 自动保存、每次用户新消息时询问是否使用，并按 DAG 并行运行真实 DSH 子 Agent。

## 硬性约束

- 所有生成物、临时文件、测试数据都留在本项目目录内，禁止写入 C 盘其他位置。
- Git 只跟踪源码、测试、文档与静态资源；`.dsh/`、`.tmp/`、`node_modules/` 等运行时或临时数据不提交。
- 不修改 DSH 安装目录，不修改 profile 的 `package.json` 或 `cordis.patch.yml`；安装和启用只通过 `plugin_manager`。
- 运行中的 DSH 版本是 `0.4.0-alpha.1`，接口以该版本的源码和 `cordis_inspect` 为准。
- 工作流文件只能位于项目内 `.dsh/workflows/*.json`，每个 workflow 一个 JSON。
- 只有有效图才会落盘；存在未填写指令、缺少模型、循环依赖等问题时保留磁盘上的最后一个有效版本，并在界面显示未保存原因。
- 聊天调用只对主会话中用户直接发送的新消息触发（包括忙碌时的 steering 消息）；子 Agent 会话、非用户来源和已处理过的同一条消息不触发。
- 节点运行必须是真实 DSH 子 Agent（`ctx.subagents.startActivation`），不是直接调用模型。
- 结果回流必须保留原始用户任务，并交给主 Agent 继续生成最终回复。

## 目录约定

- `src/host/`：宿主端插件入口、存储校验、模型目录、DAG 执行器。
- `src/client/`：浏览器端单文件模块 `client.js`，由 DSH 客户端加载。
- `locale/`：插件元数据与界面语言文件。
- `assets/`：插件图标。
- `docs/`：索引、主文档、插件详情页。
- `tests/`：Node 内置测试运行器测试。
- `scripts/`：一次性验证或维护脚本。
- `refs/`：参考资料。
- `data/`：样例数据。
- `.tmp/`：临时测试目录，可随时清空。

## 验证要求

- 修改后运行 `npm test` 和 `npm run check`。
- 安装后用 `cordis_inspect` 检查插件行激活状态，并在真实 DSH 页面验证侧栏入口、画布交互、自动保存和聊天调用。
- 未实际运行的验证不得写成已通过。
