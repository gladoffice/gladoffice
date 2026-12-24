// SPDX-License-Identifier: Apache-2.0
import { drawnChildren } from '../model/clip'
import { displayProjectAt } from '../engine/apply'
import type { Project } from '../model/types'
import {
  createSvgSerializationContext,
  fontStyle,
  serializeClipDefinitions,
  serializeMaskDefinitions,
  serializeFilterDefinitions,
  serializeMarkerDefinitions,
  serializeGradientDefinitions,
  serializeNodeElement,
  serializeSvgRoot,
  type SvgSerializationContext,
  type SvgText,
} from './svg-serialization'

// Hidden layers stay in the static export as `display="none"` (Inkscape parity),
// so a hidden layer survives a save-and-reopen cycle.
function renderNode(
  id: string,
  context: SvgSerializationContext,
  ancestors: ReadonlySet<string>,
): string {
  const node = context.project.nodes[id]
  if (!node || ancestors.has(id)) return ''
  const nextAncestors = new Set(ancestors).add(id)
  const children =
    node.type === 'group'
      ? drawnChildren(context.project, node)
          .map((childId) => renderNode(childId, context, nextAncestors))
          .join('')
      : undefined
  return serializeNodeElement(node, context, { children, hidden: !node.visible })
}

export function exportStaticSvg(
  project: Project,
  timeMs?: number,
  /**
   * `background: false` leaves the artboard background out (PNG and video paint their own);
   * `text` embeds fonts or writes text as outlines (io/svg-text-export.ts).
   */
  options: { metadata?: string; setupPose?: boolean; background?: boolean; text?: SvgText } = {},
): string {
  // The pose at the playhead: tracks sampled and bone matrices folded in, as on the canvas
  // (`setupPose`: Design mode, bones in the setup pose).
  const sampledProject =
    timeMs === undefined
      ? project
      : displayProjectAt(project, timeMs, undefined, { setupPose: options.setupPose })
  const context = createSvgSerializationContext(sampledProject, {
    includeHidden: true,
    outlines: options.text?.outlines,
  })
  const definitions = `${fontStyle(options.text)}${serializeGradientDefinitions(context)}${serializeFilterDefinitions(context)}${serializeClipDefinitions(context)}${serializeMaskDefinitions(context, (id) => renderNode(id, context, new Set()))}${serializeMarkerDefinitions(context)}`
  const content = sampledProject.rootIds.map((id) => renderNode(id, context, new Set())).join('')
  return serializeSvgRoot(
    sampledProject,
    definitions,
    content,
    options.metadata,
    options.background ?? true,
  )
}
