// SPDX-License-Identifier: Apache-2.0
// Clone stamp (docs/spec/picture-editor.md, Retouch tools).
import type { ToolContext } from './context'
import { cloneBrush } from './retouch/clone-brush.svelte'

export const stamp = (ctx: ToolContext) => cloneBrush(ctx, 'stamp')
