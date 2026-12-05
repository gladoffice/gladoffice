// SPDX-License-Identifier: Apache-2.0
import { SHAPE_NAMES } from './shapes'

/**
 * The shape names of an agent guide and of an unknown name's error: the Design editor's
 * `shapeId` and the SVG editor's `addShape` (docs/spec/svg-editor.md, AI) say the same.
 */
export const SHAPE_ID_NOTE = `shapeId takes ${SHAPE_NAMES.join(', ')}; or a PowerPoint preset as prst:<preset> (prst:star7, prst:flowChartDecision, prst:wedgeRectCallout, …)`
