// SPDX-License-Identifier: Apache-2.0
// The worker of the Text tool: see work.ts.
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { runTextJob } from './job'

serveTimedWorker(runTextJob)
