// SPDX-License-Identifier: Apache-2.0
import type { editor } from '../store/editorStore.svelte'
import { editStamp } from '../store/edit-stamp'
import { withoutGenerated } from '../site/standard'

/** what the design holds, for the gate of the AI's edits (docs/spec/agent-rpc.md, Places) */
export const designContent = ({ opened, doc }: typeof editor) => ({
  opened,
  stamp: editStamp(doc),
  also: { ...withoutGenerated(doc), updatedAt: 0 },
})
