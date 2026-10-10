// SPDX-License-Identifier: Apache-2.0
import { IndexedDbStorage } from '@gladoffice/platform';
import type { FontProgramCache } from '@/engine/text/config';

// A separate asset database keeps font programs out of user settings and recovery.
const storage = new IndexedDbStorage('gladoffice-pdf-fonts-v1');
export const fontCache: FontProgramCache = {
  get: (url) => storage.get<Uint8Array>('settings', url),
  put: (url, bytes) => storage.write([{ store: 'settings', key: url, value: bytes }]),
  delete: (url) => storage.write([{ store: 'settings', key: url, delete: true }]),
};
