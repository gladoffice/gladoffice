// SPDX-License-Identifier: Apache-2.0
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { createDocxBuildHandler } from './docx-build-handler'

serveTimedWorker(createDocxBuildHandler())
