# Visual Workflow for DeepSeek Harness

**English** · [简体中文](https://github.com/qutten/dsh-visual-workflow/blob/main/README.zh-CN.md)

Design a team of DSH agents on an SVG canvas, then run it from chat with `/workflow`. Your current agent coordinates the team and delivers the final answer in the same conversation.

![Workflow editor showing agents and their connections on the SVG canvas](https://cdn.jsdelivr.net/npm/dsh-plugin-visual-workflow@1.0.0/docs/images/workflow-editor.png)

[View the editor screenshot on GitHub](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/images/workflow-editor.png)

## Installation

Open **Plugins → Add plugin** in DSH, paste the [npm package](https://www.npmjs.com/package/dsh-plugin-visual-workflow) name below, and click **Install**. Refresh DSH and select **Workflow** in the left sidebar.

~~~text
dsh-plugin-visual-workflow
~~~

If your mirror hasn't synced yet, select the official npm registry. Enable only one copy of the plugin per profile. The local development build and the npm package share the same sidebar entry.

To see the installation instructions, run the first command. To install from a local directory, run the second command and paste the printed path into **Add plugin**. Choose a directory that doesn't already exist.

~~~sh
npx dsh-plugin-visual-workflow@latest
npx dsh-plugin-visual-workflow@latest --extract ./workflow-plugin
~~~

DSH's plugin manager handles installation and activation. The CLI leaves your DSH configuration unchanged.

## Run a workflow

Enter a task in the main conversation. For example, try the following command.

~~~text
/workflow Review this change for regressions and suggest tests for the highest-risk cases.
~~~

If the project has runnable workflows, select one to run it. Otherwise, the current model creates a draft and opens a preview in the right sidebar. You can run it immediately or keep it for later.

![Generated workflow in the right sidebar while the user decides whether to run it](https://cdn.jsdelivr.net/npm/dsh-plugin-visual-workflow@1.0.0/docs/images/chat-workflow-preview.png)

[View the preview screenshot on GitHub](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/images/chat-workflow-preview.png)

When a workflow is available, you can also choose one or skip it when sending a new message, including a follow-up while the agent is busy. Only direct user messages in the main conversation trigger the prompt.

## Design your team

Select a project in **Workflow** to create, rename, switch, or delete workflows. Use the top-right controls or right-click the canvas to add agents. Set each agent’s name, role, instructions, model, and reasoning effort in the properties panel.

| Role | Responsibilities | Can assign work to |
| --- | --- | --- |
| Captain | The main agent in the current conversation coordinates the team and answers you directly. | Leaders and workers |
| Leader | A DSH subagent reviews its workers’ reports and sends a summary to the captain. With `maxDepth=2` it can call `subagent` and `wait_agent` for temporary help when available. | Workers |
| Worker | A DSH subagent completes a specific assignment and reports to its supervisor. | No other agents |

Drag from a node’s right or bottom port to a target, or click the port and then the target. Press **Esc** to cancel. Each nonempty workflow needs one captain. Every other node must be reachable from the captain, and connections cannot form cycles.

Workers can run in parallel. Leaders review their assigned workers’ results before reporting back. If one branch fails, independent branches continue and the captain receives the failure details.

![The captain reports the team’s results in the main conversation](https://cdn.jsdelivr.net/npm/dsh-plugin-visual-workflow@1.0.0/docs/images/chat-workflow-result.png)

[View the final report screenshot on GitHub](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/images/chat-workflow-result.png)

## Saving and approval

After 500 ms without edits, the editor saves each valid workflow to `.dsh/workflows/<id>.json` in the project. If validation fails, the editor shows the reason and keeps the last valid file intact.

The captain can list, read, and edit workflows with `workflow_manage`. A save request writes a draft to `.dsh/workflows/.drafts/` and asks for approval. Approving applies the changes and runs the current task. Declining keeps the draft and leaves the runnable version unchanged.

## Development

Use Node.js 22.19.0 or later. The plugin targets DSH 0.4.0-alpha.1.

~~~sh
npm test
npm run check
npm run build:npm
~~~

The build prints the path to the npm bundle under `.tmp/`. The local development package keeps its original ID.

- `src/host/` contains workflow storage, validation, model selection, execution, commands, and the UI event bridge.
- `src/client/client.js` renders the editor and the right-sidebar preview.
- `locale/` and `assets/` contain localized metadata and the plugin icon.
- `tests/` contains the Node.js test suite.

See the [documentation index](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/索引.md) and [project guide](https://github.com/qutten/dsh-visual-workflow/blob/main/docs/项目文档.md) in Simplified Chinese.
