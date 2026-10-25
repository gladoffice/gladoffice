// SPDX-License-Identifier: Apache-2.0
// The Markdown parse worker (docs/spec/quality.md, Malformed files): see off-thread.ts.
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { runMarkupJob } from './markup-jobs'

serveTimedWorker(runMarkupJob)
