// SPDX-License-Identifier: Apache-2.0
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { runImportJob } from './import-jobs'

serveTimedWorker(runImportJob)
