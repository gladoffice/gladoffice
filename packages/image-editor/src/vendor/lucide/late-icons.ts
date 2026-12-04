// SPDX-License-Identifier: ISC
// Copyright (c) 2026 Lucide Icons and Contributors. See ./LICENSE.
// Icon data copied verbatim from lucide 1.53.0: the icons of parts that load on use (the Text
// tool's options, the shape layers' badge, the Move tool's Align buttons, the Pixel grid button), apart from icons.ts, whose icons are in the image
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

// the status bar's Pixel grid button (Pixel art)
export const Grid3x3: IconNode = [
  ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
  ['path', { d: 'M3 9h18' }],
  ['path', { d: 'M3 15h18' }],
  ['path', { d: 'M9 3v18' }],
  ['path', { d: 'M15 3v18' }],
]

// the Move tool's Align buttons (Tools › Move, Align)
export const AlignStartVertical: IconNode = [
  ['rect', { width: '9', height: '6', x: '6', y: '14', rx: '2' }],
  ['rect', { width: '16', height: '6', x: '6', y: '4', rx: '2' }],
  ['path', { d: 'M2 2v20' }],
]

export const AlignCenterVertical: IconNode = [
  ['path', { d: 'M12 2v20' }],
  ['path', { d: 'M8 10H4a2 2 0 0 1-2-2V6c0-1.1.9-2 2-2h4' }],
  ['path', { d: 'M16 10h4a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-4' }],
  ['path', { d: 'M8 20H7a2 2 0 0 1-2-2v-2c0-1.1.9-2 2-2h1' }],
  ['path', { d: 'M16 14h1a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-1' }],
]

export const AlignEndVertical: IconNode = [
  ['rect', { width: '16', height: '6', x: '2', y: '4', rx: '2' }],
  ['rect', { width: '9', height: '6', x: '9', y: '14', rx: '2' }],
  ['path', { d: 'M22 22V2' }],
]

export const AlignStartHorizontal: IconNode = [
  ['rect', { width: '6', height: '16', x: '4', y: '6', rx: '2' }],
  ['rect', { width: '6', height: '9', x: '14', y: '6', rx: '2' }],
  ['path', { d: 'M22 2H2' }],
]

export const AlignCenterHorizontal: IconNode = [
  ['path', { d: 'M2 12h20' }],
  ['path', { d: 'M10 16v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4' }],
  ['path', { d: 'M10 8V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v4' }],
  ['path', { d: 'M20 16v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-1' }],
  ['path', { d: 'M14 8V7c0-1.1.9-2 2-2h2a2 2 0 0 1 2 2v1' }],
]

export const AlignEndHorizontal: IconNode = [
  ['rect', { width: '6', height: '16', x: '4', y: '2', rx: '2' }],
  ['rect', { width: '6', height: '9', x: '14', y: '9', rx: '2' }],
  ['path', { d: 'M22 22H2' }],
]
