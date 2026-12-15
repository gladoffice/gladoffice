// SPDX-License-Identifier: Apache-2.0
// The video area's headless export routes (exports/types.ts): data only, loaded at startup.
// A video file as a GIF by the Video viewer's own Save As GIF (docs/spec/viewers.md, Video ›
// CLI and MCP).
import type { ExportArea } from './types'

/** the video files the viewer opens (`@gladoffice/viewer-video` EXTENSIONS) */
const VIDEO_SOURCES = ['mp4', 'webm', 'mov', 'm4v']

export const VIDEO_EXPORTS: ExportArea = {
  name: 'video',
  routes: Object.fromEntries(VIDEO_SOURCES.map((from) => [from, ['gif']])),
  notes: [
    `${VIDEO_SOURCES.join(',')} → gif (the Video viewer's Save As GIF in a local Chrome; --width 16-720 px, default 480, never scaled up; --fps 1-24, default 15; --start, --end: the part in seconds)`,
  ],
  load: () => import('./video'),
}
