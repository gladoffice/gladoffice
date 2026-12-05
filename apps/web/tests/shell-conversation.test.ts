// SPDX-License-Identifier: Apache-2.0
// The shell conversation's surface (docs/spec/shell.md, Agent dock › Everywhere): no document
// and no editor tools; the context names where the user is.
import { expect, it } from 'vitest'
import { SHELL_PROMPT, shellSurface } from '../src/shell-conversation'

it('the shell surface has no editor tools and names where the user is', async () => {
  let where = 'Home'
  const surface = shellSurface({ where: () => where })
  const first = await surface.inspect({})
  expect(first).toEqual({
    ok: true,
    value: {
      manifest: { domain: 'shell', tools: [], readTools: [], systemPrompt: SHELL_PROMPT },
      document: 'Home',
      selection: null,
    },
  })
  where = 'The code tab'
  const second = await surface.inspect({})
  expect(second.ok && second.value.document).toBe('The code tab')
  const call = await surface.execute({ tool: 'anything', input: {} } as never)
  expect(call).toMatchObject({ ok: false, code: 'unsupported' })
  expect(await surface.undoRun('run' as never)).toEqual({ ok: true, value: 'gone' })
})
