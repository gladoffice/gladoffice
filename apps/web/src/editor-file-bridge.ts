// SPDX-License-Identifier: Apache-2.0
import type { EditorKind, OfficeFile } from '@gladoffice/platform'
import type { EditorToShell, ShellToEditor } from './protocol'

/** File callbacks belong to one mount attempt, including failed compatibility imports. */
export function createEditorFileBridge(options: {
  kind: EditorKind
  send(message: Extract<EditorToShell, { type: 'export' | 'new-document' }>): void
}) {
  const pending = new Map<string, { resolve(saved: boolean): void; reject(error: Error): void }>()
  let disposed = false
  return {
    exportFile(file: OfficeFile): Promise<boolean> {
      if (disposed) return Promise.resolve(false)
      if (pending.size >= 128) return Promise.reject(new Error('Too many exports are pending'))
      return new Promise((resolve, reject) => {
        const requestId = crypto.randomUUID()
        pending.set(requestId, { resolve, reject })
        try {
          options.send({ type: 'export', requestId, file })
        } catch {
          pending.delete(requestId)
          reject(new Error('The export request could not be delivered'))
        }
      })
    },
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
      if (message.type !== 'exported') return false
      if (disposed) return true
      const entry = pending.get(message.requestId)
      if (!entry) return true
      pending.delete(message.requestId)
      if (message.outcome === 'failed') entry.reject(new Error(message.message))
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
