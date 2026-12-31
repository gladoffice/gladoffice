// SPDX-License-Identifier: Apache-2.0
import type { EditorKind, OfficeFile } from '@gladoffice/platform'
import type { EditorToShell, ShellToEditor } from './protocol'

/**
 * File callbacks belong to one mount attempt, including failed compatibility imports. The
 * platform's dialogs ride along: a frame asks the shell's own dialog the same way.
 */
export function createEditorFileBridge(options: {
  kind: EditorKind
  send(message: Extract<EditorToShell, { type: 'export' | 'new-document' | 'confirm' }>): void
}) {
  const pending = new Map<string, { resolve(yes: boolean): void; reject(error: Error): void }>()
  let disposed = false
  function request(
    message:
      | { type: 'export'; file: OfficeFile }
      | Omit<Extract<EditorToShell, { type: 'confirm' }>, 'requestId'>,
  ): Promise<boolean> {
    if (disposed) return Promise.resolve(false)
    if (pending.size >= 128) return Promise.reject(new Error('Too many requests are pending'))
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID()
      pending.set(requestId, { resolve, reject })
      try {
        options.send({ ...message, requestId })
      } catch {
        pending.delete(requestId)
        reject(new Error('The request could not be delivered'))
      }
    })
  }
  return {
    exportFile: (file: OfficeFile): Promise<boolean> => request({ type: 'export', file }),
    ask: (
      message: string,
      alone?: boolean,
      title?: string,
      button?: string,
      fonts?: string[],
    ): Promise<boolean> =>
      request({
        type: 'confirm',
        message,
        ...(alone ? { alone } : {}),
        ...(title ? { title } : {}),
        ...(button ? { button } : {}),
        ...(fonts ? { fonts } : {}),
      }),
    openNew(
      file: OfficeFile,
      open?: { background?: boolean; untitled?: boolean; late?: boolean },
    ): void {
      if (disposed) return
      options.send({
        type: 'new-document',
        kind: options.kind,
        file,
        ...(open?.background ? { background: true } : {}),
        ...(open?.untitled ? { untitled: true } : {}),
        ...(open?.late ? { late: true } : {}),
      })
    },
    receive(message: ShellToEditor): boolean {
      if (message.type !== 'exported' && message.type !== 'confirmed') return false
      if (disposed) return true
      const entry = pending.get(message.requestId)
      if (!entry) return true
      pending.delete(message.requestId)
      if (message.type === 'confirmed') entry.resolve(message.yes)
      else if (message.outcome === 'failed')
        entry.reject(
          Object.assign(new Error(message.message), message.input ? { input: true } : {}),
        )
      else entry.resolve(message.outcome === 'saved')
      return true
    },
    dispose(): void {
      disposed = true
      for (const entry of pending.values()) entry.resolve(false)
      pending.clear()
    },
  }
}
