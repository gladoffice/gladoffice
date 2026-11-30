// SPDX-License-Identifier: Apache-2.0
// The SHA-256 worker (docs/spec/quality.md, Saves and opens off the page): see content-digest.ts.
import { serveTimedWorker } from './timed-worker'
import { digestSlices } from './content-digest-job'

serveTimedWorker(digestSlices)
