import { randomUUID } from 'node:crypto'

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

function nameCounts(workflow) {
  const counts = new Map()
  for (const node of workflow.nodes) counts.set(node.name, (counts.get(node.name) ?? 0) + 1)
  return counts
}

export function nodeDisplayName(node, counts) {
  const count = counts.get(node.name) ?? 0
  if (count <= 1) return node.name
  return `${node.name} [${String(node.id).slice(-4)}]`
}

export function buildNodePrompt({ workflow, node, predecessors, taskText }) {
  const counts = nameCounts(workflow)
  const sections = [
    `你是可视化工作流「${workflow.name}」中的 Agent 节点「${nodeDisplayName(node, counts)}」。请独立完成本节点的职责，并直接给出本节点的最终输出。`,
    `## 节点指令\n${node.instruction.trim()}`,
    `## 原始用户任务\n${taskText || '（原始消息没有文本内容）'}`,
  ]
  if (predecessors.length === 0) {
    sections.push('## 直接前驱节点的输出\n（无，本节点是起始节点）')
  } else {
    const parts = predecessors.map(predecessor => {
      const output = predecessor.output.trim() || '（该前驱节点没有返回文本输出）'
      return `### ${nodeDisplayName(predecessor.node, counts)}\n${output}`
    })
    sections.push(`## 直接前驱节点的输出\n${parts.join('\n\n')}`)
  }
  sections.push('请把以上内容作为工作上下文，直接输出本节点的结果，不要复述这些说明。')
  return sections.join('\n\n')
}

function sectionForNodes(workflow, nodes, counts) {
  return nodes.map(item => {
    const node = workflow.nodes.find(candidate => candidate.id === item.id)
    const name = node ? nodeDisplayName(node, counts) : item.id
    return `### ${name}\n${String(item.output ?? '').trim() || '（无文本输出）'}`
  }).join('\n\n')
}

export function buildWorkflowResultText({ workflow, execution }) {
  const counts = nameCounts(workflow)
  const sinkIds = new Set(execution.sinks)
  const completed = execution.completed ?? []
  const failed = execution.failed ?? []
  const skipped = execution.skipped ?? []
  const sinkCompleted = completed.filter(item => sinkIds.has(item.id))
  const otherCompleted = completed.filter(item => !sinkIds.has(item.id))
  const hasFailure = failed.length > 0 || skipped.length > 0

  const lines = [
    `以下是用户本次任务对应的 workflow「${workflow.name}」执行结果。请把它作为已完成的前置工作，结合原始用户任务给出最终回复。`,
  ]

  if (!hasFailure) {
    lines.push('## 最终结果（末端节点）')
    lines.push(sectionForNodes(workflow, sinkCompleted.length > 0 ? sinkCompleted : completed, counts))
    lines.push('以上结果已执行完成。请综合这些结果回答用户，不要声称你没有运行过该工作流。')
    return lines.join('\n\n')
  }

  lines.push('## 执行状态\n工作流有节点失败或未执行，以下为完整情况。')
  if (completed.length > 0) {
    lines.push('## 已完成节点结果')
    lines.push(sectionForNodes(workflow, [...sinkCompleted, ...otherCompleted], counts))
  }
  if (failed.length > 0) {
    lines.push('## 失败节点')
    lines.push(failed.map(item => {
      const node = workflow.nodes.find(candidate => candidate.id === item.id)
      const name = node ? nodeDisplayName(node, counts) : item.id
      const partial = item.partialOutput
        ? `\n\n已产生的部分输出：\n${String(item.partialOutput).trim()}`
        : ''
      return `### ${name}\n错误：${item.error || '未知错误'}${partial}`
    }).join('\n\n'))
  }
  if (skipped.length > 0) {
    lines.push('## 未执行节点')
    lines.push(skipped.map(item => {
      const node = workflow.nodes.find(candidate => candidate.id === item.id)
      const name = node ? nodeDisplayName(node, counts) : item.id
      return `### ${name}\n原因：${item.reason || '前驱节点失败'}`
    }).join('\n\n'))
  }
  lines.push('请如实说明失败和未执行的部分，不要编造这些节点的结果。已完成节点的结果可以作为参考。')
  return lines.join('\n\n')
}

export function createWorkflowResultMessage({ workflow, execution, runId = randomUUID() }) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: buildWorkflowResultText({ workflow, execution }) }],
    source: {
      kind: 'visual-workflow',
      workflowId: workflow.id,
      workflowName: workflow.name,
      runId,
    },
  }
}
