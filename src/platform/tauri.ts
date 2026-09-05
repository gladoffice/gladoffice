import type { Platform } from './types';
import { webPlatform } from './web';

/** Placeholder until Task 9 wires the Tauri APIs; falls back to browser behaviour. */
export const tauriPlatform: Platform = { ...webPlatform, kind: 'tauri', isDesktop: () => true };
