// SPDX-License-Identifier: Apache-2.0
// Stages parts of the template search index off the main thread (stage.ts, `stageInWorkers`
// in stage-pool.ts).
import { stageMessage, type StageMessage, type StageRequest } from './stage'

const kept = new Map<number, StageRequest>()
self.onmessage = ({ data }: MessageEvent<StageMessage>) =>
  stageMessage(kept, data, (answer, transfer) => self.postMessage(answer, { transfer }))
