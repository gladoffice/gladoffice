// SPDX-License-Identifier: Apache-2.0
import type { Platform } from './types';

export * from './types';

let platform: Platform | null = null;

/** The host installs its file access before the app mounts (see src/web/index.ts). */
export function setPlatform(p: Platform): void {
  platform = p;
}

export function getPlatform(): Platform {
  if (!platform) throw new Error('The PDF editor has no host platform.');
  return platform;
}

/** The host's own `fetch`, if it has one (the desktop app); none without a host. */
export function hostFetch(): typeof fetch | undefined {
  return platform?.fetch;
}

/** A GladOffice app hosts the editor, not a browser tab (false without a host). */
export function hostInApp(): boolean {
  return platform?.inApp === true;
}
