// SPDX-License-Identifier: Apache-2.0
import { setTrackCurve } from './apply-curve'
import { applyPlayedOp } from './apply-played'
import { respellNotes } from './apply-respell'
import { stretchRhythm } from './stretch'

/** The ops Music's first open leaves out, as one part loaded on use (../ops.ts, `loadLateOps`). */
export const lateOps = { setTrackCurve, applyPlayedOp, respellNotes, stretchRhythm }
