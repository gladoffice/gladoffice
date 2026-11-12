// SPDX-License-Identifier: Apache-2.0
/** The worker that reads a DXF file off the page (docs/spec/viewers.md, CAD drawing › Limits). */
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { parseForView } from './load-job'

serveTimedWorker(parseForView)
