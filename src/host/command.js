import { loadRunnableWorkflows, saveWorkflow } from './storage.js'
import { sessionProject } from './catalog.js'
import { generateWorkflowDraft } from './generator.js'
import {
  answerSelection,
  buildWorkflowQuestion,
  describeWorkflow,
  isSubagentAgent,
  pickWorkflowFromAnswer,
  runWorkflow,
  submitWorkflowResultToAgent,
} from './orchestrator.js'
import { lastHumanTaskText } from './prompt.js'
import { publishUiEvent } from './ui-events.js'

export const CANCEL_LABEL = '取消'
export const RUN_GENERATED_LABEL = '使用并执行'
export const KEEP_DRAFT_LABEL = '保留草稿，暂不执行'
export const GENERATED_QUESTION_ID = 'workflow-generated-confirm'

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function buildExistingQuestion(workflows) {
  const { labels, question } = buildWorkflowQuestion(workflows)
  return {
    labels,
    question: {
      ...question,
      header: 'Workflow',
      question: '选择要使用的 workflow：',
      detail: '选中后会立即运行；队长由当前主 Agent 担任并直接向你汇报。',
      options: [
        ...question.options.filter(option => option.label !== '不使用'),
        { label: CANCEL_LABEL, description: '取消本次 /workflow 指令。' },
      ],
    },
  }
}

/**
 * Human slash command `/workflow [task]`.
 *
 * - Existing runnable workflows: show a list, then run the chosen one and hand
 *   its reports to the main Agent (captain) for the final reply.
 * - No runnable workflow: the current conversation model authors a draft, the
 *   draft is saved, a right-sidebar preview is opened, and the user is asked
 *   whether to execute it. Declining or skipping keeps the draft.
 */
export async function executeWorkflowCommand(ctx, invocation) {
  const { agent, rawInput, signal } = invocation
  if (!agent || isSubagentAgent(agent)) {
    return { kind: 'error', text: 'workflow 指令只能在主对话中使用。' }
  }
  const project = sessionProject(ctx, agent)
  if (!project) return { kind: 'error', text: '当前会话没有可用的项目目录。' }
  const typedTask = String(rawInput ?? '').trim()
  const taskText = typedTask || lastHumanTaskText(agent)

  let listed
  try {
    listed = await loadRunnableWorkflows(project)
  } catch (error) {
    return { kind: 'error', text: `读取 workflow 失败：${messageOf(error)}` }
  }

  signal?.throwIfAborted()
  if (listed.workflows.length > 0) {
    if (!taskText) {
      return { kind: 'error', text: '请在 /workflow 后写明任务，或先在对话中发送任务描述，再使用 /workflow。' }
    }
    const { labels, question } = buildExistingQuestion(listed.workflows)
    let answer
    try {
      answer = await ctx.userQuestions.ask({ agent, signal, questions: [question] })
    } catch (error) {
      if (signal?.aborted) throw error
      return { kind: 'error', text: `无法弹出 workflow 选择列表：${messageOf(error)}` }
    }
    const selected = answerSelection(answer, question.id)
    if (!selected || selected === CANCEL_LABEL) return { kind: 'success', text: '已取消。' }
    const chosen = pickWorkflowFromAnswer(listed.workflows, labels, answer)
    if (!chosen) return { kind: 'error', text: '没有识别到所选的 workflow，请重试。' }
    let execution
    try {
      execution = await runWorkflow(ctx, agent, chosen, { project, taskText, signal })
    } catch (error) {
      if (signal?.aborted) throw error
      return { kind: 'error', text: `运行 workflow「${chosen.name}」失败：${messageOf(error)}` }
    }
    submitWorkflowResultToAgent(agent, { workflow: chosen, execution, taskText })
    return {
      kind: 'success',
      text: `已运行 workflow「${chosen.name}」，队长（当前主 Agent）正在汇总并回复。`,
    }
  }

  if (!taskText) {
    return {
      kind: 'error',
      text: '当前项目没有可用的 workflow。请提供任务描述，例如 `/workflow 帮我调研……`，或先发送任务消息再输入 `/workflow`。',
    }
  }

  let generated
  try {
    generated = await generateWorkflowDraft(ctx, agent, { project, taskText, signal })
  } catch (error) {
    if (signal?.aborted) throw error
    return { kind: 'error', text: `自动创建 workflow 失败：${messageOf(error)}` }
  }

  let saved
  try {
    signal?.throwIfAborted()
    saved = await saveWorkflow(project, generated.workflow, { createOnly: true, signal })
  } catch (error) {
    if (signal?.aborted) throw error
    return { kind: 'error', text: `保存自动创建的 workflow 失败：${messageOf(error)}` }
  }
  signal?.throwIfAborted()
  if (!saved.ok) {
    return { kind: 'error', text: `自动生成的 workflow 未通过校验：${saved.errors.join('；')}` }
  }
  const workflow = saved.workflow
  publishUiEvent('preview-workflow', {
    sessionId: agent.id ?? agent.session?.id,
    project,
    workflowId: workflow.id,
    workflowName: workflow.name,
  })

  const counts = describeWorkflow(workflow)
  let answer = null
  try {
    answer = await ctx.userQuestions.ask({
      agent,
      signal,
      questions: [{
        id: GENERATED_QUESTION_ID,
        header: 'Workflow',
        question: `已由当前模型创建 workflow「${workflow.name}」。是否以这个 workflow 执行当前任务？`,
        detail: `${counts}。右侧栏已打开预览；选择“${KEEP_DRAFT_LABEL}”会保留草稿，稍后可在 Workflow 页面查看。`,
        options: [
          { label: RUN_GENERATED_LABEL, description: '立即按层级运行领队与普通 Agent，并由队长（主 Agent）汇报。' },
          { label: KEEP_DRAFT_LABEL, description: '保留刚创建的 workflow，本次不执行。' },
        ],
      }],
    })
  } catch (error) {
    if (signal?.aborted) throw error
    return {
      kind: 'success',
      text: `已生成并保留 workflow「${workflow.name}」，但确认询问未能弹出：${messageOf(error)}。可在 Workflow 页面查看或稍后使用。`,
    }
  }

  signal?.throwIfAborted()
  const selected = answerSelection(answer, GENERATED_QUESTION_ID)
  if (selected !== RUN_GENERATED_LABEL) {
    return {
      kind: 'success',
      text: `已保留 workflow「${workflow.name}」，可在 Workflow 页面查看或稍后使用。`,
    }
  }

  let execution
  try {
    execution = await runWorkflow(ctx, agent, workflow, { project, taskText, signal })
  } catch (error) {
    if (signal?.aborted) throw error
    return { kind: 'error', text: `workflow 已保留，但运行失败：${messageOf(error)}` }
  }
  submitWorkflowResultToAgent(agent, { workflow, execution, taskText })
  return {
    kind: 'success',
    text: `已使用新 workflow「${workflow.name}」运行，队长（当前主 Agent）正在汇总并回复。`,
  }
}

export function registerWorkflowCommand(ctx) {
  ctx.commands.register({
    name: 'workflow',
    description: '使用现有 workflow；没有可用 workflow 时由当前模型创建、预览并确认',
    input: { hint: '[任务描述]' },
    handler: invocation => executeWorkflowCommand(ctx, invocation),
  })
}
