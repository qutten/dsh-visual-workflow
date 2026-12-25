import test from 'node:test'
import assert from 'node:assert/strict'
import { recentConversationText } from '../src/host/prompt.js'

test('recentConversationText keeps human/assistant turns and skips injected workflow reports', () => {
  const agent = {
    session: {
      deriveMessages: () => [
        { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '人类的问题' }] },
        { role: 'assistant', content: [{ type: 'text', text: '助手回答' }] },
        { role: 'user', source: { kind: 'visual-workflow' }, content: [{ type: 'text', text: 'WORKFLOW-REPORT-BODY' }] },
        { role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'RUNTIME-CONTEXT-BODY' }] },
      ],
    },
  }
  const text = recentConversationText(agent)
  assert.match(text, /人类的问题/)
  assert.match(text, /助手回答/)
  assert.doesNotMatch(text, /WORKFLOW-REPORT-BODY/)
  assert.doesNotMatch(text, /RUNTIME-CONTEXT-BODY/)
})
