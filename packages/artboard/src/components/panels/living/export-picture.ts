// SPDX-License-Identifier: Apache-2.0
// The panel's "Export as video or animation…" (docs/spec/living-photo.md, 5: one picture).
// Opens the Export dialog on MP4 for now; the video export completes it with the one-page
// document of the picture's frame (export/video/living*.ts).
import { ui } from '../../uiState.svelte'

export function exportLivingPicture(_id: string): void {
  ui.exportPreset = { format: 'mp4' }
}
