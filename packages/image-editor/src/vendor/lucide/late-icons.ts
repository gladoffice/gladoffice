// SPDX-License-Identifier: ISC
// Copyright (c) 2026 Lucide Icons and Contributors. See ./LICENSE.
// Icon data copied verbatim from lucide 1.53.0: the icons of parts that load on use (the Text
// tool's options, the shape layers' badge), apart from icons.ts, whose icons are in the image
// editor's first open (docs/spec/image-editor.md, Budgets).
import type { IconNode } from './icons'

export const Bold: IconNode = [
  ['path', { d: 'M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8' }],
]

export const Italic: IconNode = [
  ['line', { x1: '19', x2: '10', y1: '4', y2: '4' }],
  ['line', { x1: '14', x2: '5', y1: '20', y2: '20' }],
  ['line', { x1: '15', x2: '9', y1: '4', y2: '20' }],
]

export const Shapes: IconNode = [
  ['path', { d: 'M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z' }],
  ['rect', { x: '3', y: '14', width: '7', height: '7', rx: '1' }],
  ['circle', { cx: '17.5', cy: '17.5', r: '3.5' }],
]

export const Underline: IconNode = [
  ['path', { d: 'M6 4v6a6 6 0 0 0 12 0V4' }],
  ['line', { x1: '4', x2: '20', y1: '20', y2: '20' }],
]
