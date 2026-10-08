import type { Platform } from './types';
import { webPlatform } from './web';

export * from './types';

let platform: Platform | null = null;

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Allows the desktop entry point to install the Tauri implementation before the app mounts. */
export function setPlatform(p: Platform): void {
  platform = p;
}

export function getPlatform(): Platform {
  return platform ?? webPlatform;
}
