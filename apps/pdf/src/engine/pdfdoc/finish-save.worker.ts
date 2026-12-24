// SPDX-License-Identifier: Apache-2.0
/** Finishes saves off the page thread (finish-off-page.ts). */
import { serveTimedWorker } from '@gladoffice/platform/timed-worker';
import { finishEdit, type RawSave } from './finish-save';

serveTimedWorker<RawSave, Uint8Array>(async (raw, call) => {
  const bytes = await finishEdit(raw);
  call.transfer([bytes.buffer as ArrayBuffer]);
  return bytes;
});
