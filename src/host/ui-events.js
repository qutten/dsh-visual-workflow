const EVENT_TTL_MS = 120_000
const MAX_EVENTS = 50
let nextSeq = 0
let events = []

function prune(now = Date.now()) {
  events = events.filter(event => now - event.at <= EVENT_TTL_MS).slice(-MAX_EVENTS)
}

/**
 * Queue a short-lived UI signal for the browser half. Events are acknowledged
 * by the client after it has opened the right-sidebar preview.
 */
export function publishUiEvent(type, payload = {}) {
  prune()
  nextSeq += 1
  const event = { seq: nextSeq, type, ...payload, at: Date.now() }
  events.push(event)
  if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS)
  return event
}

export function previewWorkflow(agent, project, workflow) {
  return publishUiEvent('preview-workflow', {
    sessionId: agent.id ?? agent.session?.id,
    project,
    workflowId: workflow.id,
    workflowName: workflow.name,
  })
}

export function listUiEvents(after = 0, sessionId) {
  prune()
  const cursor = Number.isFinite(Number(after)) ? Number(after) : 0
  return events.filter(event => event.seq > cursor && (sessionId === undefined || event.sessionId === sessionId))
}

export function ackUiEvents(seq, sessionId) {
  const cursor = Number.isFinite(Number(seq)) ? Number(seq) : 0
  events = events.filter(event => event.sessionId !== sessionId || event.seq > cursor)
  return { ok: true }
}

export function resetUiEventsForTests() {
  nextSeq = 0
  events = []
}
