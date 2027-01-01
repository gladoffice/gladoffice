// SPDX-License-Identifier: Apache-2.0
// Remove Background's strings (docs/spec/editors.md, Remove Background); English is the
// source and defines the key set.
export const en = {
  title: 'Remove background',
  method: 'Method',
  oneClick: 'One-click remove',
  byColor: 'By color',
  original: 'Original',
  result: 'Result',
  firstUse: 'Downloads about {size}, once',
  downloading: 'Downloading… {percent}%',
  finding: 'Finding the subject…',
  failed: 'One-click remove does not work on this device. Try By color.',
  cannotChange: 'This image cannot be changed here.',
  colorToRemove: 'Color to remove',
  clickColor: 'Click the color to remove',
  tolerance: 'Tolerance',
  fromEdges: 'Only where it touches the edges',
  apply: 'Apply',
  cancel: 'Cancel',
  close: 'Close',
  // Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale & Enhance)
  upscaleTitle: 'Smart Upscale & Enhance',
  upscaleScale: 'Mode',
  upscale2x: 'Upscale 2×',
  upscale4x: 'Upscale 4×',
  upscaleKeep: 'Enhance (keep size)',
  upscaleSizes: '{before} → {after}',
  upscalePixels: '{width} × {height} px',
  upscaleTooLarge: 'Too large: at most {max} px a side',
  // where the editor's area limit is tighter than its side limit squared (Chromium: 50 MP)
  upscaleTooLargeArea: 'Too large: at most {max} px a side and {megapixels} megapixels',
  upscaleHelp:
    'It makes edges and textures look sharp; it does not recover detail that is not in the picture.',
  upscaleBefore: 'Before',
  upscaleAfter: 'After',
  upscalePreviewing: 'Making the preview…',
  // the editor's notice while the job runs in the background, before and after its first tile
  upscaleWorking: 'Upscaling… {done} of {total}',
  upscaleProgress: 'Upscaling… {done} of {total}, about {time} left',
  upscaleFailed: 'Upscale does not work on this device.',
  // {time}: "3 min" or "40 sec" in the UI language
  upscaleEstimate: 'About {time} on this device',
  upscaleDownloadFailed: 'The model could not be downloaded. Check the connection and try again.',
  retry: 'Try again',
  // the shell's question when the tab is closed while the job runs (shell.md, Long actions)
  upscaleCloseStops:
    'Smart Upscale & Enhance is still running. Closing the tab stops it, and the picture is not changed.',
  // Smart Denoise (docs/spec/image-editor.md, Smart Denoise): the same dialog and job
  denoiseTitle: 'Smart Denoise',
  denoiseKeepGrain: 'Keep grain',
  denoiseHelp:
    'Removes noise from photos taken in low light or at high ISO. Fine detail may soften; Keep grain brings some back.',
  denoiseWorking: 'Denoising… {done} of {total}',
  denoiseProgress: 'Denoising… {done} of {total}, about {time} left',
  denoiseFailed: 'Smart Denoise does not work on this device.',
  denoiseCloseStops:
    'Smart Denoise is still running. Closing the tab stops it, and the picture is not changed.',
  // Colorize (docs/spec/image-editor.md, Colorize): the same dialog, one run of the model
  colorizeTitle: 'Colorize',
  colorizeStrength: 'Colour strength',
  colorizeHelp:
    'Colours a black and white photo. The colours are a guess; a lower strength gives softer colours.',
  colorizeFailed: 'Colorize does not work on this device.',
  // the desktop app's larger models (docs/spec/desktop.md, Larger AI models)
  recognizeText: 'Recognize text',
  speechToText: 'Speech to text',
  largerName: 'Larger AI model for {tool} ({size})',
  largerOffer: 'A larger model gives better results. It downloads {size} once.',
  largerDownload: 'Download',
  largerLater: 'Not now',
  largerRemove: 'Remove',
  largerFell: 'The larger model could not run here, so the standard one did the work.',
}
