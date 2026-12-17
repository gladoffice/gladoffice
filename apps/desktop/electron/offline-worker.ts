// SPDX-License-Identifier: Apache-2.0
// The worker thread that reads the pinned offline list for the main process (offline-pins.ts).
import { parentPort, workerData } from 'node:worker_threads'
import { pinBytesOf, transferOf } from './offline-pins'

const { file, dir } = workerData as { file: string; dir: string }
const bytes = pinBytesOf(file, dir)
parentPort!.postMessage(bytes, transferOf(bytes))
