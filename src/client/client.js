window.__ModuleLoader__.load({
  id: '@local/dsh-visual-workflow',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const NODE_W = 236
    const NODE_H = 118
    const PROJECT_STORAGE_KEY = 'dsh.visual-workflow.project'
    const ROLES = ['captain', 'leader', 'worker']
    const WORKFLOW_PREVIEW_ID = '@local/dsh-visual-workflow/preview'
    const WORKFLOW_PREVIEW_KIND = 'visual-workflow-preview'

    const ZH = {
      title: 'Workflow',
      project: '项目',
      workflows: '工作流',
      newWorkflow: '新建工作流',
      refresh: '刷新',
      delete: '删除',
      confirmDelete: '确认删除',
      cancel: '取消',
      save: '重试保存',
      saved: '已保存',
      saving: '保存中…',
      dirty: '有未保存的修改',
      unsaved: '未保存',
      saveFailed: '未保存：{message}',
      namePlaceholder: '工作流名称',
      createAgent: '创建 Agent',
      addAgent: '添加 Agent',
      createAgentHint: '右键画布也可以创建',
      role: '角色',
      roleCaptain: '队长',
      roleLeader: '领队',
      roleWorker: '普通',
      createCaptain: '创建队长',
      createLeader: '创建领队',
      createWorker: '创建普通 Agent',
      roleCaptainHint: '队长就是当前对话的主 Agent，直接向用户汇报；每个 workflow 只允许一个队长，不会作为子 Agent 运行。',
      roleLeaderHint: '领队接受队长指令，管理固定普通 Agent，也可在运行时临时创建普通 Agent。',
      roleWorkerHint: '普通 Agent 向领队或队长负责，完成分配的任务并提交报告。',
      captainExists: '这个 workflow 已经有一个队长，只允许创建一个',
      captainRequired: '工作流需要一个队长节点',
      captainOnlyOne: '一个工作流只能有一个队长节点',
      roleInvalid: '节点「{name}」缺少有效角色',
      edgeToCaptain: '不能连线到队长「{name}」：队长由当前主 Agent 担任',
      workerNoOutgoing: '普通 Agent「{name}」不能作为连线起点，只能向领队或队长负责',
      leaderToLeader: '领队「{name}」不能直接连接另一个领队，请连接到普通 Agent',
      nodeUnreachable: '节点「{name}」未连接到队长，无法接受队长指令',
      roleCounts: '队长 {captain} · 领队 {leader} · 普通 {worker}',
      previewTitle: 'Workflow 预览',
      previewLoading: '加载 workflow 预览中…',
      previewLoadFailed: '预览加载失败：{message}',
      previewHint: '这是刚生成的 workflow。请在对话中的确认卡片里选择是否执行。',
      previewEmpty: '这个 workflow 还没有节点',
      agentConfig: 'Agent 配置',
      close: '关闭',
      name: '名称',
      instruction: '指令',
      instructionPlaceholder: '描述这个 Agent 的职责、输入和期望输出…',
      model: '模型',
      thinking: '思考等级',
      thinkingDefault: '模型默认',
      thinkingUnsupported: '该模型没有可配置的思考等级',
      deleteAgent: '删除这个 Agent',
      edgeConfig: '连线',
      deleteEdge: '删除这条连线',
      connectHint: '拖动到目标 Agent，或点击后再点击目标 Agent',
      linkHint: '点击目标 Agent 完成连线，按 Esc 取消',
      linkSelf: '不能把 Agent 连接到自身',
      linkDuplicate: '这两个 Agent 已经连接',
      linkCycle: '不能创建循环依赖',
      canvasEmptyTitle: '画布是空的',
      canvasEmptyHint: '点击右上角“创建 Agent”，或右键画布创建第一个 Agent。',
      agentDefaultName: 'Agent {n}',
      workflowDefaultName: '未命名工作流',
      nodeCount: '{count} 个 Agent',
      invalidWorkflow: '无效',
      modelUnavailable: '当前模型不可用（{provider} / {model}）',
      effortUnavailable: '当前等级不可用（{effort}）',
      modelsLoading: '模型加载中…',
      noModels: '当前没有可用模型',
      instructionEmpty: '未填写指令',
      loadFailed: '加载失败：{message}',
      projectLoadFailed: '项目加载失败：{message}',
      noProject: '没有可用项目',
      noProjectHint: '请先在 DSH 中打开或创建一个工作区。',
      noWorkflow: '还没有工作流',
      noWorkflowHint: '点击“新建工作流”，或直接在画布右上角创建 Agent。',
      resetView: '重置视图',
      arrange: '一键整理',
      fixUnsavedFirst: '请先修正未保存的问题',
      loading: '加载中…',
      workflowListEmpty: '这个项目还没有 workflow',
      workflowListEmptyHint: '新建一个，然后在画布上创建 Agent 并连接它们。',
      edgeArrow: '→',
    }

    const EN = {
      title: 'Workflow',
      project: 'Project',
      workflows: 'Workflows',
      newWorkflow: 'New workflow',
      refresh: 'Refresh',
      delete: 'Delete',
      confirmDelete: 'Confirm delete',
      cancel: 'Cancel',
      save: 'Retry save',
      saved: 'Saved',
      saving: 'Saving…',
      dirty: 'Unsaved changes',
      unsaved: 'Not saved',
      saveFailed: 'Not saved: {message}',
      namePlaceholder: 'Workflow name',
      createAgent: 'Create Agent',
      addAgent: 'Add Agent',
      createAgentHint: 'Right-click the canvas to create one too',
      role: 'Role',
      roleCaptain: 'Captain',
      roleLeader: 'Leader',
      roleWorker: 'Worker',
      createCaptain: 'Create Captain',
      createLeader: 'Create Leader',
      createWorker: 'Create Worker',
      roleCaptainHint: 'The Captain is the current main Agent and reports directly to you. Each workflow allows one Captain and never spawns it as a subagent.',
      roleLeaderHint: 'A Leader takes the Captain’s instruction, manages fixed Workers, and may create temporary Workers at runtime.',
      roleWorkerHint: 'A Worker reports to a Leader or the Captain and completes the assigned task.',
      captainExists: 'This workflow already has a Captain; only one is allowed',
      captainRequired: 'The workflow needs a Captain node',
      captainOnlyOne: 'A workflow can contain only one Captain node',
      roleInvalid: 'Node “{name}” has no valid role',
      edgeToCaptain: 'Cannot connect to Captain “{name}”: the main Agent is the Captain',
      workerNoOutgoing: 'Worker “{name}” cannot be a connection source; it reports to a Leader or Captain',
      leaderToLeader: 'Leader “{name}” cannot connect directly to another Leader; connect to a Worker',
      nodeUnreachable: 'Node “{name}” is not connected from the Captain and cannot receive instructions',
      roleCounts: 'Captain {captain} · Leader {leader} · Worker {worker}',
      previewTitle: 'Workflow preview',
      previewLoading: 'Loading workflow preview…',
      previewLoadFailed: 'Preview failed to load: {message}',
      previewHint: 'This is the newly generated workflow. Choose whether to run it in the confirmation card in the conversation.',
      previewEmpty: 'This workflow has no nodes yet',
      agentConfig: 'Agent settings',
      close: 'Close',
      name: 'Name',
      instruction: 'Instruction',
      instructionPlaceholder: 'Describe this Agent’s role, inputs, and expected output…',
      model: 'Model',
      thinking: 'Thinking level',
      thinkingDefault: 'Model default',
      thinkingUnsupported: 'This model exposes no thinking-level options',
      deleteAgent: 'Delete this Agent',
      edgeConfig: 'Connection',
      deleteEdge: 'Delete this connection',
      connectHint: 'Drag to a target Agent, or click this port and then click a target Agent',
      linkHint: 'Click a target Agent to connect. Press Esc to cancel.',
      linkSelf: 'An Agent cannot connect to itself',
      linkDuplicate: 'These Agents are already connected',
      linkCycle: 'This would create a cycle',
      canvasEmptyTitle: 'The canvas is empty',
      canvasEmptyHint: 'Click “Create Agent” at the top right, or right-click the canvas.',
      agentDefaultName: 'Agent {n}',
      workflowDefaultName: 'Untitled workflow',
      nodeCount: '{count} Agents',
      invalidWorkflow: 'Invalid',
      modelUnavailable: 'Current model unavailable ({provider} / {model})',
      effortUnavailable: 'Current level unavailable ({effort})',
      modelsLoading: 'Loading models…',
      noModels: 'No models available',
      instructionEmpty: 'No instruction yet',
      loadFailed: 'Load failed: {message}',
      projectLoadFailed: 'Project load failed: {message}',
      noProject: 'No project available',
      noProjectHint: 'Open or create a workspace in DSH first.',
      noWorkflow: 'No workflows yet',
      noWorkflowHint: 'Create a workflow, or create an Agent from the top-right of the canvas.',
      resetView: 'Reset view',
      arrange: 'Auto arrange',
      fixUnsavedFirst: 'Fix the unsaved problems first',
      loading: 'Loading…',
      workflowListEmpty: 'This project has no workflows yet',
      workflowListEmptyHint: 'Create one, then add and connect Agents on the canvas.',
      edgeArrow: '→',
    }

    const CSS = `
.wf-root{position:relative;display:flex;width:100%;height:100%;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,inherit);font-size:13px;line-height:1.45}
.wf-root *{box-sizing:border-box}
.wf-root button,.wf-root input,.wf-root select,.wf-root textarea{font:inherit}
.wf-sidebar{width:224px;flex:0 0 224px;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);border-right:1px solid var(--dsw-alias-border-l1)}
.wf-side-head{padding:14px 12px 10px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.wf-label{font-size:11px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-secondary)}
.wf-side-title-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 12px 4px}
.wf-side-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.wf-select,.wf-input,.wf-textarea{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:7px 9px;outline:none;transition:border-color .15s,box-shadow .15s}
.wf-select{height:34px;padding-top:0;padding-bottom:0}
.wf-textarea{resize:vertical;min-height:128px;line-height:1.55}
.wf-select:focus,.wf-input:focus,.wf-textarea:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 20%,transparent)}
.wf-select:disabled{opacity:.55;cursor:not-allowed}
.wf-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,color .15s}
.wf-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.wf-btn-primary{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,var(--dsw-alias-bg-layer-1));font-weight:600}
.wf-btn-primary:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 25%,var(--dsw-alias-bg-layer-1))}
.wf-btn-ghost{border-color:transparent;color:var(--dsw-alias-label-secondary)}
.wf-btn-danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--dsw-alias-border-l1));color:var(--dsw-alias-state-error-primary)}
.wf-btn-danger:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.wf-btn-xs{min-height:24px;padding:2px 7px;font-size:11px;border-radius:6px}
.wf-btn-block{width:100%}
.wf-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:0 0 28px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.wf-icon-btn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.wf-list{flex:1;min-height:0;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:4px}
.wf-list-item{display:flex;align-items:center;gap:4px;min-height:42px;padding:6px 4px 6px 10px;border:1px solid transparent;border-radius:8px;cursor:pointer;outline:none}
.wf-list-item:hover{background:var(--dsw-alias-bg-layer-2)}
.wf-list-item:focus-visible{box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent)}
.wf-list-item.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 13%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 40%,var(--dsw-alias-border-l1))}
.wf-list-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.wf-list-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.wf-list-meta{font-size:10px;color:var(--dsw-alias-label-secondary)}
.wf-list-meta.is-invalid{color:var(--dsw-alias-state-warn-primary)}
.wf-list-delete{opacity:0}
.wf-list-item:hover .wf-list-delete,.wf-list-item:focus-within .wf-list-delete{opacity:1}
.wf-list-confirm{display:flex;align-items:center;gap:2px}
.wf-side-foot{padding:8px;border-top:1px solid var(--dsw-alias-border-l1)}
.wf-side-empty{padding:14px 6px;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.55}
.wf-main{flex:1;min-width:0;min-height:0;display:flex}
.wf-workspace{flex:1;min-width:0;min-height:0;display:flex}
.wf-canvas-wrap{position:relative;flex:1;min-width:0;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base)}
.wf-canvas-svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:hidden;cursor:grab;background:var(--dsw-alias-bg-base);touch-action:none;user-select:none}
.wf-canvas-svg:active{cursor:grabbing}
.wf-grid-dot{fill:color-mix(in srgb,var(--dsw-alias-border-l2) 62%,transparent)}
.wf-node{cursor:grab;pointer-events:auto;user-select:none;touch-action:none}
.wf-node .wf-port{pointer-events:auto}
.wf-node:active{cursor:grabbing}
.wf-node-box{fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.2;transition:stroke .15s,stroke-width .15s}
.wf-node:hover .wf-node-box{stroke:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l2))}
.wf-node.is-selected .wf-node-box{stroke:var(--dsw-alias-brand-primary);stroke-width:2.2}
.wf-node.is-incomplete .wf-node-box{stroke:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 65%,var(--dsw-alias-border-l2))}
.wf-node-dot{fill:var(--dsw-alias-brand-primary)}
.wf-node[data-role="captain"] .wf-node-dot{fill:#e6a23c}
.wf-node[data-role="leader"] .wf-node-dot{fill:#4f9cf9}
.wf-node[data-role="worker"] .wf-node-dot{fill:var(--dsw-alias-brand-primary)}
.wf-node-role-bg{fill:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 86%,transparent);stroke:color-mix(in srgb,var(--dsw-alias-border-l2) 70%,transparent);stroke-width:.8}
.wf-node[data-role="captain"] .wf-node-role-bg{fill:color-mix(in srgb,#e6a23c 18%,var(--dsw-alias-bg-layer-1));stroke:color-mix(in srgb,#e6a23c 45%,var(--dsw-alias-border-l1))}
.wf-node[data-role="leader"] .wf-node-role-bg{fill:color-mix(in srgb,#4f9cf9 16%,var(--dsw-alias-bg-layer-1));stroke:color-mix(in srgb,#4f9cf9 42%,var(--dsw-alias-border-l1))}
.wf-node-role{font-size:10px;font-weight:600;fill:var(--dsw-alias-label-primary);letter-spacing:.02em}
.wf-node-name{font-size:13px;font-weight:600;fill:var(--dsw-alias-label-primary)}
.wf-node-sub{font-size:10px;fill:var(--dsw-alias-label-secondary)}
.wf-node-body{font-size:11px;fill:var(--dsw-alias-label-secondary)}
.wf-node-body.is-empty{fill:var(--dsw-alias-state-warn-primary);font-style:italic}
.wf-port{fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:2;cursor:crosshair;transition:stroke .12s,fill .12s}
.wf-port-in{pointer-events:none}
.wf-port-out:hover,.wf-port-out.is-pending,.wf-port-bottom:hover,.wf-port-bottom.is-pending{stroke:var(--dsw-alias-brand-primary);fill:color-mix(in srgb,var(--dsw-alias-brand-primary) 24%,var(--dsw-alias-bg-layer-1))}
.wf-port-out.is-pending,.wf-port-bottom.is-pending{fill:var(--dsw-alias-brand-primary)}
.wf-edge{fill:none;stroke:var(--dsw-alias-border-l2);stroke-width:2;stroke-linecap:round}
.wf-edge.is-selected{stroke:var(--dsw-alias-brand-primary);stroke-width:2.5}
.wf-edge-pending{stroke:var(--dsw-alias-brand-primary);stroke-width:2;stroke-dasharray:6 5}
.wf-edge-hit{fill:none;stroke:transparent;stroke-width:16;pointer-events:stroke;cursor:pointer}
.wf-edge-arrow{fill:var(--dsw-alias-border-l2)}
.wf-edge-arrow.is-selected{fill:var(--dsw-alias-brand-primary)}
.wf-toolbar{position:absolute;top:12px;left:12px;z-index:20;display:flex;align-items:center;gap:6px;max-width:calc(100% - 222px);padding:5px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 93%,transparent);box-shadow:0 6px 18px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.wf-workflow-name{min-width:110px;max-width:240px;flex:1;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font-weight:600;padding:4px 6px;outline:none}
.wf-workflow-name:hover{border-color:var(--dsw-alias-border-l1)}
.wf-workflow-name:focus{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-base)}
.wf-save{display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:210px;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wf-save-dot{width:6px;height:6px;flex:0 0 6px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.wf-save.is-saved .wf-save-dot{background:var(--dsw-alias-state-success-primary)}
.wf-save.is-saving .wf-save-dot{background:var(--dsw-alias-state-warn-primary)}
.wf-save.is-dirty .wf-save-dot{background:var(--dsw-alias-state-warn-primary)}
.wf-save.is-error{color:var(--dsw-alias-state-error-primary)}
.wf-save.is-error .wf-save-dot{background:var(--dsw-alias-state-error-primary)}
.wf-float{position:absolute;top:12px;right:12px;z-index:20;width:188px;padding:10px;display:flex;flex-direction:column;gap:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 93%,transparent);box-shadow:0 8px 24px color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.wf-float-title{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);letter-spacing:.03em}
.wf-float-hint{font-size:10px;color:var(--dsw-alias-label-secondary);text-align:center;line-height:1.4}
.wf-role-buttons{display:flex;flex-direction:column;gap:6px}
.wf-role-btn{justify-content:flex-start}
.wf-role-btn:disabled{opacity:.42;cursor:not-allowed}
.wf-role-dot{width:8px;height:8px;flex:0 0 8px;border-radius:50%;background:var(--dsw-alias-brand-primary)}
.wf-role-dot.is-captain{background:#e6a23c}
.wf-role-dot.is-leader{background:#4f9cf9}
.wf-role-dot.is-worker{background:var(--dsw-alias-brand-primary)}
.wf-empty-canvas{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px;text-align:center;pointer-events:none;color:var(--dsw-alias-label-secondary)}
.wf-empty-canvas h3{margin:0;font-size:16px;font-weight:600;color:var(--dsw-alias-label-primary)}
.wf-empty-canvas p{margin:0;max-width:360px;font-size:12px;line-height:1.6}
.wf-link-hint{position:absolute;top:66px;left:50%;transform:translateX(-50%);z-index:18;padding:6px 12px;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l1));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,var(--dsw-alias-bg-layer-1));font-size:11px;color:var(--dsw-alias-label-primary);white-space:nowrap;box-shadow:0 4px 14px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);pointer-events:none}
.wf-inspector{width:320px;flex:0 0 320px;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);border-left:1px solid var(--dsw-alias-border-l1)}
.wf-inspector-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 12px 10px 16px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.wf-inspector-title{font-size:13px;font-weight:600}
.wf-inspector-body{flex:1;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px}
.wf-field{display:flex;flex-direction:column;gap:5px}
.wf-field-label{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.wf-field-hint{font-size:10px;color:var(--dsw-alias-label-secondary);line-height:1.45}
.wf-inspector-foot{padding:12px 16px 14px;border-top:1px solid var(--dsw-alias-border-l1)}
.wf-inspector-foot .wf-btn{width:100%}
.wf-edge-summary{padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-base);font-size:12px;line-height:1.6;word-break:break-word}
.wf-empty-main,.wf-empty-page{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:32px;text-align:center;color:var(--dsw-alias-label-secondary)}
.wf-empty-main h2,.wf-empty-page h2{margin:0;font-size:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.wf-empty-main p,.wf-empty-page p{margin:0;max-width:380px;font-size:12px;line-height:1.6}
.wf-empty-actions{display:flex;align-items:center;gap:8px;margin-top:4px}
.wf-context-backdrop{position:fixed;inset:0;z-index:1000}
.wf-context-menu{position:fixed;z-index:1001;min-width:190px;padding:4px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-overlay);box-shadow:0 12px 32px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent)}
.wf-context-item{display:flex;align-items:center;gap:8px;width:100%;padding:7px 9px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer;font-size:12px}
.wf-context-item:hover{background:var(--dsw-alias-bg-layer-2)}
.wf-context-item:disabled{opacity:.45;cursor:not-allowed;background:transparent}
.wf-context-item.is-danger{color:var(--dsw-alias-state-error-primary)}
.wf-toast{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:30;max-width:min(520px,calc(100% - 32px));padding:8px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.45;text-align:center;box-shadow:0 8px 24px color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);pointer-events:none}
.wf-toast.is-error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-border-l1));color:var(--dsw-alias-state-error-primary)}
.wf-preview{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,inherit);font-size:13px;line-height:1.45;overflow:hidden}
.wf-preview *{box-sizing:border-box}
.wf-preview-head{padding:14px 16px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.wf-preview-name{font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wf-preview-desc{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:4px;line-height:1.5}
.wf-preview-meta{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:6px}
.wf-preview-canvas{flex:1;min-height:0;padding:12px;display:flex;flex-direction:column;gap:8px;overflow:auto}
.wf-preview-svg{width:100%;min-height:300px;flex:1;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-base)}
.wf-preview-hint{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.5}
.wf-preview-empty{flex:1;display:flex;align-items:center;justify-content:center;padding:24px;color:var(--dsw-alias-label-secondary);font-size:12px;text-align:center}
.wf-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
`

    function shortId() {
      try {
        if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
          return globalThis.crypto.randomUUID().slice(0, 8)
        }
      } catch {
        // Fall back to a random suffix below.
      }
      return Math.random().toString(36).slice(2, 10)
    }

    function clamp(value, min, max) {
      return Math.max(min, Math.min(max, value))
    }

    function basename(input) {
      const parts = String(input || '').split(/[\\/]/).filter(Boolean)
      return parts.length > 0 ? parts[parts.length - 1] : String(input || '')
    }

    function cloneWorkflowForSave(workflow) {
      return {
        version: 1,
        id: workflow.id,
        name: workflow.name,
        description: workflow.description || '',
        nodes: (workflow.nodes || []).map(node => ({
          id: node.id,
          name: node.name,
          role: node.role || 'worker',
          instruction: node.instruction,
          provider: node.provider,
          model: node.model,
          reasoningEffort: node.reasoningEffort || null,
          position: { x: node.position.x, y: node.position.y },
        })),
        edges: (workflow.edges || []).map(edge => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          sourcePort: edge.sourcePort === 'bottom' ? 'bottom' : 'right',
        })),
        viewport: {
          x: workflow.viewport?.x ?? 0,
          y: workflow.viewport?.y ?? 0,
          zoom: workflow.viewport?.zoom ?? 1,
        },
        createdAt: workflow.createdAt || null,
        updatedAt: workflow.updatedAt || null,
        fileName: workflow.fileName || null,
      }
    }

    function translateFallback(key, vars) {
      const template = ZH[key] ?? key
      return String(template).replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ''))
    }

    function roleLabelFor(t, role) {
      const tr = typeof t === 'function' ? t : translateFallback
      if (role === 'captain') return tr('roleCaptain')
      if (role === 'leader') return tr('roleLeader')
      return tr('roleWorker')
    }

    function roleCounts(workflow) {
      const counts = { captain: 0, leader: 0, worker: 0 }
      for (const node of workflow?.nodes || []) {
        if (Object.prototype.hasOwnProperty.call(counts, node.role)) counts[node.role] += 1
      }
      return counts
    }

    function workflowHasRole(workflow, role) {
      return Boolean((workflow?.nodes || []).some(node => node.role === role))
    }

    function validateWorkflowClient(workflow, translate) {
      const tr = typeof translate === 'function' ? translate : translateFallback
      const errors = []
      if (!workflow || typeof workflow !== 'object') return { ok: false, errors: ['workflow 数据无效'] }
      if (!String(workflow.name || '').trim()) errors.push('工作流名称不能为空')
      const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : []
      const edges = Array.isArray(workflow.edges) ? workflow.edges : []
      const nodeById = new Map()
      let captainCount = 0
      for (let index = 0; index < nodes.length; index += 1) {
        const node = nodes[index]
        const label = String(node.name || node.id || `第 ${index + 1} 个节点`).trim()
        if (!node.id) errors.push(`节点「${label}」缺少 ID`)
        else if (nodeById.has(node.id)) errors.push(`节点 ID 重复：${node.id}`)
        else nodeById.set(node.id, node)
        if (!String(node.name || '').trim()) errors.push(`节点「${label}」缺少名称`)
        if (!String(node.instruction || '').trim()) errors.push(`节点「${label}」缺少指令`)
        if (!node.provider?.trim()) errors.push(`节点「${label}」缺少模型供应商`)
        if (!node.model?.trim()) errors.push(`节点「${label}」缺少模型`)
        if (!ROLES.includes(node.role)) errors.push(tr('roleInvalid', { name: label }))
        if (node.role === 'captain') captainCount += 1
        if (!node.position || !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) {
          errors.push(`节点「${label}」缺少有效坐标`)
        }
      }
      if (nodes.length > 0) {
        if (captainCount === 0) errors.push(tr('captainRequired'))
        if (captainCount > 1) errors.push(tr('captainOnlyOne'))
      }
      const seenEdges = new Set()
      const edgeIds = new Set()
      const adjacency = new Map([...nodeById.keys()].map(id => [id, []]))
      const indegree = new Map([...nodeById.keys()].map(id => [id, 0]))
      for (let index = 0; index < edges.length; index += 1) {
        const edge = edges[index]
        if (edge.id && edgeIds.has(edge.id)) errors.push(`连线 ID 重复：${edge.id}`)
        edgeIds.add(edge.id)
        const label = edge.id || `第 ${index + 1} 条连线`
        if (!edge.source || !edge.target) {
          errors.push(`连线「${label}」缺少起点或终点`)
          continue
        }
        if (!nodeById.has(edge.source)) errors.push(`连线「${label}」的起点节点不存在`)
        if (!nodeById.has(edge.target)) errors.push(`连线「${label}」的终点节点不存在`)
        if (edge.source === edge.target) errors.push('不能把 Agent 连接到自身')
        const key = `${edge.source}\u0000${edge.target}`
        if (seenEdges.has(key)) errors.push('同一对节点之间不能重复连线')
        seenEdges.add(key)
        const sourceNode = nodeById.get(edge.source)
        const targetNode = nodeById.get(edge.target)
        if (sourceNode && targetNode) {
          if (targetNode.role === 'captain') {
            errors.push(tr('edgeToCaptain', { name: targetNode.name || targetNode.id }))
          } else if (sourceNode.role === 'worker') {
            errors.push(tr('workerNoOutgoing', { name: sourceNode.name || sourceNode.id }))
          } else if (sourceNode.role === 'leader' && targetNode.role === 'leader') {
            errors.push(tr('leaderToLeader', { name: sourceNode.name || sourceNode.id }))
          }
        }
        if (adjacency.has(edge.source) && adjacency.has(edge.target) && edge.source !== edge.target) {
          adjacency.get(edge.source).push(edge.target)
          indegree.set(edge.target, (indegree.get(edge.target) || 0) + 1)
        }
      }
      if (captainCount === 1) {
        const captain = nodes.find(node => node.role === 'captain')
        const reached = new Set([captain.id])
        const reachQueue = [captain.id]
        for (const id of reachQueue) {
          for (const target of adjacency.get(id) || []) {
            if (!reached.has(target)) {
              reached.add(target)
              reachQueue.push(target)
            }
          }
        }
        for (const node of nodes) {
          if (node.role !== 'captain' && node.id && !reached.has(node.id)) {
            errors.push(tr('nodeUnreachable', { name: node.name || node.id }))
          }
        }
      }
      const queue = []
      for (const [id, count] of indegree) if (count === 0) queue.push(id)
      for (const id of queue) {
        for (const target of adjacency.get(id) || []) {
          const next = (indegree.get(target) || 0) - 1
          indegree.set(target, next)
          if (next === 0) queue.push(target)
        }
      }
      if (queue.length !== nodeById.size) errors.push('工作流存在循环依赖，不能有环')
      return { ok: errors.length === 0, errors }
    }

    function wouldCreateCycle(workflow, sourceId, targetId) {
      const outgoing = new Map()
      for (const { source, target } of workflow.edges) {
        if (!outgoing.has(source)) outgoing.set(source, [])
        outgoing.get(source).push(target)
      }
      const seen = new Set([targetId])
      for (const id of seen) {
        if (id === sourceId) return true
        for (const child of outgoing.get(id) ?? []) seen.add(child)
      }
      return false
    }

    function isNodeComplete(node) {
      return Boolean(
        node
        && String(node.name || '').trim()
        && String(node.instruction || '').trim()
        && node.provider?.trim()
        && node.model?.trim()
        && ROLES.includes(node.role),
      )
    }

    async function apiRequest(path, options = {}) {
      const response = await fetch(`api/workflow/${path}`, {
        credentials: 'same-origin',
        ...options,
      })
      const raw = await response.text()
      let data = null
      try {
        data = raw ? JSON.parse(raw) : null
      } catch {
        throw new Error(`HTTP ${response.status}: ${raw.slice(0, 160)}`)
      }
      if (!response.ok) {
        const message = data?.errors?.[0] || data?.error || `HTTP ${response.status}`
        const error = new Error(message)
        error.status = response.status
        error.data = data
        throw error
      }
      return data
    }

    function apiGet(path) {
      return apiRequest(path, { method: 'GET', headers: { accept: 'application/json' } })
    }

    function apiPost(path, body) {
      return apiRequest(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      })
    }

    function Svg({ size = 16, children, className }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        className,
        'aria-hidden': 'true',
      }, children)
    }

    function WorkflowIcon({ size = 18 }) {
      return h(Svg, { size }, [
        h('rect', { key: 'a', x: 2.5, y: 4, width: 6, height: 6, rx: 1.6 }),
        h('rect', { key: 'b', x: 15.5, y: 3, width: 6, height: 6, rx: 1.6 }),
        h('rect', { key: 'c', x: 15.5, y: 15, width: 6, height: 6, rx: 1.6 }),
        h('path', { key: 'd', d: 'M8.5 7h3.2c1.6 0 2.3.8 2.3 2.3V17c0 1 .6 1.5 1.5 1.5' }),
        h('path', { key: 'e', d: 'M8.5 7h7' }),
      ])
    }

    function PlusIcon({ size = 16 }) {
      return h(Svg, { size }, [h('path', { key: 'p', d: 'M12 5v14M5 12h14' })])
    }

    function TrashIcon({ size = 15 }) {
      return h(Svg, { size }, [
        h('path', { key: 'a', d: 'M4 7h16M9 7V4.5h6V7M7 7l.8 12h8.4L17 7M10 11v4M14 11v4' }),
      ])
    }

    function CloseIcon({ size = 16 }) {
      return h(Svg, { size }, [h('path', { key: 'x', d: 'M6 6l12 12M18 6L6 18' })])
    }

    function RefreshIcon({ size = 15 }) {
      return h(Svg, { size }, [
        h('path', { key: 'a', d: 'M20 7v5h-5M4 17v-5h5' }),
        h('path', { key: 'b', d: 'M6.2 8.3A7 7 0 0118.7 10M17.8 15.7A7 7 0 015.3 14' }),
      ])
    }

    function ArrangeIcon({ size = 15 }) {
      return h(Svg, { size }, h('path', {
        d: 'M9 3h6v5H9zM2 16h7v5H2zM15 16h7v5h-7zM12 8v4M5.5 16v-4h13v4',
      }))
    }

    function FitIcon({ size = 15 }) {
      return h(Svg, { size }, [
        h('path', { key: 'a', d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' }),
      ])
    }

    function arrangeNodes(nodes, edges) {
      const gapX = 84
      const gapY = 64
      const byId = new Map(nodes.map(node => [node.id, node]))
      const outgoing = new Map(nodes.map(node => [node, []]))
      for (const edge of edges) {
        const parent = byId.get(edge.source)
        const child = byId.get(edge.target)
        if (!parent || !child) continue
        if (parent.role === 'captain' && (child.role === 'leader' || child.role === 'worker')
          || parent.role === 'leader' && child.role === 'worker') {
          outgoing.get(parent).push({ child, port: edge.sourcePort })
        }
      }

      // Match the runner: the first connected leader owns a shared worker.
      const leaders = nodes.filter(node => node.role === 'leader')
      const captains = nodes.filter(node => node.role === 'captain')
      const owner = new Map()
      for (const parent of [...leaders, ...captains]) {
        for (const link of outgoing.get(parent)) {
          if (!owner.has(link.child)) owner.set(link.child, link)
        }
      }

      // Measure each subtree before placing it, keeping separate lanes for both ports.
      function measure(node) {
        const right = []
        const bottom = []
        let rightHeight = 0
        let rightWidth = 0
        let bottomWidth = 0
        let bottomHeight = 0
        for (const link of outgoing.get(node)) {
          if (owner.get(link.child) !== link) continue
          const branch = measure(link.child)
          if (link.port === 'bottom') {
            if (bottom.length) bottomWidth += gapX
            bottom.push({ branch, offset: bottomWidth })
            bottomWidth += branch.width
            bottomHeight = Math.max(bottomHeight, branch.height)
          } else {
            if (right.length) rightHeight += gapY
            right.push({ branch, offset: rightHeight })
            rightHeight += branch.height
            rightWidth = Math.max(rightWidth, branch.width)
          }
        }
        const x = Math.max(0, (bottomWidth - NODE_W) / 2)
        const y = Math.max(0, (rightHeight - NODE_H) / 2)
        const rightX = x + NODE_W + gapX
        const bottomY = Math.max(NODE_H, rightHeight) + gapY
        return {
          width: Math.max(bottomWidth, right.length ? rightX + rightWidth : NODE_W),
          height: bottom.length ? bottomY + bottomHeight : Math.max(NODE_H, rightHeight),
          place(left, top) {
            positions.set(node, { x: left + x, y: top + y })
            for (const { branch, offset } of right) branch.place(left + rightX, top + offset)
            for (const { branch, offset } of bottom) branch.place(left + offset, top + bottomY)
          },
        }
      }

      const positions = new Map()
      let top = 0
      for (const node of [...captains, ...leaders, ...nodes]) {
        if (owner.has(node) || positions.has(node)) continue
        const tree = measure(node)
        tree.place(0, top)
        top += tree.height + gapY
      }
      return nodes.map(node => ({ ...node, position: positions.get(node) }))
    }

    function edgeGeometry(source, target, sourcePort = 'right') {
      if (sourcePort === 'bottom') {
        const sx = source.position.x + NODE_W / 2
        const sy = source.position.y + NODE_H
        const tx = target.position.x + NODE_W / 2
        const ty = target.position.y
        const bend = Math.max(38, Math.abs(ty - sy) * 0.5)
        return {
          sx,
          sy,
          tx,
          ty,
          direction: 'down',
          d: `M ${sx} ${sy} C ${sx} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`,
        }
      }
      const sx = source.position.x + NODE_W
      const sy = source.position.y + NODE_H / 2
      const tx = target.position.x
      const ty = target.position.y + NODE_H / 2
      const bend = Math.max(46, Math.abs(tx - sx) * 0.5)
      return {
        sx,
        sy,
        tx,
        ty,
        direction: 'right',
        d: `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`,
      }
    }

    function pendingEdgeGeometry(source, sourcePort, cursor) {
      if (sourcePort === 'bottom') {
        const sx = source.position.x + NODE_W / 2
        const sy = source.position.y + NODE_H
        const tx = cursor.x
        const ty = cursor.y
        const bend = Math.max(38, Math.abs(ty - sy) * 0.5)
        return `M ${sx} ${sy} C ${sx} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`
      }
      const sx = source.position.x + NODE_W
      const sy = source.position.y + NODE_H / 2
      const tx = cursor.x
      const ty = cursor.y
      const bend = Math.max(40, Math.abs(tx - sx) * 0.5)
      return `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`
    }

    function arrowPoints(geometry) {
      const { tx, ty } = geometry
      if (geometry.direction === 'down') return `${tx},${ty} ${tx - 5},${ty - 9} ${tx + 5},${ty - 9}`
      return `${tx},${ty} ${tx - 9},${ty - 5} ${tx - 9},${ty + 5}`
    }

    function charUnits(character) {
      return /[\u2e80-\u9fff\uff00-\uffef]/.test(character) ? 1 : 0.56
    }

    function fitText(text, maxUnits) {
      const source = String(text ?? '').replace(/\s+/g, ' ').trim()
      let units = 0
      let output = ''
      for (const character of source) {
        const width = charUnits(character)
        if (units + width > maxUnits) return `${output.trimEnd()}…`
        units += width
        output += character
      }
      return output
    }

    function wrapTextLines(text, maxUnits = 31, maxLines = 2) {
      const source = String(text ?? '').replace(/\s+/g, ' ').trim()
      if (!source) return []
      const lines = []
      let current = ''
      let units = 0
      let consumed = 0
      for (const character of source) {
        const width = charUnits(character)
        if (units + width > maxUnits) {
          lines.push(current.trimEnd())
          current = ''
          units = 0
          if (lines.length >= maxLines) break
        }
        current += character
        units += width
        consumed += 1
      }
      if (lines.length < maxLines && current.trim()) lines.push(current.trimEnd())
      if (consumed < source.length && lines.length > 0) {
        const lastIndex = lines.length - 1
        const last = lines[lastIndex]
        lines[lastIndex] = `${last.slice(0, Math.max(1, last.length - 1))}…`
      }
      return lines.slice(0, maxLines)
    }

    function WorkflowGraph({
      workflow,
      nodeMap: suppliedNodeMap,
      viewport,
      viewBox,
      idPrefix,
      selectedNodeId,
      selectedEdgeId,
      pendingLink,
      interactive,
      t,
      modelLabelFor,
      effortLabelFor,
      canvasRef,
      handlers = {},
      className,
      ariaLabel,
    }) {
      const nodes = workflow?.nodes || []
      const edges = workflow?.edges || []
      const nodeMap = suppliedNodeMap ?? new Map(nodes.map(node => [node.id, node]))
      const patternId = `${idPrefix}-grid`
      const edgeElements = []
      for (const edge of edges) {
        const source = nodeMap.get(edge.source)
        const target = nodeMap.get(edge.target)
        if (!source || !target) continue
        const geometry = edgeGeometry(source, target, edge.sourcePort === 'bottom' ? 'bottom' : 'right')
        const selected = selectedEdgeId === edge.id
        const children = [
          h('path', { key: 'line', className: `wf-edge${selected ? ' is-selected' : ''}`, d: geometry.d }),
          h('polygon', {
            key: 'arrow',
            className: `wf-edge-arrow${selected ? ' is-selected' : ''}`,
            points: arrowPoints(geometry),
          }),
        ]
        if (interactive) {
          children.push(h('path', {
            key: 'hit',
            className: 'wf-edge-hit',
            d: geometry.d,
            onPointerDown: event => event.stopPropagation(),
            onClick: event => {
              event.stopPropagation()
              handlers.onEdgeSelect?.(edge)
            },
            onContextMenu: event => handlers.onEdgeContextMenu?.(event, edge),
          }))
        }
        edgeElements.push(h('g', { key: edge.id }, children))
      }
      if (interactive && pendingLink) {
        const source = nodeMap.get(pendingLink.sourceId)
        if (source) {
          edgeElements.push(h('path', {
            key: 'pending-edge',
            className: 'wf-edge wf-edge-pending',
            d: pendingEdgeGeometry(source, pendingLink.sourcePort, pendingLink.cursor),
          }))
        }
      }

      const nodeElements = nodes.map(node => {
        const complete = isNodeComplete(node)
        const selected = selectedNodeId === node.id
        const linkingSource = pendingLink?.sourceId === node.id
        const pendingRight = linkingSource && pendingLink?.sourcePort === 'right'
        const pendingBottom = linkingSource && pendingLink?.sourcePort === 'bottom'
        const roleText = roleLabelFor(t, node.role)
        const badgeWidth = Math.max(42, roleText.length * 8 + 16)
        const instructionLines = wrapTextLines(node.instruction)
        const nodeChildren = [
          h('rect', { key: 'box', className: 'wf-node-box', x: 0, y: 0, width: NODE_W, height: NODE_H, rx: 14 }),
          h('rect', { key: 'role-bg', className: 'wf-node-role-bg', x: 14, y: 11, width: badgeWidth, height: 20, rx: 10 }),
          h('text', { key: 'role', className: 'wf-node-role', x: 14 + badgeWidth / 2, y: 25, textAnchor: 'middle' }, roleText),
          h('circle', { key: 'dot', className: 'wf-node-dot', cx: NODE_W - 20, cy: 21, r: 4 }),
          h('text', { key: 'name', className: 'wf-node-name', x: 14, y: 51 }, fitText(node.name || translateFallback('agentDefaultName', { n: '?' }), 30)),
          h('text', { key: 'sub', className: 'wf-node-sub', x: 14, y: 68 }, fitText(`${modelLabelFor(node)} · ${effortLabelFor(node)}`, 37)),
          h('text', {
            key: 'body',
            className: `wf-node-body${instructionLines.length === 0 ? ' is-empty' : ''}`,
            x: 14,
            y: 88,
          }, instructionLines.length === 0
            ? t('instructionEmpty')
            : instructionLines.map((line, index) => h('tspan', {
              key: index,
              x: 14,
              dy: index === 0 ? 0 : 15,
            }, line))),
          h('circle', { key: 'port-in', className: 'wf-port wf-port-in', cx: 0, cy: NODE_H / 2, r: 6 }),
          h('circle', {
            key: 'port-out',
            className: `wf-port wf-port-out${pendingRight ? ' is-pending' : ''}`,
            cx: NODE_W,
            cy: NODE_H / 2,
            r: 7,
            role: interactive ? 'button' : undefined,
            'aria-label': interactive ? t('connectHint') : undefined,
            onPointerDown: interactive ? event => handlers.onPortPointerDown?.(event, node, 'right') : undefined,
          }),
          h('circle', {
            key: 'port-bottom',
            className: `wf-port wf-port-bottom${pendingBottom ? ' is-pending' : ''}`,
            cx: NODE_W / 2,
            cy: NODE_H,
            r: 7,
            role: interactive ? 'button' : undefined,
            'aria-label': interactive ? t('connectHint') : undefined,
            onPointerDown: interactive ? event => handlers.onPortPointerDown?.(event, node, 'bottom') : undefined,
          }),
          h('title', { key: 'title' }, `${node.name || ''}\n${node.instruction || ''}`),
        ]
        const props = {
          key: node.id,
          className: `wf-node${selected ? ' is-selected' : ''}${complete ? '' : ' is-incomplete'}`,
          'data-role': node.role || 'worker',
          transform: `translate(${node.position.x}, ${node.position.y})`,
        }
        if (interactive) {
          props['data-wf-node-id'] = node.id
          props.onPointerDown = event => handlers.onNodePointerDown?.(event, node)
          props.onPointerMove = event => handlers.onNodePointerMove?.(event, node)
          props.onPointerUp = event => handlers.onNodePointerUp?.(event, node)
          props.onPointerCancel = event => handlers.onNodePointerUp?.(event, node)
          props.onContextMenu = event => handlers.onNodeContextMenu?.(event, node)
        }
        return h('g', props, nodeChildren)
      })

      const svgProps = {
        className,
        role: 'img',
        'aria-label': ariaLabel || workflow?.name || 'Workflow',
      }
      if (viewBox) {
        svgProps.viewBox = `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`
        svgProps.preserveAspectRatio = 'xMidYMid meet'
      } else {
        svgProps.ref = canvasRef
      }
      if (interactive) {
        svgProps.onPointerDown = handlers.onCanvasPointerDown
        svgProps.onPointerMove = handlers.onCanvasPointerMove
        svgProps.onPointerUp = handlers.onCanvasPointerUp
        svgProps.onPointerCancel = handlers.onCanvasPointerUp
        svgProps.onContextMenu = handlers.onCanvasContextMenu
      }
      const worldProps = { key: 'world' }
      if (!viewBox) worldProps.transform = `translate(${viewport?.x ?? 0}, ${viewport?.y ?? 0}) scale(${viewport?.zoom ?? 1})`
      return h('svg', svgProps, [
        h('defs', { key: 'defs' }, [
          h('pattern', { key: 'grid', id: patternId, width: 24, height: 24, patternUnits: 'userSpaceOnUse' }, [
            h('circle', { key: 'dot', className: 'wf-grid-dot', cx: 1, cy: 1, r: 1 }),
          ]),
        ]),
        h('rect', {
          key: 'background',
          x: viewBox ? viewBox.x : 0,
          y: viewBox ? viewBox.y : 0,
          width: viewBox ? viewBox.width : '100%',
          height: viewBox ? viewBox.height : '100%',
          fill: `url(#${patternId})`,
        }),
        h('g', worldProps, [
          h('g', { key: 'edges', className: 'wf-edges' }, edgeElements),
          h('g', { key: 'nodes' }, nodeElements),
        ]),
      ])
    }

    function useWorkflowEdits(storeRef, tRef, bump) {
      const saveTimersRef = useRef(new Map())
      const saveInFlightRef = useRef(new Map())
      const dirtyIdsRef = useRef(new Set())

      function cancelSaveTimer(id) {
        clearTimeout(saveTimersRef.current.get(id))
        saveTimersRef.current.delete(id)
      }

      const clearAllSaveTimers = useCallback(() => {
        for (const timer of saveTimersRef.current.values()) clearTimeout(timer)
        saveTimersRef.current.clear()
      }, [])

      const scheduleSave = useCallback((workflowId) => {
        const previous = saveTimersRef.current.get(workflowId)
        if (previous) clearTimeout(previous)
        const timer = setTimeout(() => {
          saveTimersRef.current.delete(workflowId)
          void flushSave(workflowId)
        }, 500)
        saveTimersRef.current.set(workflowId, timer)
      }, [])

      const markDirty = useCallback((workflowId, validation) => {
        const state = storeRef.current
        dirtyIdsRef.current.add(workflowId)
        if (state.selectedId === workflowId) {
          state.saveStatus = validation.ok
            ? { status: 'dirty', message: '' }
            : { status: 'error', message: validation.errors[0] || tRef.current('unsaved') }
        }
        scheduleSave(workflowId)
      }, [scheduleSave])

      async function flushSave(workflowId) {
        if (saveInFlightRef.current.has(workflowId)) {
          await saveInFlightRef.current.get(workflowId)
          if (dirtyIdsRef.current.has(workflowId)) return flushSave(workflowId)
          return
        }
        const state = storeRef.current
        const workflow = state.workflows.find(item => item.id === workflowId)
        if (!workflow) {
          dirtyIdsRef.current.delete(workflowId)
          return
        }
        if (!dirtyIdsRef.current.has(workflowId)) return
        const project = state.projectPath
        if (!project) return
        const snapshot = cloneWorkflowForSave(workflow)
        const validation = validateWorkflowClient(snapshot, tRef.current)
        if (!validation.ok) {
          if (state.selectedId === workflowId) {
            state.saveStatus = { status: 'error', message: validation.errors[0] || tRef.current('unsaved') }
            bump()
          }
          return
        }
        dirtyIdsRef.current.delete(workflowId)
        if (state.selectedId === workflowId) {
          state.saveStatus = { status: 'saving', message: '' }
          bump()
        }
        const task = (async () => {
          try {
            const result = await apiPost('save', { project, workflow: snapshot })
            const current = storeRef.current
            const index = current.workflows.findIndex(item => item.id === workflowId)
            if (index >= 0) {
              const list = current.workflows.slice()
              list[index] = {
                ...list[index],
                fileName: result.fileName,
                createdAt: result.workflow?.createdAt ?? list[index].createdAt,
                updatedAt: result.workflow?.updatedAt ?? list[index].updatedAt,
              }
              current.workflows = list
            }
            if (dirtyIdsRef.current.has(workflowId)) {
              if (current.selectedId === workflowId) current.saveStatus = { status: 'dirty', message: '' }
              bump()
              scheduleSave(workflowId)
            } else if (current.selectedId === workflowId) {
              current.saveStatus = { status: 'saved', message: '' }
              bump()
            }
          } catch (error) {
            dirtyIdsRef.current.add(workflowId)
            const current = storeRef.current
            if (current.selectedId === workflowId) {
              current.saveStatus = { status: 'error', message: error?.message || String(error) }
              bump()
            }
          } finally {
            saveInFlightRef.current.delete(workflowId)
          }
        })()
        saveInFlightRef.current.set(workflowId, task)
        await task
      }

      async function flushAllDirty() {
        // In-flight saves have already left dirtyIdsRef; await them as well so
        // refresh/switch cannot reload stale data underneath a pending write.
        const ids = new Set([...saveInFlightRef.current.keys(), ...dirtyIdsRef.current])
        for (const id of ids) await flushSave(id)
      }

      function updateWorkflow(workflowId, updater, { geometryOnly = false } = {}) {
        const state = storeRef.current
        const index = state.workflows.findIndex(item => item.id === workflowId)
        if (index < 0) return null
        const current = state.workflows[index]
        const next = updater(current)
        // A pan or a finite move preserves a valid graph. Recheck the snapshot before saving.
        const validation = geometryOnly && current.valid === true
          ? { ok: true, errors: current.errors ?? [] }
          : validateWorkflowClient(next, tRef.current)
        next.valid = validation.ok
        next.errors = validation.errors
        const list = state.workflows.slice()
        list[index] = next
        state.workflows = list
        markDirty(workflowId, validation)
        bump()
        return next
      }

      useEffect(() => () => {
        clearAllSaveTimers()
        for (const id of [...dirtyIdsRef.current]) void flushSave(id)
      }, [])

      return {
        updateWorkflow, markDirty, flushSave, flushAllDirty, clearAllSaveTimers, cancelSaveTimer,
        hasPendingSaves: () => dirtyIdsRef.current.size > 0 || saveInFlightRef.current.size > 0,
        isDirty: id => dirtyIdsRef.current.has(id),
        forgetChanges: id => dirtyIdsRef.current.delete(id),
        pendingSave: id => saveInFlightRef.current.get(id),
        retrySave(id) {
          dirtyIdsRef.current.add(id)
          void flushSave(id)
        },
      }
    }

    function WorkflowPage(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const tRef = useRef(t)
      tRef.current = t

      const storeRef = useRef(null)
      if (!storeRef.current) {
        storeRef.current = {
          projectPath: null,
          projectTouched: false,
          projectRevision: 0,
          loadRevision: 0,
          workflows: [],
          selectedId: null,
          selectedNodeId: null,
          selectedEdgeId: null,
          models: { providers: [], defaultSelection: null, loading: true, error: null, errors: [], warnings: [] },
          loadingProject: false,
          projectError: null,
          saveStatus: { status: 'idle', message: '' },
          contextMenu: null,
          pendingLink: null,
          toast: null,
          confirmDeleteId: null,
          projects: [],
          sessionById: {},
          sessionIds: [],
        }
      }
      const s = storeRef.current
      const [, setTick] = useState(0)
      const bump = useCallback(() => setTick(value => value + 1), [])

      const workspaceItems = typeof props.useWorkspaces === 'function'
        ? props.useWorkspaces(state => state.items)
        : []
      const sessionById = typeof props.useSessions === 'function'
        ? props.useSessions(state => state.byId)
        : {}
      const sessionIds = typeof props.useSessions === 'function'
        ? props.useSessions(state => state.ids)
        : []

      const projects = useMemo(() => {
        const map = new Map()
        for (const workspace of workspaceItems || []) {
          if (!workspace || !workspace.path) continue
          map.set(workspace.path, {
            path: workspace.path,
            title: workspace.title || basename(workspace.path),
            updatedAt: workspace.updatedAt || '',
          })
        }
        for (const id of sessionIds || []) {
          const session = sessionById?.[id]
          if (!session || session.origin === 'subagent' || !session.cwd) continue
          if (!map.has(session.cwd)) {
            map.set(session.cwd, {
              path: session.cwd,
              title: basename(session.cwd),
              updatedAt: new Date(session.updatedAt || 0).toISOString(),
            })
          }
        }
        return [...map.values()].sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
      }, [workspaceItems, sessionById, sessionIds])

      s.projects = projects
      s.sessionById = sessionById || {}
      s.sessionIds = sessionIds || []
      const projectsSignature = projects.map(project => project.path).join('|')
      const sessionsSignature = (sessionIds || [])
        .map(id => `${id}:${sessionById?.[id]?.updatedAt || 0}:${sessionById?.[id]?.cwd || ''}`)
        .join('|')

      const canvasRef = useRef(null)
      const wheelCleanupRef = useRef(null)
      const instructionRef = useRef(null)
      const dragRef = useRef(null)
      const {
        updateWorkflow, markDirty, flushSave, flushAllDirty, clearAllSaveTimers,
        cancelSaveTimer, hasPendingSaves, isDirty, forgetChanges, pendingSave, retrySave,
      } = useWorkflowEdits(storeRef, tRef, bump)
      const toastTimerRef = useRef(null)

      const currentWorkflow = useCallback(() => {
        const state = storeRef.current
        return state.workflows.find(workflow => workflow.id === state.selectedId) || null
      }, [])

      const showToast = useCallback((message, tone = 'info') => {
        const state = storeRef.current
        state.toast = { message, tone }
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
        toastTimerRef.current = setTimeout(() => {
          storeRef.current.toast = null
          bump()
        }, 2800)
        bump()
      }, [bump])

      const clientToWorld = useCallback((clientX, clientY) => {
        const el = canvasRef.current
        const workflow = currentWorkflow()
        const viewport = workflow?.viewport || { x: 0, y: 0, zoom: 1 }
        if (!el) return { x: 0, y: 0 }
        const rect = el.getBoundingClientRect()
        return {
          x: (clientX - rect.left - viewport.x) / viewport.zoom,
          y: (clientY - rect.top - viewport.y) / viewport.zoom,
        }
      }, [currentWorkflow])

      function defaultNodeSelection() {
        const models = storeRef.current.models
        const selected = models.defaultSelection
        if (selected) {
          const provider = models.providers.find(item => item.id === selected.provider)
          const model = provider?.models?.find(item => item.id === selected.model)
          if (provider && model) {
            return {
              provider: provider.id,
              model: model.id,
              reasoningEffort: selected.reasoningEffort || null,
            }
          }
        }
        for (const provider of models.providers || []) {
          if (provider.models && provider.models.length > 0) {
            return { provider: provider.id, model: provider.models[0].id, reasoningEffort: null }
          }
        }
        return { provider: '', model: '', reasoningEffort: null }
      }

      function addEmptyWorkflow() {
        const state = storeRef.current
        if (!state.projectPath) {
          showToast(tRef.current('noProject'), 'error')
          return null
        }
        const names = new Set(state.workflows.map(workflow => workflow.name))
        const base = tRef.current('workflowDefaultName')
        let name = base
        let index = 2
        while (names.has(name)) {
          name = `${base} ${index}`
          index += 1
        }
        const now = new Date().toISOString()
        const workflow = {
          version: 1,
          id: `wf-${shortId()}`,
          name,
          description: '',
          nodes: [],
          edges: [],
          viewport: { x: 80, y: 80, zoom: 1 },
          createdAt: now,
          updatedAt: now,
          fileName: null,
          valid: true,
          errors: [],
        }
        state.workflows = [...state.workflows, workflow]
        state.selectedId = workflow.id
        state.selectedNodeId = null
        state.selectedEdgeId = null
        state.pendingLink = null
        state.contextMenu = null
        markDirty(workflow.id, { ok: true })
        bump()
        return workflow
      }

      function newWorkflow() {
        return addEmptyWorkflow()
      }

      function ensureWorkflow() {
        const existing = currentWorkflow()
        if (existing) return existing
        return addEmptyWorkflow()
      }

      function createNodeAt(worldX, worldY, role = 'worker') {
        const state = storeRef.current
        if (state.models.loading) {
          showToast(tRef.current('modelsLoading'))
          return
        }
        const workflow = ensureWorkflow()
        if (!workflow) return
        if (role === 'captain' && workflowHasRole(workflow, 'captain')) {
          showToast(tRef.current('captainExists'), 'error')
          return
        }
        const names = new Set(workflow.nodes.map(node => node.name))
        const baseName = role === 'captain'
          ? tRef.current('roleCaptain')
          : role === 'leader' ? tRef.current('roleLeader') : tRef.current('roleWorker')
        let name = baseName
        let index = 2
        while (names.has(name)) {
          name = `${baseName} ${index}`
          index += 1
        }
        const selection = defaultNodeSelection()
        const node = {
          id: `node-${shortId()}`,
          name,
          role: ROLES.includes(role) ? role : 'worker',
          instruction: '',
          provider: selection.provider,
          model: selection.model,
          reasoningEffort: selection.reasoningEffort || null,
          position: { x: Math.round(worldX), y: Math.round(worldY) },
        }
        updateWorkflow(workflow.id, current => ({ ...current, nodes: [...current.nodes, node] }))
        state.selectedNodeId = node.id
        state.selectedEdgeId = null
        state.pendingLink = null
        state.contextMenu = null
        bump()
        setTimeout(() => {
          try {
            if (instructionRef.current) instructionRef.current.focus()
          } catch {
            // Focus is best effort.
          }
        }, 0)
      }

      function createNodeAtCenter(role = 'worker') {
        const state = storeRef.current
        const workflow = ensureWorkflow()
        if (!workflow) return
        const el = canvasRef.current
        const viewport = workflow.viewport || { x: 0, y: 0, zoom: 1 }
        let worldX = 160
        let worldY = 140
        if (el) {
          const rect = el.getBoundingClientRect()
          worldX = (rect.width / 2 - viewport.x) / viewport.zoom - NODE_W / 2
          worldY = (rect.height / 2 - viewport.y) / viewport.zoom - NODE_H / 2
        }
        const offset = (workflow.nodes.length % 5) * 22
        createNodeAt(worldX + offset, worldY + offset, role)
      }

      function setWorkflowName(name) {
        const workflow = currentWorkflow()
        if (!workflow) return
        updateWorkflow(workflow.id, current => ({ ...current, name }))
      }

      function setNodeField(nodeId, field, value) {
        const workflow = currentWorkflow()
        if (!workflow) return
        updateWorkflow(workflow.id, current => ({
          ...current,
          nodes: current.nodes.map(node => (node.id === nodeId ? { ...node, [field]: value } : node)),
        }))
      }

      function setNodeModel(nodeId, providerId, modelId) {
        const workflow = currentWorkflow()
        if (!workflow) return
        const provider = storeRef.current.models.providers.find(item => item.id === providerId)
        const model = provider?.models?.find(item => item.id === modelId)
        updateWorkflow(workflow.id, current => ({
          ...current,
          nodes: current.nodes.map(node => {
            if (node.id !== nodeId) return node
            const keepEffort = node.reasoningEffort
              && model?.reasoningEfforts?.some(effort => effort.id === node.reasoningEffort)
            return {
              ...node,
              provider: providerId,
              model: modelId,
              reasoningEffort: keepEffort ? node.reasoningEffort : null,
            }
          }),
        }))
      }

      function setNodeEffort(nodeId, effort) {
        setNodeField(nodeId, 'reasoningEffort', effort || null)
      }

      function setNodeRole(nodeId, role) {
        const workflow = currentWorkflow()
        if (!workflow || !ROLES.includes(role)) return
        if (role === 'captain' && workflow.nodes.some(node => node.id !== nodeId && node.role === 'captain')) {
          showToast(tRef.current('captainExists'), 'error')
          return
        }
        updateWorkflow(workflow.id, current => ({
          ...current,
          nodes: current.nodes.map(node => (node.id === nodeId ? { ...node, role } : node)),
        }))
        bump()
      }

      function deleteNode(nodeId) {
        const workflow = currentWorkflow()
        if (!workflow) return
        const state = storeRef.current
        const wasCaptain = workflow.nodes.find(node => node.id === nodeId)?.role === 'captain'
        updateWorkflow(workflow.id, current => ({
          ...current,
          nodes: current.nodes.filter(node => node.id !== nodeId),
          edges: current.edges.filter(edge => edge.source !== nodeId && edge.target !== nodeId),
        }))
        if (state.selectedNodeId === nodeId) state.selectedNodeId = null
        if (state.selectedEdgeId && !workflow.edges.some(edge => edge.id === state.selectedEdgeId && edge.source !== nodeId && edge.target !== nodeId)) {
          state.selectedEdgeId = null
        }
        state.contextMenu = null
        state.pendingLink = null
        bump()
        if (wasCaptain && workflow.nodes.length > 1) showToast(tRef.current('captainRequired'), 'error')
      }

      function deleteEdge(edgeId) {
        const workflow = currentWorkflow()
        if (!workflow) return
        if (workflow.edges.filter(edge => edge.id === edgeId).length > 1) {
          showToast(`连线 ID 重复：${edgeId}`, 'error')
          return
        }
        const state = storeRef.current
        updateWorkflow(workflow.id, current => ({
          ...current,
          edges: current.edges.filter(edge => edge.id !== edgeId),
        }))
        if (state.selectedEdgeId === edgeId) state.selectedEdgeId = null
        state.contextMenu = null
        bump()
      }

      function addEdge(sourceId, targetId, sourcePort = 'right') {
        const workflow = currentWorkflow()
        if (!workflow) return false
        const state = storeRef.current
        if (sourceId === targetId) {
          showToast(tRef.current('linkSelf'), 'error')
          state.pendingLink = null
          bump()
          return false
        }
        const sourceNode = workflow.nodes.find(node => node.id === sourceId)
        const targetNode = workflow.nodes.find(node => node.id === targetId)
        if (targetNode?.role === 'captain') {
          showToast(tRef.current('edgeToCaptain', { name: targetNode.name || targetNode.id }), 'error')
          state.pendingLink = null
          bump()
          return false
        }
        if (sourceNode?.role === 'worker') {
          showToast(tRef.current('workerNoOutgoing', { name: sourceNode.name || sourceNode.id }), 'error')
          state.pendingLink = null
          bump()
          return false
        }
        if (sourceNode?.role === 'leader' && targetNode?.role === 'leader') {
          showToast(tRef.current('leaderToLeader', { name: sourceNode.name || sourceNode.id }), 'error')
          state.pendingLink = null
          bump()
          return false
        }
        if (workflow.edges.some(edge => edge.source === sourceId && edge.target === targetId)) {
          showToast(tRef.current('linkDuplicate'), 'error')
          state.pendingLink = null
          bump()
          return false
        }
        if (wouldCreateCycle(workflow, sourceId, targetId)) {
          showToast(tRef.current('linkCycle'), 'error')
          state.pendingLink = null
          bump()
          return false
        }
        const edge = {
          id: `edge-${shortId()}`,
          source: sourceId,
          target: targetId,
          sourcePort: sourcePort === 'bottom' ? 'bottom' : 'right',
        }
        updateWorkflow(workflow.id, current => ({ ...current, edges: [...current.edges, edge] }))
        state.pendingLink = null
        state.selectedNodeId = targetId
        state.selectedEdgeId = null
        state.contextMenu = null
        bump()
        return true
      }

      function updateNodePosition(workflowId, nodeId, x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        updateWorkflow(workflowId, current => ({
          ...current,
          nodes: current.nodes.map(node => (node.id === nodeId ? { ...node, position: { x, y } } : node)),
        }), { geometryOnly: true })
      }

      function updateViewport(workflowId, viewport) {
        updateWorkflow(workflowId, current => ({ ...current, viewport }), { geometryOnly: true })
      }

      function fitView(arrange = false) {
        const workflow = currentWorkflow()
        const el = canvasRef.current
        if (!workflow || !el) return
        const rect = el.getBoundingClientRect()
        if (workflow.nodes.length === 0) {
          updateViewport(workflow.id, { x: 80, y: 80, zoom: 1 })
          return
        }
        if (!rect.width || !rect.height) return
        const nodes = arrange ? arrangeNodes(workflow.nodes, workflow.edges) : workflow.nodes
        const bounds = graphBounds(nodes)
        const panel = el.parentElement?.querySelector('.wf-float')?.getBoundingClientRect()
        const viewport = fitViewport(bounds, rect, panel)
        updateWorkflow(workflow.id, current => ({ ...current, nodes, viewport }))
      }

      async function loadModels(project) {
        const state = storeRef.current
        const revision = state.projectRevision
        state.models = { providers: [], defaultSelection: null, loading: true, error: null, errors: [], warnings: [] }
        bump()
        try {
          const query = project ? `?path=${encodeURIComponent(project)}` : ''
          const result = await apiGet(`models${query}`)
          if (state.projectRevision !== revision) return
          state.models = {
            providers: result.providers || [],
            defaultSelection: result.defaultSelection || null,
            loading: false,
            error: null,
            errors: result.errors || [],
            warnings: result.warnings || [],
          }
          bump()
        } catch (error) {
          if (state.projectRevision !== revision) return
          state.models = { ...state.models, loading: false, error: error?.message || String(error) }
          bump()
        }
      }

      async function loadProject(project, options = {}) {
        const state = storeRef.current
        const request = ++state.loadRevision
        const before = new Map(state.workflows.map(item => [item.id, item]))
        state.loadingProject = true
        state.projectError = null
        bump()
        try {
          const result = await apiGet(`project?path=${encodeURIComponent(project)}`)
          if (state.projectPath !== project || request !== state.loadRevision) return
          // Local edits replace their workflow object, even if autosave has
          // already finished by the time this request returns.
          const local = new Map(state.workflows.map(item => [item.id, item]))
          const changed = new Set(state.workflows.filter(item => before.get(item.id) !== item).map(item => item.id))
          const workflows = (result.workflows || [])
            .filter(item => !before.has(item.id) || local.has(item.id))
            .map(item => changed.has(item.id) ? local.get(item.id) : item)
          const loadedIds = new Set(workflows.map(item => item.id))
          for (const id of changed) {
            if (!loadedIds.has(id)) workflows.push(local.get(id))
          }
          state.workflows = workflows
          state.loadingProject = false
          if (changed.has(state.selectedId)) {
            bump()
            return
          }
          if (!options.keepSelection || !state.workflows.some(workflow => workflow.id === state.selectedId)) {
            state.selectedId = state.workflows[0]?.id ?? null
            state.selectedNodeId = null
            state.selectedEdgeId = null
          } else if (!state.workflows.some(workflow => workflow.nodes.some(node => node.id === state.selectedNodeId))) {
            state.selectedNodeId = null
          }
          state.pendingLink = null
          state.contextMenu = null
          const selected = state.workflows.find(workflow => workflow.id === state.selectedId)
          if (!selected) state.saveStatus = { status: 'idle', message: '' }
          else if (selected.valid === false) state.saveStatus = { status: 'error', message: selected.errors?.[0] || tRef.current('invalidWorkflow') }
          else state.saveStatus = { status: 'saved', message: '' }
          bump()
        } catch (error) {
          if (state.projectPath !== project || request !== state.loadRevision) return
          state.loadingProject = false
          state.projectError = error?.message || String(error)
          bump()
        }
      }

      async function switchProject(project) {
        const state = storeRef.current
        if (!project || project === state.projectPath) return
        await flushAllDirty()
        if (hasPendingSaves()) {
          showToast(tRef.current('fixUnsavedFirst'), 'error')
          return
        }
        clearAllSaveTimers()
        state.projectRevision += 1
        state.projectPath = project
        state.projectTouched = true
        state.confirmDeleteId = null
        state.workflows = []
        state.selectedId = null
        state.selectedNodeId = null
        state.selectedEdgeId = null
        state.pendingLink = null
        state.contextMenu = null
        state.saveStatus = { status: 'idle', message: '' }
        try {
          localStorage.setItem(PROJECT_STORAGE_KEY, project)
        } catch {
          // Storage can be unavailable in private contexts.
        }
        bump()
        await Promise.all([loadProject(project), loadModels(project)])
      }

      async function selectWorkflow(workflowId) {
        const state = storeRef.current
        if (workflowId === state.selectedId) return
        const revision = state.projectRevision
        const oldId = state.selectedId
        if (oldId) await flushSave(oldId)
        if (state.projectRevision !== revision || state.selectedId !== oldId) return
        cancelSaveTimer(oldId)
        state.selectedId = workflowId
        state.selectedNodeId = null
        state.selectedEdgeId = null
        state.pendingLink = null
        state.contextMenu = null
        const workflow = state.workflows.find(item => item.id === workflowId)
        if (!workflow) state.saveStatus = { status: 'idle', message: '' }
        else if (isDirty(workflowId)) state.saveStatus = { status: 'dirty', message: '' }
        else if (workflow.valid === false) state.saveStatus = { status: 'error', message: workflow.errors?.[0] || tRef.current('invalidWorkflow') }
        else state.saveStatus = { status: 'saved', message: '' }
        bump()
      }

      async function deleteWorkflow(workflowId) {
        const state = storeRef.current
        if (state.confirmDeleteId !== workflowId) {
          state.confirmDeleteId = workflowId
          bump()
          return
        }
        const workflow = state.workflows.find(item => item.id === workflowId)
        if (!workflow || !state.projectPath) return
        const project = state.projectPath
        const revision = state.projectRevision
        cancelSaveTimer(workflowId)
        const pending = pendingSave(workflowId)
        if (pending) await pending
        try {
          await apiPost('delete', { project, id: workflow.id, fileName: workflow.fileName || null })
          if (state.projectRevision !== revision) return
          forgetChanges(workflowId)
          const list = state.workflows.filter(item => item.id !== workflowId)
          state.workflows = list
          state.confirmDeleteId = null
          if (state.selectedId === workflowId) {
            state.selectedId = list[0]?.id ?? null
            state.selectedNodeId = null
            state.selectedEdgeId = null
            state.pendingLink = null
            const next = list[0]
            if (!next) state.saveStatus = { status: 'idle', message: '' }
            else if (next.valid === false) state.saveStatus = { status: 'error', message: next.errors?.[0] || tRef.current('invalidWorkflow') }
            else state.saveStatus = { status: 'saved', message: '' }
          }
          bump()
        } catch (error) {
          if (state.projectRevision !== revision) return
          showToast(error?.message || String(error), 'error')
        }
      }

      async function refreshProject() {
        const state = storeRef.current
        if (!state.projectPath) return
        const revision = state.projectRevision
        await flushAllDirty()
        if (state.projectRevision !== revision) return
        if (hasPendingSaves()) {
          showToast(tRef.current('fixUnsavedFirst'), 'error')
          return
        }
        clearAllSaveTimers()
        await loadProject(state.projectPath, { keepSelection: true })
      }

      function clearSelection() {
        const state = storeRef.current
        state.selectedNodeId = null
        state.selectedEdgeId = null
        state.contextMenu = null
        bump()
      }

      function handleCanvasPointerDown(event) {
        if (event.button !== 0) return
        const state = storeRef.current
        const workflow = currentWorkflow()
        if (!workflow) return
        if (state.pendingLink) state.pendingLink = null
        state.contextMenu = null
        const viewport = workflow.viewport || { x: 0, y: 0, zoom: 1 }
        dragRef.current = {
          kind: 'pan',
          pointerId: event.pointerId,
          startClientX: event.clientX,
          startClientY: event.clientY,
          originX: viewport.x,
          originY: viewport.y,
          moved: false,
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture is best effort.
        }
        bump()
      }

      function handleCanvasPointerMove(event) {
        const drag = dragRef.current
        if (!drag || drag.kind !== 'pan' || drag.pointerId !== event.pointerId) return
        const dx = event.clientX - drag.startClientX
        const dy = event.clientY - drag.startClientY
        if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true
        if (!drag.moved) return
        const workflow = currentWorkflow()
        if (!workflow) return
        updateViewport(workflow.id, {
          x: drag.originX + dx,
          y: drag.originY + dy,
          zoom: workflow.viewport?.zoom || 1,
        })
      }

      function handleCanvasPointerUp(event) {
        const drag = dragRef.current
        if (!drag || drag.kind !== 'pan' || drag.pointerId !== event.pointerId) return
        dragRef.current = null
        if (!drag.moved) {
          const state = storeRef.current
          state.selectedNodeId = null
          state.selectedEdgeId = null
          bump()
        }
      }

      function handleCanvasContextMenu(event) {
        event.preventDefault()
        const state = storeRef.current
        if (!currentWorkflow()) return
        const world = clientToWorld(event.clientX, event.clientY)
        state.contextMenu = {
          kind: 'canvas',
          clientX: event.clientX,
          clientY: event.clientY,
          worldX: world.x,
          worldY: world.y,
        }
        bump()
      }

      function handleNodeContextMenu(event, node) {
        event.preventDefault()
        event.stopPropagation()
        const state = storeRef.current
        const world = clientToWorld(event.clientX, event.clientY)
        state.contextMenu = {
          kind: 'node',
          targetId: node.id,
          clientX: event.clientX,
          clientY: event.clientY,
          worldX: world.x,
          worldY: world.y,
        }
        bump()
      }

      function handleEdgeContextMenu(event, edge) {
        event.preventDefault()
        event.stopPropagation()
        const state = storeRef.current
        state.contextMenu = {
          kind: 'edge',
          targetId: edge.id,
          clientX: event.clientX,
          clientY: event.clientY,
          worldX: 0,
          worldY: 0,
        }
        bump()
      }

      function handleNodePointerDown(event, node) {
        if (event.button !== 0) return
        event.stopPropagation()
        const state = storeRef.current
        if (state.pendingLink && state.pendingLink.sourceId !== node.id) {
          event.preventDefault()
          addEdge(state.pendingLink.sourceId, node.id, state.pendingLink.sourcePort || 'right')
          return
        }
        if (state.pendingLink && state.pendingLink.sourceId === node.id) {
          state.pendingLink = null
          bump()
        }
        const workflow = currentWorkflow()
        if (!workflow) return
        state.contextMenu = null
        dragRef.current = {
          kind: 'node',
          workflowId: workflow.id,
          nodeId: node.id,
          pointerId: event.pointerId,
          startClientX: event.clientX,
          startClientY: event.clientY,
          originX: node.position.x,
          originY: node.position.y,
          moved: false,
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture is best effort.
        }
      }

      function handleNodePointerMove(event, node) {
        const drag = dragRef.current
        if (!drag || drag.kind !== 'node' || drag.nodeId !== node.id || drag.pointerId !== event.pointerId) return
        const dx = event.clientX - drag.startClientX
        const dy = event.clientY - drag.startClientY
        if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true
        if (!drag.moved) return
        event.stopPropagation()
        const state = storeRef.current
        const workflow = state.workflows.find(item => item.id === drag.workflowId)
        if (!workflow) return
        const zoom = workflow.viewport?.zoom || 1
        updateNodePosition(drag.workflowId, node.id, drag.originX + dx / zoom, drag.originY + dy / zoom)
      }

      function handleNodePointerUp(event, node) {
        const drag = dragRef.current
        if (!drag || drag.kind !== 'node' || drag.nodeId !== node.id || drag.pointerId !== event.pointerId) return
        dragRef.current = null
        if (!drag.moved) {
          const state = storeRef.current
          state.selectedNodeId = node.id
          state.selectedEdgeId = null
          state.contextMenu = null
          bump()
        }
      }

      function handlePortPointerDown(event, node, sourcePort = 'right') {
        if (event.button !== 0) return
        event.stopPropagation()
        event.preventDefault()
        const state = storeRef.current
        if (!currentWorkflow()) return
        const world = clientToWorld(event.clientX, event.clientY)
        state.pendingLink = {
          sourceId: node.id,
          sourcePort: sourcePort === 'bottom' ? 'bottom' : 'right',
          cursor: world,
          dragging: true,
          startClientX: event.clientX,
          startClientY: event.clientY,
          moved: false,
        }
        state.selectedNodeId = node.id
        state.selectedEdgeId = null
        state.contextMenu = null
        bump()
      }

      const canvasCallbackRef = useCallback((element) => {
        if (canvasRef.current === element) return
        if (wheelCleanupRef.current) {
          wheelCleanupRef.current()
          wheelCleanupRef.current = null
        }
        canvasRef.current = element
        if (!element) return
        const onWheel = (event) => {
          event.preventDefault()
          const workflow = currentWorkflow()
          if (!workflow) return
          const viewport = workflow.viewport || { x: 0, y: 0, zoom: 1 }
          const rect = element.getBoundingClientRect()
          const px = event.clientX - rect.left
          const py = event.clientY - rect.top
          const factor = Math.exp(-event.deltaY * 0.0015)
          const zoom = clamp(viewport.zoom * factor, Math.min(0.4, viewport.zoom), 1.8)
          const worldX = (px - viewport.x) / viewport.zoom
          const worldY = (py - viewport.y) / viewport.zoom
          updateViewport(workflow.id, {
            x: px - worldX * zoom,
            y: py - worldY * zoom,
            zoom,
          })
        }
        element.addEventListener('wheel', onWheel, { passive: false })
        wheelCleanupRef.current = () => element.removeEventListener('wheel', onWheel)
      }, [currentWorkflow])

      useEffect(() => {
        const onMove = (event) => {
          const state = storeRef.current
          const link = state.pendingLink
          if (!link) return
          if (link.dragging) {
            const dx = event.clientX - link.startClientX
            const dy = event.clientY - link.startClientY
            if (!link.moved && Math.hypot(dx, dy) > 4) link.moved = true
            link.cursor = clientToWorld(event.clientX, event.clientY)
            bump()
          } else {
            const el = canvasRef.current
            if (!el) return
            const rect = el.getBoundingClientRect()
            if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) {
              link.cursor = clientToWorld(event.clientX, event.clientY)
              bump()
            }
          }
        }
        const onUp = (event) => {
          const state = storeRef.current
          const link = state.pendingLink
          if (!link || !link.dragging) return
          link.dragging = false
          if (link.moved) {
            const element = document.elementFromPoint(event.clientX, event.clientY)
            const targetElement = element && typeof element.closest === 'function'
              ? element.closest('[data-wf-node-id]')
              : null
            const targetId = targetElement?.getAttribute('data-wf-node-id') || null
            if (targetId && targetId !== link.sourceId) addEdge(link.sourceId, targetId, link.sourcePort || 'right')
            else {
              state.pendingLink = null
              bump()
            }
          } else {
            bump()
          }
        }
        window.addEventListener('pointermove', onMove, true)
        window.addEventListener('pointerup', onUp, true)
        return () => {
          window.removeEventListener('pointermove', onMove, true)
          window.removeEventListener('pointerup', onUp, true)
        }
      }, [])

      useEffect(() => {
        const onKeyDown = (event) => {
          const target = event.target
          const tag = target?.tagName ? String(target.tagName).toLowerCase() : ''
          const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable === true
          const state = storeRef.current
          if (event.key === 'Escape') {
            if (state.pendingLink) {
              state.pendingLink = null
              state.contextMenu = null
              bump()
              return
            }
            if (state.contextMenu) {
              state.contextMenu = null
              bump()
              return
            }
            if (state.selectedNodeId || state.selectedEdgeId) {
              state.selectedNodeId = null
              state.selectedEdgeId = null
              bump()
              return
            }
          }
          if (!typing && (event.key === 'Delete' || event.key === 'Backspace')) {
            if (state.selectedNodeId) {
              event.preventDefault()
              deleteNode(state.selectedNodeId)
            } else if (state.selectedEdgeId) {
              event.preventDefault()
              deleteEdge(state.selectedEdgeId)
            }
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [])

      useEffect(() => {
        const state = storeRef.current
        if (state.projectTouched) return
        if (projects.length === 0) return
        let stored = null
        try {
          stored = localStorage.getItem(PROJECT_STORAGE_KEY)
        } catch {
          stored = null
        }
        let initial = projects.find(project => project.path === stored)?.path
        if (!initial) {
          const recentSessions = (sessionIds || [])
            .map(id => sessionById?.[id])
            .filter(session => session && session.origin !== 'subagent' && session.cwd)
            .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))
          const candidate = recentSessions[0]?.cwd
          initial = projects.find(project => project.path === candidate)?.path || projects[0].path
        }
        if (!initial) return
        state.projectTouched = true
        state.projectPath = initial
        bump()
        void Promise.all([loadProject(initial), loadModels(initial)])
      }, [projectsSignature, sessionsSignature])

      useEffect(() => {
        return () => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
        }
      }, [])

      const selectedWorkflow = currentWorkflow()
      const nodeMap = useMemo(() => new Map(
        (selectedWorkflow?.nodes || []).map(node => [node.id, node]),
      ), [selectedWorkflow?.nodes])
      const selectedNode = nodeMap.get(s.selectedNodeId) || null
      const selectedEdge = selectedWorkflow?.edges.find(edge => edge.id === s.selectedEdgeId) || null
      const viewport = selectedWorkflow?.viewport || { x: 0, y: 0, zoom: 1 }
      const projectOptions = projects.slice()
      if (s.projectPath && !projectOptions.some(project => project.path === s.projectPath)) {
        projectOptions.unshift({ path: s.projectPath, title: basename(s.projectPath), updatedAt: '' })
      }
      const models = s.models

      const modelIndex = useMemo(() => new Map(models.providers.map(provider => [
        provider.id, new Map((provider.models ?? []).map(model => [model.id, { provider, model }])),
      ])), [models.providers])

      function findModel(providerId, modelId) {
        return modelIndex.get(providerId)?.get(modelId) ?? {}
      }

      function nodeModelLabel(node) {
        const { provider, model } = findModel(node.provider, node.model)
        if (model) return model.name || model.id
        if (node.provider || node.model) return `${node.provider || '?'} / ${node.model || '?'}`
        return t('noModels')
      }

      function nodeEffortLabel(node) {
        if (!node.reasoningEffort) return t('thinkingDefault')
        const { model } = findModel(node.provider, node.model)
        const effort = model?.reasoningEfforts?.find(item => item.id === node.reasoningEffort)
        return effort ? (effort.name || effort.id) : node.reasoningEffort
      }

      function saveStatusText(status) {
        if (status.status === 'saved') return t('saved')
        if (status.status === 'saving') return t('saving')
        if (status.status === 'dirty') return t('dirty')
        if (status.status === 'error') return t('saveFailed', { message: status.message || t('unsaved') })
        return ''
      }

      const rootChildren = []

      if (projectOptions.length === 0 && !s.projectPath) {
        rootChildren.push(h('div', { key: 'empty', className: 'wf-empty-page' },
          h('div', { className: 'wf-node-dot', style: { width: 14, height: 14, flex: '0 0 14px', margin: 0 } }),
          h('h2', null, t('noProject')),
          h('p', null, t('noProjectHint')),
        ))
        return h('div', { className: 'wf-root' }, ...rootChildren)
      }

      const sidebar = h('aside', { className: 'wf-sidebar', key: 'sidebar' },
        h('div', { className: 'wf-side-head' },
          h('div', { className: 'wf-label' }, t('project')),
          h('select', {
            className: 'wf-select',
            value: s.projectPath || '',
            'aria-label': t('project'),
            onChange: event => { void switchProject(event.target.value) },
          }, [
            ...projectOptions.map(project => h('option', { key: project.path, value: project.path }, `${project.title} — ${project.path}`)),
          ]),
        ),
        h('div', { className: 'wf-side-title-row' },
          h('span', { className: 'wf-side-title' }, `${t('workflows')}${s.workflows.length ? ` · ${s.workflows.length}` : ''}`),
          h('button', {
            type: 'button',
            className: 'wf-icon-btn',
            title: t('refresh'),
            'aria-label': t('refresh'),
            onClick: () => { void refreshProject() },
          }, h(RefreshIcon, { size: 15 })),
        ),
        h('div', { className: 'wf-list' },
          s.loadingProject
            ? h('div', { className: 'wf-side-empty' }, t('loading'))
            : s.projectError
              ? h('div', { className: 'wf-side-empty' }, t('projectLoadFailed', { message: s.projectError }))
              : s.workflows.length === 0
                ? h('div', { className: 'wf-side-empty' }, [
                  h('div', { key: 'a', style: { fontWeight: 600, marginBottom: 4 } }, t('workflowListEmpty')),
                  h('div', { key: 'b' }, t('workflowListEmptyHint')),
                ])
                : s.workflows.map(workflow => {
                  const active = workflow.id === s.selectedId
                  const invalid = workflow.valid === false
                  return h('div', {
                    key: workflow.id,
                    className: `wf-list-item${active ? ' is-active' : ''}`,
                    role: 'button',
                    tabIndex: 0,
                    title: invalid ? (workflow.errors || []).join('\n') : workflow.name,
                    onClick: () => { void selectWorkflow(workflow.id) },
                    onKeyDown: event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        void selectWorkflow(workflow.id)
                      }
                    },
                  }, [
                    h('div', { key: 'main', className: 'wf-list-main' },
                      h('span', { className: 'wf-list-name' }, workflow.name || t('workflowDefaultName')),
                      h('span', { className: `wf-list-meta${invalid ? ' is-invalid' : ''}` },
                        invalid
                          ? t('invalidWorkflow')
                          : `${t('nodeCount', { count: workflow.nodes.length })} · ${t('roleCounts', roleCounts(workflow))}`),
                    ),
                    s.confirmDeleteId === workflow.id
                      ? h('div', { key: 'confirm', className: 'wf-list-confirm' },
                        h('button', {
                          type: 'button',
                          className: 'wf-btn wf-btn-danger wf-btn-xs',
                          onClick: event => { event.stopPropagation(); void deleteWorkflow(workflow.id) },
                        }, t('confirmDelete')),
                        h('button', {
                          type: 'button',
                          className: 'wf-btn wf-btn-ghost wf-btn-xs',
                          onClick: event => { event.stopPropagation(); s.confirmDeleteId = null; bump() },
                        }, t('cancel')),
                      )
                      : h('button', {
                        key: 'delete',
                        type: 'button',
                        className: 'wf-icon-btn wf-list-delete',
                        title: t('delete'),
                        'aria-label': t('delete'),
                        onClick: event => {
                          event.stopPropagation()
                          s.confirmDeleteId = workflow.id
                          bump()
                        },
                      }, h(TrashIcon, { size: 14 })),
                  ])
                }),
        ),
        h('div', { className: 'wf-side-foot' },
          h('button', {
            type: 'button',
            className: 'wf-btn wf-btn-primary wf-btn-block',
            onClick: () => newWorkflow(),
          }, [h(PlusIcon, { key: 'icon', size: 15 }), t('newWorkflow')]),
        ),
      )

      let mainContent
      if (!selectedWorkflow) {
        mainContent = h('div', { className: 'wf-empty-main', key: 'main' }, [
          h('h2', { key: 'title' }, s.loadingProject ? t('loading') : t('noWorkflow')),
          h('p', { key: 'hint' }, s.loadingProject ? '' : t('noWorkflowHint')),
          !s.loadingProject ? h('div', { key: 'actions', className: 'wf-empty-actions' },
            h('button', { type: 'button', className: 'wf-btn wf-btn-primary', onClick: () => newWorkflow() },
              [h(PlusIcon, { key: 'icon', size: 15 }), t('newWorkflow')]),
          ) : null,
        ])
      } else {
        const saveText = saveStatusText(s.saveStatus)
        const saveClass = `wf-save is-${s.saveStatus.status || 'idle'}`
        const toolbar = h('div', { className: 'wf-toolbar', key: 'toolbar' }, [
          h('input', {
            key: 'name',
            className: 'wf-workflow-name',
            value: selectedWorkflow.name,
            placeholder: t('namePlaceholder'),
            'aria-label': t('namePlaceholder'),
            onChange: event => setWorkflowName(event.target.value),
          }),
          saveText ? h('span', { key: 'save', className: saveClass, title: s.saveStatus.message || saveText }, [
            h('span', { key: 'dot', className: 'wf-save-dot' }),
            h('span', { key: 'text' }, saveText),
          ]) : null,
          s.saveStatus.status === 'error' && selectedWorkflow.valid !== false
            ? h('button', {
              key: 'retry',
              type: 'button',
              className: 'wf-icon-btn',
              title: t('save'),
              'aria-label': t('save'),
              onClick: () => retrySave(selectedWorkflow.id),
            }, h(RefreshIcon, { size: 14 }))
            : null,
          h('button', {
            key: 'arrange',
            type: 'button',
            className: 'wf-icon-btn',
            title: t('arrange'),
            'aria-label': t('arrange'),
            disabled: selectedWorkflow.nodes.length === 0,
            onClick: () => fitView(true),
          }, h(ArrangeIcon, { size: 16 })),
          h('button', {
            key: 'fit',
            type: 'button',
            className: 'wf-icon-btn',
            title: t('resetView'),
            'aria-label': t('resetView'),
            onClick: () => fitView(),
          }, h(FitIcon, { size: 15 })),
        ])

        const captainExists = workflowHasRole(selectedWorkflow, 'captain')
        const roleButtons = [
          { role: 'captain', label: t('createCaptain'), hint: t('roleCaptainHint'), primary: true },
          { role: 'leader', label: t('createLeader'), hint: t('roleLeaderHint') },
          { role: 'worker', label: t('createWorker'), hint: t('roleWorkerHint') },
        ]
        const floating = h('div', { className: 'wf-float', key: 'float' }, [
          h('div', { key: 'title', className: 'wf-float-title' }, t('addAgent')),
          h('div', { key: 'roles', className: 'wf-role-buttons' }, roleButtons.map(item => h('button', {
            key: item.role,
            type: 'button',
            className: `wf-btn wf-role-btn wf-btn-block${item.primary ? ' wf-btn-primary' : ''}`,
            disabled: models.loading || (item.role === 'captain' && captainExists),
            title: models.loading ? t('modelsLoading') : item.role === 'captain' && captainExists ? t('captainExists') : item.hint,
            onClick: () => createNodeAtCenter(item.role),
          }, [
            h('span', { key: 'dot', className: `wf-role-dot is-${item.role}` }),
            h('span', { key: 'label' }, item.label),
          ]))),
          h('div', { key: 'hint', className: 'wf-float-hint' }, t('createAgentHint')),
        ])

        const graphHandlers = {
          onCanvasPointerDown: handleCanvasPointerDown,
          onCanvasPointerMove: handleCanvasPointerMove,
          onCanvasPointerUp: handleCanvasPointerUp,
          onCanvasContextMenu: handleCanvasContextMenu,
          onNodePointerDown: handleNodePointerDown,
          onNodePointerMove: handleNodePointerMove,
          onNodePointerUp: handleNodePointerUp,
          onNodeContextMenu: handleNodeContextMenu,
          onPortPointerDown: handlePortPointerDown,
          onEdgeSelect: edge => {
            const state = storeRef.current
            state.selectedEdgeId = edge.id
            state.selectedNodeId = null
            state.pendingLink = null
            state.contextMenu = null
            bump()
          },
          onEdgeContextMenu: handleEdgeContextMenu,
        }
        const canvasChildren = [
          h(WorkflowGraph, {
            key: 'graph',
            workflow: selectedWorkflow,
            nodeMap,
            viewport,
            idPrefix: `wf-main-${selectedWorkflow.id}`,
            selectedNodeId: s.selectedNodeId,
            selectedEdgeId: s.selectedEdgeId,
            pendingLink: s.pendingLink,
            interactive: true,
            t,
            modelLabelFor: nodeModelLabel,
            effortLabelFor: nodeEffortLabel,
            canvasRef: canvasCallbackRef,
            handlers: graphHandlers,
            className: 'wf-canvas-svg',
            ariaLabel: selectedWorkflow.name,
          }),
          selectedWorkflow.nodes.length === 0
            ? h('div', { key: 'empty', className: 'wf-empty-canvas' }, [
              h('h3', { key: 'title' }, t('canvasEmptyTitle')),
              h('p', { key: 'hint' }, t('canvasEmptyHint')),
            ])
            : null,
          s.pendingLink ? h('div', { key: 'link-hint', className: 'wf-link-hint' }, t('linkHint')) : null,
        ].filter(Boolean)

        const canvasWrap = h('div', { className: 'wf-canvas-wrap', key: 'canvas-wrap' }, [toolbar, floating, ...canvasChildren])

        let inspector = null
        if (selectedNode) {
          const { provider, model } = findModel(selectedNode.provider, selectedNode.model)
          const efforts = model?.reasoningEfforts || []
          const modelValue = provider && model
            ? JSON.stringify([selectedNode.provider, selectedNode.model])
            : JSON.stringify([selectedNode.provider || '', selectedNode.model || ''])
          const modelOptions = []
          if (!provider || !model) {
            modelOptions.push(h('option', {
              key: 'unavailable',
              value: modelValue,
              disabled: true,
            }, t('modelUnavailable', { provider: selectedNode.provider || '?', model: selectedNode.model || '?' })))
          }
          if (models.loading && models.providers.length === 0) {
            modelOptions.push(h('option', { key: 'loading', value: '', disabled: true }, t('modelsLoading')))
          } else if (!models.loading && models.providers.length === 0) {
            modelOptions.push(h('option', { key: 'none', value: '', disabled: true }, t('noModels')))
          }
          for (const item of models.providers) {
            if (!item.models || item.models.length === 0) continue
            modelOptions.push(h('optgroup', { key: item.id, label: item.name || item.id },
              item.models.map(entry => h('option', {
                key: `${item.id}:${entry.id}`,
                value: JSON.stringify([item.id, entry.id]),
              }, entry.name || entry.id))))
          }
          const effortOptions = [h('option', { key: 'default', value: '' }, t('thinkingDefault'))]
          if (selectedNode.reasoningEffort && !efforts.some(effort => effort.id === selectedNode.reasoningEffort)) {
            effortOptions.push(h('option', {
              key: 'unavailable',
              value: selectedNode.reasoningEffort,
              disabled: true,
            }, t('effortUnavailable', { effort: selectedNode.reasoningEffort })))
          }
          for (const effort of efforts) {
            effortOptions.push(h('option', {
              key: effort.id,
              value: effort.id,
              title: effort.description || '',
            }, effort.name || effort.id))
          }
          const otherCaptainExists = selectedWorkflow.nodes.some(node => node.id !== selectedNode.id && node.role === 'captain')
          const roleHint = selectedNode.role === 'captain'
            ? t('roleCaptainHint')
            : selectedNode.role === 'leader' ? t('roleLeaderHint') : t('roleWorkerHint')

          inspector = h('aside', { className: 'wf-inspector', key: 'inspector' }, [
            h('div', { key: 'head', className: 'wf-inspector-head' }, [
              h('span', { key: 'title', className: 'wf-inspector-title' }, t('agentConfig')),
              h('button', {
                key: 'close',
                type: 'button',
                className: 'wf-icon-btn',
                title: t('close'),
                'aria-label': t('close'),
                onClick: () => clearSelection(),
              }, h(CloseIcon, { size: 16 })),
            ]),
            h('div', { key: 'body', className: 'wf-inspector-body' }, [
              h('label', { key: 'role', className: 'wf-field' }, [
                h('span', { key: 'label', className: 'wf-field-label' }, t('role')),
                h('select', {
                  key: 'input',
                  className: 'wf-select',
                  value: selectedNode.role || 'worker',
                  onChange: event => setNodeRole(selectedNode.id, event.target.value),
                }, [
                  h('option', { key: 'captain', value: 'captain', disabled: otherCaptainExists }, t('roleCaptain')),
                  h('option', { key: 'leader', value: 'leader' }, t('roleLeader')),
                  h('option', { key: 'worker', value: 'worker' }, t('roleWorker')),
                ]),
                h('span', { key: 'hint', className: 'wf-field-hint' }, roleHint),
              ]),
              h('label', { key: 'name', className: 'wf-field' }, [
                h('span', { key: 'label', className: 'wf-field-label' }, t('name')),
                h('input', {
                  key: 'input',
                  className: 'wf-input',
                  value: selectedNode.name,
                  placeholder: t('namePlaceholder'),
                  onChange: event => setNodeField(selectedNode.id, 'name', event.target.value),
                }),
              ]),
              h('label', { key: 'instruction', className: 'wf-field' }, [
                h('span', { key: 'label', className: 'wf-field-label' }, t('instruction')),
                h('textarea', {
                  key: 'input',
                  ref: instructionRef,
                  className: 'wf-textarea',
                  rows: 8,
                  value: selectedNode.instruction,
                  placeholder: t('instructionPlaceholder'),
                  onChange: event => setNodeField(selectedNode.id, 'instruction', event.target.value),
                }),
              ]),
              h('label', { key: 'model', className: 'wf-field' }, [
                h('span', { key: 'label', className: 'wf-field-label' }, t('model')),
                h('select', {
                  key: 'input',
                  className: 'wf-select',
                  value: modelValue,
                  disabled: models.loading && models.providers.length === 0,
                  onChange: event => {
                    try {
                      const [providerId, modelId] = JSON.parse(event.target.value)
                      setNodeModel(selectedNode.id, providerId, modelId)
                    } catch {
                      // Ignore malformed option values.
                    }
                  },
                }, modelOptions),
              ]),
              h('label', { key: 'thinking', className: 'wf-field' }, [
                h('span', { key: 'label', className: 'wf-field-label' }, t('thinking')),
                h('select', {
                  key: 'input',
                  className: 'wf-select',
                  value: selectedNode.reasoningEffort || '',
                  disabled: efforts.length === 0 && !selectedNode.reasoningEffort,
                  onChange: event => setNodeEffort(selectedNode.id, event.target.value),
                }, effortOptions),
                efforts.length === 0 ? h('span', { key: 'hint', className: 'wf-field-hint' }, t('thinkingUnsupported')) : null,
              ]),
            ]),
            h('div', { key: 'foot', className: 'wf-inspector-foot' },
              h('button', {
                type: 'button',
                className: 'wf-btn wf-btn-danger',
                onClick: () => deleteNode(selectedNode.id),
              }, [h(TrashIcon, { key: 'icon', size: 14 }), t('deleteAgent')])),
          ])
        } else if (selectedEdge) {
          const source = nodeMap.get(selectedEdge.source)
          const target = nodeMap.get(selectedEdge.target)
          inspector = h('aside', { className: 'wf-inspector', key: 'inspector' }, [
            h('div', { key: 'head', className: 'wf-inspector-head' }, [
              h('span', { key: 'title', className: 'wf-inspector-title' }, t('edgeConfig')),
              h('button', {
                key: 'close',
                type: 'button',
                className: 'wf-icon-btn',
                title: t('close'),
                'aria-label': t('close'),
                onClick: () => clearSelection(),
              }, h(CloseIcon, { size: 16 })),
            ]),
            h('div', { key: 'body', className: 'wf-inspector-body' }, [
              h('div', { key: 'summary', className: 'wf-edge-summary' },
                `${source?.name || selectedEdge.source} ${t('edgeArrow')} ${target?.name || selectedEdge.target}`),
            ]),
            h('div', { key: 'foot', className: 'wf-inspector-foot' },
              h('button', {
                type: 'button',
                className: 'wf-btn wf-btn-danger',
                onClick: () => deleteEdge(selectedEdge.id),
              }, [h(TrashIcon, { key: 'icon', size: 14 }), t('deleteEdge')])),
          ])
        }

        mainContent = h('div', { className: 'wf-workspace', key: 'workspace' }, [canvasWrap, inspector])
      }

      rootChildren.push(sidebar, h('main', { key: 'main', className: 'wf-main' }, mainContent))

      if (s.contextMenu) {
        const menu = s.contextMenu
        const windowWidth = typeof window !== 'undefined' ? window.innerWidth : 1200
        const windowHeight = typeof window !== 'undefined' ? window.innerHeight : 800
        const left = Math.max(8, Math.min(menu.clientX, windowWidth - 210))
        const top = Math.max(8, Math.min(menu.clientY, windowHeight - 140))
        const items = []
        if (menu.kind === 'canvas' || menu.kind === 'node') {
          const baseX = menu.worldX - NODE_W / 2 + (menu.kind === 'node' ? 24 : 0)
          const baseY = menu.worldY - NODE_H / 2 + (menu.kind === 'node' ? 24 : 0)
          const existingCaptain = Boolean(selectedWorkflow && workflowHasRole(selectedWorkflow, 'captain'))
          items.push({
            label: t('createCaptain'),
            icon: PlusIcon,
            disabled: models.loading || existingCaptain,
            onClick: () => createNodeAt(baseX, baseY, 'captain'),
          })
          items.push({
            label: t('createLeader'),
            icon: PlusIcon,
            disabled: models.loading,
            onClick: () => createNodeAt(baseX + 18, baseY + 18, 'leader'),
          })
          items.push({
            label: t('createWorker'),
            icon: PlusIcon,
            disabled: models.loading,
            onClick: () => createNodeAt(baseX + 36, baseY + 36, 'worker'),
          })
        }
        if (menu.kind === 'node') {
          items.push({ label: t('deleteAgent'), icon: TrashIcon, danger: true, onClick: () => deleteNode(menu.targetId) })
        }
        if (menu.kind === 'edge') {
          items.push({ label: t('deleteEdge'), icon: TrashIcon, danger: true, onClick: () => deleteEdge(menu.targetId) })
        }
        rootChildren.push(h('div', {
          key: 'context-backdrop',
          className: 'wf-context-backdrop',
          onPointerDown: () => {
            storeRef.current.contextMenu = null
            bump()
          },
          onContextMenu: event => event.preventDefault(),
        }))
        rootChildren.push(h('div', {
          key: 'context-menu',
          className: 'wf-context-menu',
          style: { left, top },
          role: 'menu',
        }, items.map((item, index) => h('button', {
          key: `${item.label}-${index}`,
          type: 'button',
          role: 'menuitem',
          disabled: Boolean(item.disabled),
          className: `wf-context-item${item.danger ? ' is-danger' : ''}`,
          onClick: () => {
            if (item.disabled) return
            storeRef.current.contextMenu = null
            bump()
            item.onClick()
          },
        }, [
          h(item.icon, { key: 'icon', size: 15 }),
          h('span', { key: 'label' }, item.label),
        ]))))
      }

      if (s.toast) {
        rootChildren.push(h('div', {
          key: 'toast',
          className: `wf-toast${s.toast.tone === 'error' ? ' is-error' : ''}`,
          role: 'status',
        }, s.toast.message))
      }

      return h('div', { className: 'wf-root' }, ...rootChildren)
    }

    function graphBounds(nodes) {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const node of nodes) {
        minX = Math.min(minX, node.position.x)
        minY = Math.min(minY, node.position.y)
        maxX = Math.max(maxX, node.position.x + NODE_W)
        maxY = Math.max(maxY, node.position.y + NODE_H)
      }
      return { minX, minY, width: maxX - minX, height: maxY - minY }
    }

    function fitViewport(bounds, rect, panel) {
      const padding = 24
      function fit(width, top) {
        const zoom = Math.min(
          Math.max(1, width - padding * 2) / bounds.width,
          Math.max(1, rect.height - top - padding) / bounds.height,
          1.2,
        )
        return {
          zoom,
          x: (width - bounds.width * zoom) / 2 - bounds.minX * zoom,
          y: top + (rect.height - top - padding - bounds.height * zoom) / 2 - bounds.minY * zoom,
        }
      }
      const toolbarSpace = 72
      if (!panel) return fit(rect.width, toolbarSpace)
      // Use the larger unobstructed area beside or below the floating controls.
      const beside = fit(panel.left - rect.left, toolbarSpace)
      const below = fit(rect.width, Math.max(toolbarSpace, panel.bottom - rect.top + padding))
      return beside.zoom >= below.zoom ? beside : below
    }

    function graphViewBox(workflow) {
      const nodes = workflow?.nodes || []
      if (nodes.length === 0) return { x: 0, y: 0, width: 800, height: 420 }
      const { minX, minY, width, height } = graphBounds(nodes)
      const padding = 56
      return {
        x: minX - padding,
        y: minY - padding,
        width: Math.max(420, width + padding * 2),
        height: Math.max(280, height + padding * 2),
      }
    }

    function PreviewBody(props) {
      const t = typeof props.t === 'function' ? props.t : translateFallback
      const tabInfo = typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
      const params = tabInfo?.tab?.navigation?.params || {}
      const project = typeof params.project === 'string' ? params.project : ''
      const workflowId = typeof params.workflowId === 'string' ? params.workflowId : ''
      const revision = tabInfo?.tab?.navigation?.revision ?? 0
      const [state, setState] = useState({ loading: true, error: null, workflow: null })

      useEffect(() => {
        let cancelled = false
        if (!project || !workflowId) {
          setState({ loading: false, error: t('previewLoadFailed', { message: 'missing project or workflowId' }), workflow: null })
          return () => { cancelled = true }
        }
        setState(previous => ({ ...previous, loading: true, error: null }))
        apiGet(`project?path=${encodeURIComponent(project)}`).then(result => {
          if (cancelled) return
          const workflow = (result.workflows || []).find(item => item.id === workflowId)
          if (!workflow) {
            setState({ loading: false, error: t('previewLoadFailed', { message: `未找到 ${workflowId}` }), workflow: null })
            return
          }
          setState({ loading: false, error: null, workflow })
        }).catch(error => {
          if (!cancelled) {
            setState({ loading: false, error: t('previewLoadFailed', { message: error?.message || String(error) }), workflow: null })
          }
        })
        return () => { cancelled = true }
      }, [project, workflowId, revision])

      if (state.loading) {
        return h('div', { className: 'wf-preview' }, [
          h('div', { key: 'loading', className: 'wf-preview-empty' }, t('previewLoading')),
        ])
      }
      if (state.error) {
        return h('div', { className: 'wf-preview' }, [
          h('div', { key: 'error', className: 'wf-preview-empty' }, state.error),
        ])
      }
      const workflow = state.workflow
      return h('div', { className: 'wf-preview' }, [
        h('div', { key: 'head', className: 'wf-preview-head' }, [
          h('div', { key: 'name', className: 'wf-preview-name' }, workflow.name || t('workflowDefaultName')),
          workflow.description ? h('div', { key: 'desc', className: 'wf-preview-desc' }, workflow.description) : null,
          h('div', { key: 'meta', className: 'wf-preview-meta' },
            `${t('nodeCount', { count: workflow.nodes.length })} · ${t('roleCounts', roleCounts(workflow))}`),
        ]),
        h('div', { key: 'canvas', className: 'wf-preview-canvas' }, [
          workflow.nodes.length === 0
            ? h('div', { key: 'empty', className: 'wf-preview-empty' }, t('previewEmpty'))
            : h(WorkflowGraph, {
              key: 'graph',
              workflow,
              viewBox: graphViewBox(workflow),
              idPrefix: `wf-preview-${workflow.id}`,
              interactive: false,
              t,
              modelLabelFor: node => node.model || '?',
              effortLabelFor: node => node.reasoningEffort || t('thinkingDefault'),
              className: 'wf-preview-svg',
              ariaLabel: workflow.name,
            }),
          h('div', { key: 'hint', className: 'wf-preview-hint' }, t('previewHint')),
        ]),
      ])
    }

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        const t = ctx.locale.bind('workflow')
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const style = document.createElement('style')
          style.setAttribute('data-visual-workflow-style', '')
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'visual-workflow: global styles')
        ctx.effect(() => ctx.locale.register('workflow', 'zh', ZH))
        ctx.effect(() => ctx.locale.register('workflow', 'en', EN))

        const openPreview = (event) => {
          if (!event?.project || !event?.workflowId) return false
          if (!ctx.sidebarRight || typeof ctx.sidebarRight.openTab !== 'function') return false
          try {
            ctx.sidebarRight.openTab(WORKFLOW_PREVIEW_KIND, {
              params: { project: event.project, workflowId: event.workflowId },
            })
            return true
          } catch {
            return false
          }
        }

        function UiBridge() {
          useEffect(() => {
            let cancelled = false
            let timer = null
            const cursors = new Map()
            async function poll() {
              if (cancelled) return
              try {
                const sessionId = ctx.sidebarRight.mounted.getSnapshot()
                if (sessionId) await pollSession(sessionId)
              } catch {
                // Polling failures are retried below.
              }
              if (!cancelled) timer = setTimeout(poll, 700)
            }
            async function pollSession(sessionId) {
              const cursor = cursors.get(sessionId) ?? 0
              const data = await apiGet(`ui/events?sessionId=${encodeURIComponent(sessionId)}&after=${cursor}`)
              for (const event of data.events || []) {
                if (cancelled || ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return
                if (event.sessionId !== sessionId) continue
                if (event.type === 'preview-workflow' && !openPreview(event)) break
                await apiPost('ui/ack', { seq: event.seq, sessionId })
                cursors.set(sessionId, event.seq)
              }
            }
            void poll()
            return () => {
              cancelled = true
              if (timer) clearTimeout(timer)
            }
          }, [])
          return null
        }

        function PanelIcon({ size = 18 }) {
          return h(WorkflowIcon, { size })
        }

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'visual-workflow',
          order: 40,
          label: () => t('title'),
        }, PanelIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'visual-workflow',
          locale: 'workflow',
        }, WorkflowPage))

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: WORKFLOW_PREVIEW_ID,
          kind: WORKFLOW_PREVIEW_KIND,
          title: () => t('previewTitle'),
        }), 'visual-workflow: preview tab type')

        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: WORKFLOW_PREVIEW_ID,
          locale: 'workflow',
        }, PreviewBody))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'visual-workflow-ui-bridge',
          order: 90,
        }, UiBridge))
      },
    }
  },
})
