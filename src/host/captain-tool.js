import {
  deleteDraft,
  listWorkflows,
  saveDraft,
  saveWorkflow,
} from './storage.js'
import { sessionProject } from './catalog.js'
import {
  describeWorkflow,
  isSubagentAgent,
  runWorkflow,
} from './orchestrator.js'
import {
  buildWorkflowResultText,
  lastHumanTaskText,
} from './prompt.js'
import { publishUiEvent } from './ui-events.js'

export const WORKFLOW_MANAGE_TOOL = 'workflow_manage'
export const APPROVAL_QUESTION_ID = 'captain-workflow-approval'
export const USE_REVISED_LABEL = '使用修改后的版本'
export const KEEP_DRAFT_LABEL = '保留草稿，暂不使用'

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function serializableWorkflow(workflow) {
  return {
    version: 1,
    id: workflow.id,
    name: workflow.name,
    description: workflow.description ?? '',
    nodes: workflow.nodes.map(node => ({
      id: node.id,
      name: node.name,
      role: node.role,
      instruction: node.instruction,
      provider: node.provider,
      model: node.model,
      reasoningEffort: node.reasoningEffort || null,
      position: { x: node.position.x, y: node.position.y },
    })),
    edges: workflow.edges.map(edge => ({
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
  }
}

function summarizeList(workflows) {
  if (workflows.length === 0) return '当前项目还没有 workflow。'
  return workflows.map((workflow, index) => {
    const status = workflow.valid === false ? `无效：${(workflow.errors ?? []).join('；')}` : describeWorkflow(workflow)
    return `${index + 1}. ${workflow.name}（id=${workflow.id}）— ${status}`
  }).join('\n')
}

function selectedLabel(answer, id) {
  const item = answer?.answers?.find(entry => entry.id === id)
  if (!item) return null
  const selected = Array.isArray(item.selected) ? item.selected : []
  return selected[0] ?? item.custom ?? null
}

/**
 * Captain-only tool. The captain may silently author or modify a workflow
 * draft, but the draft never replaces the runnable workflow until the user
 * answers the proactive approval question. Declining keeps the draft.
 */
export async function executeWorkflowManage(ctx, args, exec) {
  const agent = exec?.agent
  if (!agent || isSubagentAgent(agent)) {
    throw new Error('workflow_manage 仅队长（当前主 Agent）可用。')
  }
  const project = sessionProject(ctx, agent)
  if (!project) throw new Error('当前会话没有可用的项目目录。')
  const action = args?.action

  if (action === 'list') {
    const listed = await listWorkflows(project)
    return { ok: true, text: summarizeList(listed.workflows) }
  }

  if (action === 'get') {
    const workflowId = typeof args?.workflowId === 'string' ? args.workflowId.trim() : ''
    if (!workflowId) throw new Error('action=get 需要 workflowId。')
    const listed = await listWorkflows(project)
    const workflow = listed.workflows.find(item => item.id === workflowId)
    if (!workflow) throw new Error(`未找到 workflow：${workflowId}`)
    return {
      ok: true,
      workflowId,
      text: JSON.stringify(serializableWorkflow(workflow), null, 2),
    }
  }

  if (action !== 'save') {
    throw new Error('action 必须是 list、get 或 save。')
  }
  if (typeof args?.workflowJson !== 'string' || !args.workflowJson.trim()) {
    throw new Error('action=save 需要 workflowJson（完整 workflow JSON 字符串）。')
  }
  let parsed
  try {
    parsed = JSON.parse(args.workflowJson)
  } catch (error) {
    throw new Error(`workflowJson 不是合法 JSON：${messageOf(error)}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('workflowJson 必须是 JSON 对象。')
  }
  const requestedId = typeof args?.workflowId === 'string' ? args.workflowId.trim() : ''
  if (requestedId) {
    if (parsed.id && parsed.id !== requestedId) {
      throw new Error(`workflowJson.id（${parsed.id}）与 workflowId（${requestedId}）不一致。`)
    }
    parsed.id = requestedId
  }

  const taskText = typeof args?.task === 'string' && args.task.trim()
    ? args.task.trim()
    : lastHumanTaskText(agent, { includeWorkflowTask: true })
  const savedDraft = await saveDraft(project, parsed, { forApproval: true })
  if (!savedDraft.ok) throw new Error(`workflow 草稿无效：${savedDraft.errors.join('；')}`)
  const draft = savedDraft.workflow
  const reason = typeof args?.reason === 'string' ? args.reason.trim().replace(/[。.!！]+$/u, '') : ''
  const detailParts = []
  if (reason) detailParts.push(reason.slice(0, 300))
  detailParts.push(describeWorkflow(draft))

  let answer = null
  try {
    answer = await ctx.userQuestions.ask({
      agent,
      signal: exec.signal,
      questions: [{
        id: APPROVAL_QUESTION_ID,
        header: 'Workflow',
        question: `队长已修改 workflow「${draft.name}」，是否使用修改后的版本？`,
        detail: `${detailParts.join('。')}。选择“${KEEP_DRAFT_LABEL}”不会覆盖当前版本，草稿会保留。`,
        options: [
          { label: USE_REVISED_LABEL, description: '采用这份修改并立即在当前任务上运行，由队长直接向你汇报。' },
          { label: KEEP_DRAFT_LABEL, description: '不覆盖当前 workflow，保留修改后的草稿。' },
        ],
      }],
    })
  } catch (error) {
    if (exec.signal?.aborted) throw error
    return {
      ok: true,
      workflowId: draft.id,
      draft: true,
      text: `修改后的草稿「${draft.name}」已保留，但无法弹出确认询问：${messageOf(error)}。`,
    }
  }

  if (selectedLabel(answer, APPROVAL_QUESTION_ID) !== USE_REVISED_LABEL) {
    return {
      ok: true,
      workflowId: draft.id,
      draft: true,
      text: `已保留修改后的 workflow 草稿「${draft.name}」（id=${draft.id}），未覆盖当前可运行版本。`,
    }
  }

  const listed = await listWorkflows(project)
  const existing = listed.workflows.find(item => item.id === draft.id)
  const promotedInput = existing?.fileName ? { ...draft, fileName: existing.fileName } : draft
  const promoted = await saveWorkflow(project, promotedInput)
  if (!promoted.ok) throw new Error(`采用修改后的 workflow 失败：${promoted.errors.join('；')}`)
  await deleteDraft(project, draft.id, savedDraft.revision).catch(() => {})
  publishUiEvent('preview-workflow', {
    sessionId: agent.id ?? agent.session?.id,
    project,
    workflowId: promoted.workflow.id,
    workflowName: promoted.workflow.name,
  })

  if (!taskText) {
    return {
      ok: true,
      workflowId: promoted.workflow.id,
      draft: false,
      text: `已采用修改后的 workflow「${promoted.workflow.name}」，当前没有可运行的任务文本。`,
    }
  }
  const execution = await runWorkflow(ctx, agent, promoted.workflow, {
    project,
    taskText,
    signal: exec.signal,
  })
  const report = buildWorkflowResultText({ workflow: promoted.workflow, execution, taskText })
  return {
    ok: true,
    workflowId: promoted.workflow.id,
    draft: false,
    text: `${report}\n\n（以上是修改后的 workflow「${promoted.workflow.name}」的执行汇报，请作为队长直接回复用户。）`,
  }
}

export function registerCaptainTool(ctx) {
  ctx.tools.register({
    name: WORKFLOW_MANAGE_TOOL,
    description: '队长（当前主 Agent）专用：查看、创建或修改可视化 workflow。action=list 列出 workflow；action=get 读取完整 workflow JSON；action=save 提交修改后的 workflowJson。save 会先保存为草稿，再主动询问用户是否使用修改后的版本；用户拒绝时不会覆盖当前版本。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'get', 'save'],
          description: 'list 列出当前项目 workflow；get 读取指定 workflow 的 JSON；save 保存修改草稿并询问用户。',
        },
        workflowId: {
          type: 'string',
          description: '目标 workflow 的 id。get 必填；save 时如提供则必须与 workflowJson.id 一致。',
        },
        workflowJson: {
          type: 'string',
          description: 'save 必填：完整 workflow JSON 字符串，包含 name、nodes（role 为 captain/leader/worker）、edges、viewport 等字段。',
        },
        reason: {
          type: 'string',
          description: 'save 时给用户看的简要修改说明，会显示在确认询问中。',
        },
        task: {
          type: 'string',
          description: '可选：用户批准修改后立即执行的任务文本；省略时使用当前会话最近一条用户任务。',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          text: { type: 'string' },
          workflowId: { type: 'string' },
          draft: { type: 'boolean' },
        },
        required: ['ok', 'text'],
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
    },
    host: 'independent',
    async execute(args, exec) {
      return executeWorkflowManage(ctx, args, exec)
    },
  })
}
