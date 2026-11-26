// SPDX-License-Identifier: Apache-2.0
// Stages one part of the catalogue's search index off the main thread (stage.ts,
// `stageInWorkers` in templateSearch.ts).
import { stageRequest, type StageRequest } from './stage'

self.onmessage = ({ data }: MessageEvent<StageRequest>) =>
  stageRequest(data, (answer, transfer) => self.postMessage(answer, { transfer }))
