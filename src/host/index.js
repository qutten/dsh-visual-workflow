import { messageOf } from './common.js'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { deleteWorkflow, listWorkflows, saveWorkflow } from './storage.js'
import { modelCatalogResponse } from './catalog.js'
import { handlePreStep } from './orchestrator.js'
import { registerWorkflowCommand } from './command.js'
import { registerCaptainTool } from './captain-tool.js'
import { ackUiEvents, listUiEvents } from './ui-events.js'

export const name = 'visual-workflow'

const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function errorResponse(status, message, extra = {}) {
  return jsonResponse({ ok: false, errors: [message], ...extra }, status)
}

async function readJsonBody(request) {
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('application/json')) {
    throw Object.assign(new Error('请求体必须是 application/json'), { status: 415 })
  }
  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_JSON_BODY_BYTES) {
    throw Object.assign(new Error('请求体过大'), { status: 413 })
  }
  try {
    return JSON.parse(text)
  } catch {
    throw Object.assign(new Error('请求体不是合法 JSON'), { status: 400 })
  }
}

function projectFromQuery(request) {
  const url = new URL(request.url)
  const project = url.searchParams.get('path') ?? url.searchParams.get('project') ?? ''
  if (!project.trim()) throw Object.assign(new Error('缺少项目路径参数 path'), { status: 400 })
  return path.resolve(project)
}

async function assertDirectory(project) {
  let stat
  try {
    stat = await fs.stat(project)
  } catch {
    throw Object.assign(new Error('项目目录不存在'), { status: 404 })
  }
  if (!stat.isDirectory()) throw Object.assign(new Error('项目路径不是目录'), { status: 400 })
}

function routeError(error) {
  const status = typeof error?.status === 'number' ? error.status : 500
  return errorResponse(status, messageOf(error))
}

async function handleProject(request) {
  try {
    const project = projectFromQuery(request)
    await assertDirectory(project)
    const listed = await listWorkflows(project)
    return jsonResponse({
      ok: true,
      project: { path: listed.project, name: path.basename(listed.project) || listed.project },
      workflows: listed.workflows,
    })
  } catch (error) {
    return routeError(error)
  }
}

async function handleModels(ctx, request) {
  try {
    const url = new URL(request.url)
    const rawProject = url.searchParams.get('path') ?? url.searchParams.get('project') ?? ''
    const project = rawProject.trim() ? path.resolve(rawProject) : null
    const catalog = await modelCatalogResponse(ctx, project)
    return jsonResponse({ ok: true, ...catalog })
  } catch (error) {
    return routeError(error)
  }
}

async function readProjectBody(request) {
  const body = await readJsonBody(request)
  if (!body || typeof body !== 'object') throw Object.assign(new Error('请求体格式错误'), { status: 400 })
  const project = typeof body.project === 'string' ? body.project.trim() : ''
  if (!project) throw Object.assign(new Error('缺少项目路径'), { status: 400 })
  return { body, project }
}

async function handleSave(request) {
  try {
    const { body, project } = await readProjectBody(request)
    const workflow = body.workflow
    if (!workflow || typeof workflow !== 'object') throw Object.assign(new Error('缺少 workflow 数据'), { status: 400 })
    const result = await saveWorkflow(project, workflow)
    return jsonResponse(result, result.ok ? 200 : 422)
  } catch (error) {
    return routeError(error)
  }
}

async function handleDelete(request) {
  try {
    const { body, project } = await readProjectBody(request)
    const result = await deleteWorkflow(project, {
      id: typeof body.id === 'string' ? body.id : undefined,
      fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
    })
    return jsonResponse(result, result.ok ? 200 : 422)
  } catch (error) {
    return routeError(error)
  }
}

function handleUiEvents(request) {
  const url = new URL(request.url)
  const after = Number(url.searchParams.get('after') ?? 0)
  const sessionId = url.searchParams.get('sessionId')
  if (!sessionId) return errorResponse(400, '缺少会话 ID')
  const events = listUiEvents(after, sessionId)
  return jsonResponse({ ok: true, events })
}

async function handleUiAck(request) {
  try {
    const body = await readJsonBody(request)
    if (!body || typeof body !== 'object') throw Object.assign(new Error('请求体格式错误'), { status: 400 })
    if (typeof body.sessionId !== 'string' || !body.sessionId) return errorResponse(400, '缺少会话 ID')
    return jsonResponse(ackUiEvents(body.seq, body.sessionId))
  } catch (error) {
    return routeError(error)
  }
}

/**
 * Host half of the visual workflow bundle.
 *
 * Routes are registered only when the connection carrier is available; the
 * chat interception is registered only when the subagent and user-question
 * services are available. Both groups are effect-scoped to their injected
 * contexts, so plugin unload removes them.
 */
export function apply(ctx) {
  ctx.inject(['connection'], (connectionCtx) => {
    function register(method, endpoint, fetch) {
      connectionCtx.connection.fetch.register({
        path: '/api/workflow/' + endpoint,
        methods: [method],
        requestBody: 'buffered',
        fetch,
      })
    }

    register('GET', 'project', handleProject)
    register('GET', 'models', request => handleModels(ctx, request))
    register('POST', 'save', handleSave)
    register('POST', 'delete', handleDelete)
    register('GET', 'health', () => jsonResponse({ ok: true, name }))
    register('GET', 'ui/events', handleUiEvents)
    register('POST', 'ui/ack', handleUiAck)
  })

  ctx.inject(['subagents', 'userQuestions'], (runtimeCtx) => {
    runtimeCtx.on('agent/pre-step', (payload, next) => handlePreStep(runtimeCtx, payload, next))
  })

  ctx.inject(['commands', 'userQuestions', 'subagents'], (commandCtx) => {
    registerWorkflowCommand(commandCtx)
  })

  ctx.inject(['tools', 'userQuestions', 'subagents'], (toolCtx) => {
    registerCaptainTool(toolCtx)
  })
}
