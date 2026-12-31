// SPDX-License-Identifier: Apache-2.0
// The patch of @univerjs/core: each redraw and each pause of a calculation makes a message
// channel, and a browser keeps an open one for as long as the page lives.
import { requestImmediateMacroTask } from '@univerjs/core'
import { expect, it, vi } from 'vitest'

it('a macro task closes its message channel once it has run', async () => {
  const close = vi.spyOn(MessagePort.prototype, 'close')
  await new Promise<void>((done) => requestImmediateMacroTask(() => done()))
  expect(close).toHaveBeenCalledTimes(2)
})
