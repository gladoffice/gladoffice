// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { AGENT_SYSTEM_PROMPT, opsGuide } from '../src/ai/protocol'
import { AGENT_TOOLS } from '../src/ai/tools'

it.each(['accept_changes', 'reject_changes'])('%s offers all revision selectors', (name) => {
  expect(AGENT_TOOLS.find((tool) => tool.name === name)?.inputSchema).toMatchObject({
    type: 'object',
    properties: {
      all: { type: 'boolean' },
      ids: { type: 'array', items: { type: 'string' } },
      author: { type: 'string' },
      type: { type: 'string', enum: ['insertion', 'deletion', 'formatting', 'move'] },
      blockIndex: { type: 'integer', minimum: 0 },
      blockRange: {
        type: 'array',
        items: { type: 'integer', minimum: 0 },
        minItems: 2,
        maxItems: 2,
      },
      before: { type: 'string' },
    },
    required: [],
  })
})

it('the funnel recipe promises no value labels insert_chart cannot draw', () => {
  const chart = AGENT_TOOLS.find((tool) => tool.name === 'insert_chart')!.inputSchema as {
    properties: Record<string, unknown>
  }
  // insert_chart has no data-label field: a saved chart shows no count on its bars
  expect(Object.keys(chart.properties).filter((k) => /label/i.test(k))).toEqual([])
  expect(opsGuide()).not.toMatch(/on its bar|row or bar/)
  expect(opsGuide()).toMatch(/a funnel\) → insert_chart/)
})

it('the Docs agent prompt names only catalog tools', () => {
  const tools = new Set(AGENT_TOOLS.map((tool) => tool.name))
  const named = new Set(AGENT_SYSTEM_PROMPT.match(/\b[a-z]+(?:_[a-z]+)+\b/g))
  expect([...named].filter((name) => !tools.has(name))).toEqual([])
})

it('Docs tool descriptions name only catalog tools (no deleted hosted tools)', () => {
  const tools = new Set(AGENT_TOOLS.map((tool) => tool.name))
  const descriptions: string[] = []
  const collect = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    for (const [key, entry] of Object.entries(value))
      if (key === 'description' && typeof entry === 'string') descriptions.push(entry)
      else collect(entry)
  }
  collect(AGENT_TOOLS)
  const named = new Set(descriptions.join('\n').match(/\b[a-z]+(?:_[a-z]+)+\b/g))
  expect([...named].filter((name) => !tools.has(name))).toEqual([])
})

// an edit that rewrites the anchored text removes the comment's anchor, and a reply
// needs it: reply first (docs/spec/docs-shared-agent.md, the Comments rule)
it('the Docs prompt replies to a comment before editing its anchored text', () => {
  const rule = AGENT_SYSTEM_PROMPT.split('\n').find((line) => line.includes('address/resolve'))!
  expect(rule.indexOf('reply_comment')).toBeLessThan(rule.indexOf('apply the requested change'))
  expect(rule).toContain('findReplace')
})

it('the Docs prompt keeps block numbers out of replies to the user', () => {
  expect(AGENT_SYSTEM_PROMPT).toContain(
    'never write "block 126" or other index numbers to the user',
  )
})

// docs/spec/docs-shared-agent.md, Vague requests (the same rule as the PDF prompt)
it('the Docs prompt asks before editing on a vague request', () => {
  const rule = AGENT_SYSTEM_PROMPT.split('\n').find((line) => line.includes('make it better'))
  expect(rule).toBeDefined()
  expect(rule).toContain('ask what to change')
  expect(rule).toContain('before editing')
})
