// SPDX-License-Identifier: Apache-2.0
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { createGladJob } from './glad-jobs'

serveTimedWorker(createGladJob())
