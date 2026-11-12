// SPDX-License-Identifier: Apache-2.0
/** The DjVu decoder's worker (docs/spec/viewers.md, Fixed-page documents › DjVu). */
import { djvuServer, type Message } from './djvu-server'
import { loadDecoder } from './djvu-decoder'

const serve = djvuServer(loadDecoder)
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<Message>) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
}

scope.onmessage = (event) => {
  void serve(event.data).then(({ answer, transfer }) => scope.postMessage(answer, transfer))
}
