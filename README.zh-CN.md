# 可视化 Workflow 插件

[English](README.md) · **简体中文**

`dsh-plugin-visual-workflow` 是 DeepSeek Harness 的插件：在左侧栏提供固定的 **Workflow** 入口，用 SVG 矢量画布编辑三级 Agent 工作流，并通过 `/workflow` 或普通新消息调用。

![Workflow 矢量画布](https://cdn.jsdelivr.net/npm/dsh-plugin-visual-workflow@1.0.0/docs/images/workflow-editor.png)

[查看编辑器原图](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/images/workflow-editor.png)

## 功能

- 左侧栏固定入口；左侧项目与 workflow 列表支持新建、切换、重命名和删除。
- **三级 Agent**：
  - **队长（captain）**：由当前对话的主 Agent 担任，直接面向用户汇报；每个非空 workflow 只允许一个队长，不会作为子 Agent 启动。
  - **领队（leader）**：真实 DSH 子 Agent，接受队长指令；先审阅固定普通 Agent 的汇报，再作为 `maxDepth=2` 的子 Agent 运行，可临时创建普通 Agent 协助，最后向队长提交报告。
  - **普通（worker）**：真实 DSH 子 Agent，向领队或队长负责，完成分配的职责并提交结果。
- **SVG 矢量画布**：节点、文字、角色徽标、端口、箭头、网格全部由单个 `<svg>` 绘制，缩放保持清晰。
- **创建入口**：右上角悬浮窗提供“创建队长 / 创建领队 / 创建普通 Agent”；右键画布或节点也可创建。已有队长时“创建队长”自动禁用。
- **连线**：每个节点右侧和底部各有一个输出圆点。可拖拽到目标节点，也可先点圆点再点目标节点；`Esc` 取消。
- **层级与 DAG 校验**：唯一队长、无环、普通节点无出边、不能连向队长、领队不能直连领队、所有非队长节点必须从队长可达。
- **属性面板**：配置角色、名称、指令、模型、思考等级；模型列表来自 DSH 当前可用目录。
- **自动保存**：项目内 `.dsh/workflows/<id>.json`（500ms 防抖），仅有效图落盘；无效编辑显示原因，不覆盖最后一个有效版本。
- **普通新消息调用**：主会话每次收到用户直接发送的新消息（含 steering）时弹出 workflow 列表，可选择其中一个或“不使用”。
- **`/workflow [任务]` 指令**：
  - 已有可用 workflow：弹出列表选择后立即执行。
  - 没有可用 workflow：由当前对话模型作为队长自动创建 workflow，保存草稿，打开右侧栏矢量预览，并询问是否执行；选择“保留草稿，暂不执行”会保留该 workflow。
- **队长工具 `workflow_manage`**：主 Agent（队长）可 `list` / `get` / `save` workflow。`save` 先静默写入 `.dsh/workflows/.drafts/` 草稿，再主动询问用户是否使用修改后的版本；批准后落盘并立即运行，拒绝则保留草稿、不覆盖当前版本。
- **执行与汇报**：固定普通 Agent 先并行运行并向领队汇报；领队随后运行并可动态创建临时普通 Agent；最终汇报交回主 Agent（队长），由队长直接生成用户可见的最终回复。失败会如实上报，独立分支继续执行。

![自动建流与右侧栏预览](https://cdn.jsdelivr.net/npm/dsh-plugin-visual-workflow@1.0.0/docs/images/chat-workflow-preview.png)

[查看右侧栏预览原图](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/images/chat-workflow-preview.png)

![队长（主 Agent）汇报最终结果](https://cdn.jsdelivr.net/npm/dsh-plugin-visual-workflow@1.0.0/docs/images/chat-workflow-result.png)

[查看最终汇报原图](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/images/chat-workflow-result.png)

## 安装

打开 DSH 的 **插件 → 添加插件**，粘贴以下 npm 包名并点击 **安装**。刷新页面后，左侧栏会出现 **Workflow** 入口。

~~~text
dsh-plugin-visual-workflow
~~~

如果镜像暂未同步，请切换到 npm 官方源。已安装本地开发版的用户请勿同时启用两个版本，它们使用相同的插件入口。

也可以在终端运行第一条命令查看安装指引。第二条命令将插件导出到新目录，复制输出的绝对路径到 DSH 的 **添加插件** 即可从本地安装。

~~~sh
npx dsh-plugin-visual-workflow@latest
npx dsh-plugin-visual-workflow@latest --extract ./workflow-plugin
~~~

npx 不修改 DSH 配置。安装和启用由 DSH 插件管理器完成。

## 开发与验证

```powershell
npm test
npm run check
```

运行 `npm run build:npm` 可在项目的 `.tmp/` 目录中生成发布包，终端会打印输出路径。

## 目录

- `src/host/`：插件入口、存储与角色校验、模型目录、分层执行器、提示词、`/workflow` 命令、自动建流器、队长工具、UI 事件桥。
- `src/client/`：浏览器端单文件模块 `client.js`（SVG 画布、三级角色、右侧栏预览、UI 桥）。
- `locale/`、`assets/`：插件元数据与图标。
- `docs/`：导航、项目文档、插件详情页与验证截图。
- `tests/`：Node 内置测试运行器测试。
- `refs/`、`data/`、`scripts/`、`.tmp/`：参考资料、样例、脚本和临时目录。

详细说明见 [docs/索引.md](docs/索引.md) 与 [docs/项目文档.md](docs/项目文档.md)。
