// SPDX-License-Identifier: Apache-2.0
// The package-folder worker (docs/spec/quality.md, Saves and opens off the page): see
// folder-work.ts.
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { runFolderJob } from './folder-job'

serveTimedWorker(runFolderJob)
