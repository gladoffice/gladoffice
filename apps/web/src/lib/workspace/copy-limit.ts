// SPDX-License-Identifier: Apache-2.0
// Which stored copies the limit must leave alone (docs/spec/shell.md, Recent files, A limit on
// the kept copies). In the `file-lock` chunk: only a session that opened files needs it.
import { platform } from '@gladoffice/platform'
import { idsOf, openInAnyWindow } from './file-lock'
import { workspace } from './state.svelte'

export async function limitCopies(bytes: number): Promise<void> {
  const open = await openInAnyWindow()
  // nothing tells what other windows show
  if (!open) return
  const [starred, session] = await Promise.all([
    platform.settings.get<string[]>('shell.starred', []),
    // tabs not yet restored hold no lock
    platform.settings.get<{ tabs: { fileId: string; ownId?: string }[] }>('shell.session', {
      tabs: [],
    }),
  ])
  await platform.files.limitCopies?.(
    bytes,
    new Set([
      ...open,
      ...starred,
      ...session.tabs.flatMap(({ fileId, ownId }) => (ownId ? [fileId, ownId] : [fileId])),
      // a tab opened just now has not asked for its lock yet
      ...workspace.tabs.flatMap(idsOf),
    ]),
  )
}
