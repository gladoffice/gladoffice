// SPDX-License-Identifier: Apache-2.0
// The panel's "Export as video or animation…" (docs/spec/living-photo.md, 5: one picture):
// the Export dialog opened on a one-page document of the picture's frame, as long as a whole
// number of periods, with MP4 chosen and a smaller, smoother GIF offered.
import { editor } from '../../../store/editorStore.svelte'
import { LIVING_EXPORT_PERIODS, livingPictureDocument } from '../../../export/video/living-picture'
import { ui, type ExportPreset } from '../../uiState.svelte'
import { livingPicture } from './edit'

/** a GIF's short side keeping its long side at most 640 px where 480 or 360 can */
function livingGifResolution(width: number, height: number): '360' | '480' {
  const aspect = Math.max(width, height) / Math.max(1, Math.min(width, height))
  return 480 * aspect <= 640 ? '480' : '360'
}

/**
 * Opens the Export dialog on picture `id` alone: MP4 at 1080 px on the short side, 30 fps,
 * `periods` periods long (default 1); GIF at 360 or 480 px (long side ≤ 640 where it can) and
 * 15 fps. The open document is not changed; nothing happens when `id` is not a picture.
 */
export function exportLivingPicture(id: string, periods = LIVING_EXPORT_PERIODS): void {
  const el = livingPicture(id)
  if (!el) return
  const preset: ExportPreset = {
    format: 'mp4',
    resolution: '1080',
    fps: 30,
    gif: { resolution: livingGifResolution(el.width, el.height), fps: 15 },
  }
  ui.exportDoc = livingPictureDocument(editor.doc, el, periods)
  ui.exportPreset = preset
  ui.dialog = 'export'
}
