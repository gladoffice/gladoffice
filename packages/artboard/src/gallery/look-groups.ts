// SPDX-License-Identifier: Apache-2.0
// The groups of the gallery's Looks filter, in the order they are listed (docs/spec/shell.md,
// Home › Templates › Gallery filters › Looks; owner decision, 2026-11-27). The group of each
// look of the vocabulary (packages/templates/looks/looks.json) is data here: a test fails
// for a look that has none, so a new look is grouped when it is added.
import type { MessageKey } from '../i18n/en'
import { flyThroughLookId } from '../fly-through/looks'
import { FLY_THROUGH_FEATURE_NAMES, FLY_THROUGH_KIND_NAMES } from '../fly-through/names'

interface LookGroup {
  id: string
  /** the heading, a message key of the artboard dictionary */
  name: MessageKey
  /** the look ids in the group */
  looks: readonly string[]
}

export const LOOK_GROUPS: readonly LookGroup[] = [
  // the fly-through kinds, whatever kinds there are, then its features (fly-through/looks.ts)
  {
    id: 'fly-through',
    name: 'Fly-through|look group',
    looks: [...Object.keys(FLY_THROUGH_KIND_NAMES), ...Object.keys(FLY_THROUGH_FEATURE_NAMES)].map(
      flyThroughLookId,
    ),
  },
  {
    id: 'layout',
    name: 'Layout & composition|look group',
    looks: [
      'editorial-layout',
      'full-bleed',
      'asymmetric',
      'frame-layout',
      'split-layout',
      'diagonal-layout',
      'horizon-layout',
      'modular-grid',
      'central-composition',
      'negative-space',
      'long-scroll',
      'writable-grid',
      'masonry-layout',
    ],
  },
  { id: 'type', name: 'Type|look group', looks: ['typographic', 'oversized-type'] },
  {
    id: 'colour',
    name: 'Colour & ground|look group',
    looks: ['dark-ground', 'color-block', 'pattern-field', 'drenched', 'two-color'],
  },
  {
    id: 'pictures',
    name: 'Pictures|look group',
    looks: [
      'shaped-pictures',
      'still-life',
      'illustration',
      'geometric',
      'material-study',
      'tactile-illustration',
      'architectural-illustration',
      'printmaking',
      'textile',
      'abstract',
      'hand-drawn',
      'landscape-illustration',
      'screenshot-annotation',
    ],
  },
  {
    id: 'inspired',
    name: 'Inspired by|look group',
    looks: ['theatrical', 'packaging-inspired', 'record-sleeve', 'manuscript-inspired'],
  },
  {
    id: 'memes',
    name: 'Memes & jokes|look group',
    looks: [
      'image-macro',
      'fake-error-dialog',
      'popup-ad-parody',
      'joke-flowchart',
      'textbook-doodles',
      'fake-chat',
      'tier-list',
      'two-panel-comparison',
      'bingo-card',
      'danmaku-overlay',
      'fake-headline',
      'fake-receipt',
      'starter-pack',
      'galaxy-brain',
      'joke-certificate',
      'joke-venn',
      'iceberg-chart',
      'alignment-chart',
    ],
  },
]
