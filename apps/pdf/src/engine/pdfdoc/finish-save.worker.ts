// SPDX-License-Identifier: Apache-2.0
/** Finishes saves off the page thread (finish-off-page.ts). */
import { serveTimedWorker } from '@gladoffice/platform/timed-worker';
import { finishSave, type RawSave } from './finish-save';

serveTimedWorker<RawSave, Uint8Array>(async (raw, call) => {
  const bytes = finishSave(raw);
  call.transfer([bytes.buffer as ArrayBuffer]);
  return bytes;
});
