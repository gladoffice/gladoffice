import type { Plugin } from 'vite';

export const ZH_CN: string;
export const OVERRIDES: string;
export const ZH_TW: string;
export function generateZhTw(): boolean;
export function convertTreeToZhTw<T>(tree: T, options?: { withKeyOverrides?: boolean }): T;
export function zhTwPlugin(): Plugin;
export default function setup(): void;
