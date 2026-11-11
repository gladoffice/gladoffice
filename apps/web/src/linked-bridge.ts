// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's side of linked tabs (docs/spec/shell.md, Linked tabs): the links it opened,
 * by id, and the shell's requests to save into them or undo. Loaded when an editor first
 * opens a linked tab; the links live in memory only.
 */
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import type { EditorToShell, ShellToEditor } from './protocol'

export type LinkBridge = ReturnType<typeof createLinkBridge>

export function createLinkBridge(options: {
  send(message: Extract<EditorToShell, { type: 'open-linked' | 'linked-saved' }>): void
  /** the editor's own Undo */
  undo(): unknown
}) {
  const links = new Map<string, EditorLink>()
  return {
    open(file: OfficeFile, link: EditorLink): void {
      const linkId = crypto.randomUUID()
      links.set(linkId, link)
      options.send({
        type: 'open-linked',
        linkId,
        file,
        label: link.label,
        ...(link.unsaved ? { unsaved: true } : {}),
      })
    },
    receive(message: ShellToEditor): boolean {
      if (message.type === 'linked-undo') {
        void options.undo()
        return true
      }
      if (message.type !== 'linked-save') return false
      const { requestId } = message
      const link = links.get(message.linkId)
      void (link ? link.save(message.file) : Promise.resolve('gone' as const)).then(
        (outcome) => options.send({ type: 'linked-saved', requestId, outcome }),
        (error: unknown) =>
          options.send({
            type: 'linked-saved',
            requestId,
            outcome: 'failed',
            message: error instanceof Error ? error.message : String(error),
          }),
      )
      return true
    },
  }
}
