// SPDX-License-Identifier: Apache-2.0
// Depth parallax, the 2.5D photo (docs/spec/motion.md, 5.2 and 9.7): the camera drifts and
// only pictures move, each by its depth (a cut-out apart from its ground); far pictures
// pan inside their own frame. Its steps are the drift's (timeline.ts picks the pictures).
import type { MotionEffect } from '../registry'
import { drift } from './drift'

export const depthParallax: MotionEffect = { ...drift, id: 'depth-parallax' }
