import { randomUUID } from 'node:crypto'

export const ROLE_LABELS = {
  captain: '队长',
  leader: '领队',
  worker: '普通',
}

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? '普通'
}

export function extractText(blocks) {
  if (!Array.isArray(blocks)) return ''
  return blocks
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n\n')
    .trim()
}

export function extractTaskText(messages) {
  if (!Array.isArray(messages)) return ''
  const texts = []
  for (const message of messages) {
    if (!message || message.source?.kind !== 'user' || !Array.isArray(message.content)) continue
    const text = extractText(message.content)
    if (text) texts.push(text)
  }
  return texts.join('\n\n').trim()
}

/**
 * Read the most recent human task from the durable session history. Used by
 * `/workflow` and the captain tool when no new task text accompanies a call.
 */
export function lastHumanTaskText(agent, { includeWorkflowTask = false } = {}) {
  try {
    const messages = agent?.session?.deriveMessages?.()
    if (Array.isArray(messages)) {
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        const message = messages[index]
        if (!message || message.role !== 'user') continue
        if (includeWorkflowTask && message.source?.kind === 'visual-workflow') {
          if (typeof message.source.taskText === 'string') return message.source.taskText.trim()
          // Older reports stored the command task only in their formatted text.
          const report = extractText(message.content)
          const task = report.match(/(?:^|\n)## 原始用户任务\n([\s\S]*?)\n\n## 执行状态\n/)
          if (task) return task[1].trim() === '（任务内容见当前对话历史）' ? '' : task[1].trim()
          return ''
        }
        if (message.source?.kind !== 'user') continue
        const text = extractText(message.content)
        if (text) return text
      }
    }
  } catch {
    // Fall through to empty task text.
  }
  return ''
}

/**
 * Short bounded recent conversation used as planning context for automatic
 * workflow generation.
 */
export function recentConversationText(agent, limit = 6000) {
  try {
    const messages = agent?.session?.deriveMessages?.()
    if (!Array.isArray(messages)) return ''
    const chunks = []
    for (const message of messages) {
      if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue
      // User-role messages also carry injected workflow reports and runtime
      // context; only real human messages belong in the planning context.
      if (message.role === 'user' && message.source?.kind !== 'user') continue
      const text = extractText(message.content)
      if (!text) continue
      chunks.push(`${message.role === 'user' ? '用户' : '助手'}：${text}`)
    }
    const joined = chunks.slice(-8).join('\n\n')
    return joined.length > limit ? joined.slice(-limit) : joined
  } catch {
    return ''
  }
}

export function nameCounts(workflow) {
  const counts = new Map()
  for (const node of workflow.nodes) counts.set(node.name, (counts.get(node.name) ?? 0) + 1)
  return counts
}

export function nodeDisplayName(node, counts) {
  const count = counts.get(node.name) ?? 0
  if (count <= 1) return node.name
  return `${node.name} [${String(node.id).slice(-4)}]`
}

export function buildWorkerPrompt({ workflow, worker, supervisor, taskText, counts = nameCounts(workflow) }) {
  const supervisorRole = supervisor?.role === 'leader' ? '领队' : '队长'
  const sections = [
    `你是可视化工作流「${workflow.name}」中的普通 Agent「${nodeDisplayName(worker, counts)}」。你向${supervisorRole}「${supervisor ? nodeDisplayName(supervisor, counts) : '（未指定）'}」负责，只完成分配给你的职责，不直接向用户提问。`,
    `## 你的职责\n${worker.instruction.trim()}`,
  ]
  if (supervisor?.instruction?.trim()) {
    sections.push(`## ${supervisorRole}的职责与分配背景\n${supervisor.instruction.trim()}`)
  }
  sections.push(`## 原始用户任务\n${taskText || '（原始消息没有文本内容）'}`)
  sections.push('请直接输出本节点的最终结果，作为给上级的报告；不要复述这些说明。')
  return sections.join('\n\n')
}

export function buildLeaderPrompt({ workflow, leader, captain, workers = [], workerResults = [], taskText, counts = nameCounts(workflow) }) {
  const sections = [
    `你是可视化工作流「${workflow.name}」中的领队「${nodeDisplayName(leader, counts)}」。你是真实的 DSH 子 Agent，向队长（当前对话主 Agent）负责：先审阅固定普通 Agent 的汇报，必要时临时创建普通 Agent 协助，最后向队长提交清晰、可核验的报告。`,
    `## 领队指令\n${leader.instruction.trim()}`,
  ]
  if (captain?.instruction?.trim()) {
    sections.push(`## 队长职责与指令\n${captain.instruction.trim()}`)
  }
  sections.push(`## 原始用户任务\n${taskText || '（原始消息没有文本内容）'}`)

  if (workers.length === 0) {
    sections.push('## 固定普通 Agent 的汇报\n（本节点没有预设的固定普通 Agent）')
  } else {
    const resultsById = new Map(workerResults.map(result => [result.id, result]))
    const reports = workers.map(worker => {
      const outcome = resultsById.get(worker.id) ?? { state: 'skipped', reason: '未执行' }
      const name = nodeDisplayName(worker, counts)
      if (outcome.state === 'completed') {
        const output = String(outcome.output ?? '').trim() || '（无文本输出）'
        return `### 普通 Agent「${name}」— 完成\n${output}`
      }
      if (outcome.state === 'failed') {
        const partial = outcome.partialOutput
          ? `\n\n已产生的部分输出：\n${String(outcome.partialOutput).trim()}`
          : ''
        return `### 普通 Agent「${name}」— 失败\n错误：${outcome.error || '未知错误'}${partial}`
      }
      return `### 普通 Agent「${name}」— 未执行\n原因：${outcome.reason || '未执行'}`
    })
    sections.push(`## 固定普通 Agent 的汇报\n${reports.join('\n\n')}`)
  }

  sections.push([
    '## 临时创建普通 Agent',
    '你可以根据任务需要，使用当前可用的 `subagent` 工具临时创建普通 Agent（仅本次执行有效，不要创建队长或领队，也不要修改 workflow 文件）。固定普通 Agent 已执行完毕，不需要重复创建同一职责的 Agent。',
    '如果确实需要额外协助：',
    '1. 给临时普通 Agent 写清独立、自包含的任务；相互独立的任务可在同一条消息中同时启动。',
    '2. 启动后使用 `wait_agent` 等待完成通知并收集其最终输出；不要在等待期间直接结束本次汇报。',
    '3. 若某个临时普通 Agent 失败，评估是否可自行补救，并在给队长的报告中如实说明失败和影响。',
    '4. 如果不需要额外 Agent，或当前环境没有 `subagent` 工具，请直接基于已有信息完成工作。',
  ].join('\n'))

  sections.push([
    '## 给队长的最终报告',
    '请直接输出报告正文，包括：',
    '- 已完成的关键结论与证据；',
    '- 固定普通 Agent 和临时普通 Agent 的产出摘要（如有）；',
    '- 失败、阻塞或未完成的部分，以及你对队长或用户的建议；',
    '- 如创建了临时 Agent，列出它们的名称/职责与结果。',
    '不要编造未执行的结果，不要直接面向用户提问。',
  ].join('\n'))
  return sections.join('\n\n')
}

function truncate(text, limit) {
  const value = String(text ?? '').trim()
  if (value.length <= limit) return value
  return `${value.slice(0, limit)}\n…（已截断，原文共 ${value.length} 字符）`
}

function branchStateLabel(branch) {
  if (branch.state === 'completed') return '完成'
  if (branch.state === 'failed') return '失败'
  return '未执行'
}

/**
 * Model-facing report injected into the captain (the main Agent). The captain
 * owns the final user-facing answer; this text never pretends to be the final
 * reply itself.
 */
export function buildWorkflowResultText({ workflow, execution, taskText = '' }) {
  const counts = nameCounts(workflow)
  const captain = workflow.nodes.find(node => node.role === 'captain')
  const branches = Array.isArray(execution.branches) ? execution.branches : []
  const failed = execution.failed ?? []
  const skipped = execution.skipped ?? []
  const hasFailure = failed.length > 0 || skipped.length > 0 || branches.some(branch => branch.state !== 'completed')
  const lines = [
    `你是可视化工作流「${workflow.name}」的队长，也是当前对话的主 Agent。以下是你麾下领队和普通 Agent 的汇报。请直接面向用户生成最终回复，由你负责综合、取舍和说明，不要声称需要等待其他 Agent。`,
  ]
  if (captain?.instruction?.trim()) {
    lines.push(`## 队长职责\n${captain.instruction.trim()}`)
  }
  lines.push(`## 原始用户任务\n${taskText || '（任务内容见当前对话历史）'}`)
  lines.push(`## 执行状态\n${hasFailure ? '部分分支失败或未完成，完整情况如下。' : '所有分支均已完成。'}`)

  if (branches.length === 0) {
    lines.push('## 分支汇报\n（没有可执行的领队或普通 Agent）')
  } else {
    const parts = branches.map(branch => {
      const role = roleLabel(branch.role)
      const head = `### ${branch.name}（${role}）— ${branchStateLabel(branch)}`
      const body = []
      if (branch.state === 'completed') {
        body.push(String(branch.output ?? '').trim() || '（无文本输出）')
      } else if (branch.state === 'failed') {
        body.push(`错误：${branch.error || '未知错误'}`)
        if (branch.partialOutput) body.push(`已产生的部分输出：\n${String(branch.partialOutput).trim()}`)
      } else {
        body.push(`原因：${branch.reason || '未执行'}`)
      }
      const children = Array.isArray(branch.children) ? branch.children : []
      if (children.length > 0) {
        const childLines = children.map(child => {
          const label = `${child.name}（${roleLabel(child.role)}）— ${branchStateLabel(child)}`
          if (child.state === 'completed') {
            return `#### ${label}\n${truncate(child.output, 2200) || '（无文本输出）'}`
          }
          if (child.state === 'failed') {
            const partial = child.partialOutput ? `\n部分输出：\n${truncate(child.partialOutput, 1200)}` : ''
            return `#### ${label}\n错误：${child.error || '未知错误'}${partial}`
          }
          return `#### ${label}\n原因：${child.reason || '未执行'}`
        }).join('\n\n')
        body.push(`#### 下属节点明细\n${childLines}`)
      }
      return `${head}\n${body.join('\n\n')}`
    })
    lines.push(`## 分支汇报\n${parts.join('\n\n')}`)
  }

  const nodesById = new Map(workflow.nodes.map(node => [node.id, node]))
  if (failed.length > 0) {
    lines.push(`## 失败节点\n${failed.map(item => {
      const node = nodesById.get(item.id)
      const name = node ? nodeDisplayName(node, counts) : item.id
      return `- ${name}：${item.error || '未知错误'}`
    }).join('\n')}`)
  }
  if (skipped.length > 0) {
    lines.push(`## 未执行节点\n${skipped.map(item => {
      const node = nodesById.get(item.id)
      const name = node ? nodeDisplayName(node, counts) : item.id
      return `- ${name}：${item.reason || '未执行'}`
    }).join('\n')}`)
  }

  lines.push(hasFailure
    ? '请如实说明失败、未执行和已完成的部分，不要编造这些节点的结果，也不要声称自己没有运行过该工作流。'
    : '请综合以上结果直接回答用户，不要声称自己没有运行过该工作流。')
  return lines.join('\n\n')
}

export function createWorkflowResultMessage({ workflow, execution, taskText = '', runId = randomUUID() }) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: buildWorkflowResultText({ workflow, execution, taskText }) }],
    source: {
      kind: 'visual-workflow',
      workflowId: workflow.id,
      workflowName: workflow.name,
      taskText,
      runId,
    },
  }
}

/**
 * Prompt used by `/workflow` when the current model must author a new graph.
 */
export function buildWorkflowAuthoringPrompt({ taskText, conversation, projectName, catalog, defaultSelection, previousOutput, validationErrors }) {
  const models = []
  for (const provider of catalog?.providers ?? []) {
    for (const model of provider.models ?? []) {
      const efforts = (model.reasoningEfforts ?? []).map(effort => effort.id)
      models.push(`- provider=${provider.id} model=${model.id} name=${model.name} efforts=${efforts.join(',') || 'none'}`)
    }
  }
  const system = [
    '你是 DeepSeek Harness 的可视化 Workflow 架构师，同时担任该 workflow 的队长（由当前对话的主 Agent 承担）。请根据用户任务设计一个可直接执行的 workflow，并只输出一个 JSON 对象，不要输出 Markdown 代码块或解释。',
    '',
    '必须遵守的结构：',
    '1. nodes 至少 3 个。role 只能是 captain、leader、worker。',
    '2. 恰好一个 captain（队长，由主 Agent 担任，不生成子 Agent）；至少一个 leader（领队，真实 DSH 子 Agent）；至少一个 worker（普通 Agent，真实 DSH 子 Agent）。',
    '3. edges 方向代表指令/任务方向：captain -> leader 或 worker，leader -> worker。不能连向 captain，不能让 worker 有出边，不能有环。每个非 captain 节点都必须从 captain 可达。',
    '4. 每个节点字段：id（唯一短 ID，如 captain、leader-research、worker-1）、name、role、instruction（清晰具体的职责、输入和期望输出）、provider、model、reasoningEffort（没有则 null）、position {x,y}。',
    '5. 所有节点必须使用下面列出的可用模型 provider/model，不得编造模型。布局建议：captain 在顶部居中，leader 在中间一排，worker 在下方一排。',
    '6. 为 captain 写清“作为主 Agent 如何综合汇报、如何取舍、何时说明失败”；为 leader 写清“如何拆解任务、如何审阅固定普通 Agent 汇报、必要时可临时创建普通 Agent、如何向队长报告失败”；为 worker 写清独立可执行的职责。',
    '7. 输出 JSON 顶层字段：version=1, id（wf- 加 8 位小写字母数字）, name（中文或用户语言短标题）, description, nodes, edges, viewport {x:40,y:40,zoom:0.9}。',
    '8. 不要包含 fileName、valid、errors 等运行时字段。',
    '',
    '可用模型目录：',
    models.join('\n') || '（目录为空）',
    `默认模型选择：${JSON.stringify(defaultSelection || null)}`,
  ].join('\n')

  const user = [
    `项目：${projectName || '当前项目'}`,
    `用户任务：\n${taskText || '（未提供任务文本）'}`,
    conversation ? `最近对话上下文：\n${conversation}` : '',
    previousOutput ? `上一次生成的输出：\n${previousOutput}` : '',
    validationErrors?.length ? `上一次输出存在以下问题，请修正后重新输出完整 JSON：\n- ${validationErrors.join('\n- ')}` : '',
    '请现在输出 workflow JSON。',
  ].filter(Boolean).join('\n\n')
  return { system, user }
}
