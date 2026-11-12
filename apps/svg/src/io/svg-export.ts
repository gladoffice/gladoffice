// SPDX-License-Identifier: Apache-2.0
import { nodeWithOverrides } from '../engine/apply'
import { sampleProject } from '../engine/sample'
import type { Project } from '../model/types'
import {
  createSvgSerializationContext,
  serializeGradientDefinitions,
  serializeNodeElement,
  serializeSvgRoot,
  type SvgSerializationContext,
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
      ? node.children.map((childId) => renderNode(childId, context, nextAncestors)).join('')
      : undefined
  return serializeNodeElement(node, context, { children, hidden: !node.visible })
}

export function exportStaticSvg(
  project: Project,
  timeMs?: number,
  options: { metadata?: string } = {},
): string {
  const sampledProject =
    timeMs === undefined
      ? project
      : (() => {
          const overrides = sampleProject(project, timeMs)
          return {
            ...project,
            nodes: Object.fromEntries(
              Object.entries(project.nodes).map(([id, node]) => [
                id,
                nodeWithOverrides(node, overrides.get(id)),
              ]),
            ),
          }
        })()
  const context = createSvgSerializationContext(sampledProject, { includeHidden: true })
  const definitions = serializeGradientDefinitions(context)
  const content = sampledProject.rootIds.map((id) => renderNode(id, context, new Set())).join('')
  return serializeSvgRoot(sampledProject, definitions, content, options.metadata)
}
