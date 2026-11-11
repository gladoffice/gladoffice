// SPDX-License-Identifier: Apache-2.0
// Healing brush (docs/spec/picture-editor.md, Retouch tools).
import type { ToolContext } from './context'
import { cloneBrush } from './retouch/clone-brush.svelte'

export const heal = (ctx: ToolContext) => cloneBrush(ctx, 'heal')
