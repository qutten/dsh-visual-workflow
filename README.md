# 可视化 Workflow 插件

`@local/dsh-visual-workflow` 是 DeepSeek Harness 的本地插件：在左侧栏提供固定的 **Workflow** 入口，用画布编辑多 Agent 工作流，并在主会话每次收到用户新消息时询问是否使用。

![Workflow 画布](docs/images/workflow-editor.png)

## 功能

- 左侧栏固定入口，点击进入画布页面。
- 左侧固定项目与 workflow 列表，支持新建、切换、重命名（顶部名称输入框）和删除。
- 右上角悬浮窗“创建 Agent”；右键画布或节点也可创建。
- 节点拖动、画布平移、滚轮缩放、重置视图。
- 连线支持两种左键手势：从输出圆点拖到目标节点；先点输出圆点，再点目标节点。`Esc` 取消。
- 自动拦截会形成环的连线并提示。
- 右侧属性面板配置节点名称、指令、模型、思考等级；模型列表来自 DSH 当前可用目录。
- 项目内 `.dsh/workflows/<id>.json` 自动保存（500ms 防抖），仅有效图落盘；无效编辑在界面显示原因，不覆盖最后一个有效版本。
- 每次主会话收到用户直接发送的新消息（含忙碌时的 steering 消息）时，列出项目内可用 workflow，可选择其中一个或“不使用”。
- 选中 workflow 后按 DAG 并行运行真实 DSH 子 Agent：等待全部直接前驱、自动拼接原始任务与前驱输出、使用节点配置的模型和思考等级。
- 成功时把所有末端节点输出汇总给主 Agent 继续生成最终回复；节点失败时只阻断其下游，独立分支继续完成，失败与已完成结果一并交回主 Agent。

![聊天中运行 workflow](docs/images/chat-workflow-result.png)

## 安装

本项目已安装到当前 desktop profile。重新安装或在新 profile 安装时使用：

```text
plugin_manager action=install_bundle target="C:\Users\maipp\Pictures\插件"
```

安装后刷新 DSH 页面，左侧栏会出现 **Workflow** 入口。

## 开发与验证

```powershell
npm test
npm run check
```

当前结果：12 项 Node 测试全部通过；`npm run check` 通过；隔离 DSH Web 0.4.0-alpha.1 实例中的编辑器交互测试与聊天集成测试通过。

## 目录

- `src/host/`：宿主端入口、JSON 存储校验、模型目录、DAG 执行器。
- `src/client/`：浏览器端单文件模块 `client.js`。
- `locale/`、`assets/`：插件元数据与图标。
- `docs/`：导航、项目文档、插件详情页与验证截图。
- `tests/`：Node 内置测试运行器测试。
- `refs/`、`data/`、`scripts/`、`.tmp/`：参考资料、样例、脚本和临时目录。

详细说明见 [docs/索引.md](docs/索引.md) 与 [docs/项目文档.md](docs/项目文档.md)。
