// SPDX-License-Identifier: Apache-2.0
/** One Office extraction per worker; the caller terminates it on completion, Stop or timeout. */
import { extractOfficeText } from './agent-attachments-office'
import type { OfficeWorkerRequest, OfficeWorkerResponse } from './agent-attachments-office-types'

export type { OfficeWorkerRequest, OfficeWorkerResponse } from './agent-attachments-office-types'

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<OfficeWorkerRequest>) => void) | null
  postMessage(message: OfficeWorkerResponse): void
}
scope.onmessage = (event) => {
  const { kind, bytes, maxChars } = event.data
  extractOfficeText(kind, bytes).then(
    // One character past the limit lets the caller tell a cut from an exact fit.
    (text) => scope.postMessage({ ok: true, text: text.slice(0, maxChars + 1) }),
    // Parser messages stay inside the worker; the model only sees a fixed error.
    () => scope.postMessage({ ok: false }),
  )
}
