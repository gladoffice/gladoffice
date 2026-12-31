// SPDX-License-Identifier: Apache-2.0
// The shared SmartArt gallery and node panel name things in English (@gladoffice/ui
// DiagramLayoutGallery, DiagramNodePanel); Docs shows its own keyed strings for them.
import { DIAGRAM_LAYOUT_NAMES, type DiagramLayout } from '@gladoffice/diagram-core'
import type { StringKey, TFunc } from '@gladoffice/docs-core/i18n/locale'

const LAYOUT_KEYS: Record<DiagramLayout, StringKey> = {
  'basic-list': 'ribbonSmartArtBasicList',
  'vertical-bullet-list': 'ribbonSmartArtVerticalBulletList',
  'basic-process': 'ribbonSmartArtBasicProcess',
  'chevron-process': 'ribbonSmartArtChevronProcess',
  'basic-cycle': 'ribbonSmartArtBasicCycle',
  'org-chart': 'ribbonSmartArtOrgChart',
  'basic-pyramid': 'ribbonSmartArtBasicPyramid',
  'basic-matrix': 'ribbonSmartArtBasicMatrix',
  'basic-venn': 'ribbonSmartArtBasicVenn',
  radial: 'ribbonSmartArtRadial',
  'mind-map': 'ribbonSmartArtMindMap',
  'flowchart-down': 'ribbonSmartArtFlowchart',
  'flowchart-right': 'ribbonSmartArtFlowchartRight',
}

const KEYS = new Map<string, StringKey>([
  ...Object.entries(LAYOUT_KEYS).map(
    ([id, key]) => [DIAGRAM_LAYOUT_NAMES[id as DiagramLayout], key] as const,
  ),
  ['Add', 'ribbonSmartArtAdd'],
  ['Add below', 'ribbonSmartArtAddBelow'],
  ['Remove node', 'ribbonSmartArtRemoveNode'],
  ['Promote', 'ribbonSmartArtPromote'],
  ['Demote', 'ribbonSmartArtDemote'],
  ['Move up', 'ribbonSmartArtMoveUp'],
  ['Move down', 'ribbonSmartArtMoveDown'],
  ['Choose picture…', 'ribbonSmartArtChoosePicture'],
  ['Remove image', 'ribbonSmartArtRemovePicture'],
  ['Layout', 'ribbonSmartArtLayout'],
  ['Kind of step', 'ribbonSmartArtKind'],
  ['Step', 'ribbonSmartArtStep'],
  ['Start', 'ribbonSmartArtStart'],
  ['Decision', 'ribbonSmartArtDecision'],
  ['End', 'ribbonSmartArtEnd'],
  ['Collapse branch', 'ribbonSmartArtCollapse'],
  ['Open branch', 'ribbonSmartArtExpand'],
  ['Outline…', 'ribbonSmartArtOutline'],
  ['Mermaid flowchart or mindmap text works here too.', 'ribbonSmartArtMermaid'],
  ['Left out of the Mermaid text:', 'ribbonSmartArtMermaidLeft'],
  ['Copy as Mermaid', 'ribbonSmartArtMermaidCopy'],
  ['Copied', 'ribbonSmartArtMermaidCopied'],
])

/** the shared components' `label`: an English name in the Docs language */
export const smartArtLabel =
  (t: TFunc) =>
  (english: string): string => {
    const key = KEYS.get(english)
    return key ? t(key) : english
  }
