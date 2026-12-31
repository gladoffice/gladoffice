// SPDX-License-Identifier: Apache-2.0
// The only code that connects to Google: `_headers` gives this file a policy of its own
// (apps/web/config/cloud-storage.ts; docs/spec/cloud-storage.md, 3).
import { runDriveJob, type DriveCall } from './drive-job'

self.onmessage = async (event: MessageEvent<DriveCall>) =>
  self.postMessage(await runDriveJob(event.data))
