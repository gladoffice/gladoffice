// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { AGENT_SYSTEM_PROMPT } from '../src/ai/protocol'
import { AGENT_TOOLS } from '../src/ai/tools'

it('the Docs agent prompt names only catalog tools', () => {
  const tools = new Set(AGENT_TOOLS.map((tool) => tool.name))
  const named = new Set(AGENT_SYSTEM_PROMPT.match(/\b[a-z]+(?:_[a-z]+)+\b/g))
  expect([...named].filter((name) => !tools.has(name))).toEqual([])
})
