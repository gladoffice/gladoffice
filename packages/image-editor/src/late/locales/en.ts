// SPDX-License-Identifier: Apache-2.0
// The image editor's late strings (late/strings.svelte.ts): parts that load on use, never in
// its first open. English is the source and defines the key set.
export const en = {
  rotateAngle: 'Rotate by angle',
  rotateAngleField: 'Angle',
  rotateAngleHint: 'Positive turns clockwise, negative counter-clockwise.',
  transform: 'Transform',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  ocrMenu: 'Recognize text (OCR)',
  ocrTitle: 'Recognize text',
  ocrLanguage: 'Language',
  ocrArea: 'Area',
  ocrAreaSelection: 'Selection',
  ocrAreaWhole: 'Whole image',
  ocrRecognise: 'Recognize',
  ocrRecognising: 'Recognizing text… {percent}',
  ocrResult: 'Recognized text',
  ocrNothing: 'No text was found.',
  ocrFailed: 'The text could not be recognized. Check the connection and try again.',
  ocrCopied: 'Copied',
  ocrAddLayers: 'Add as text layers',
  smartFill: 'Smart',
  aiFillHint:
    'Remove an object or blemish with an AI model. The first use downloads it (about 14 MB).',
  // the same tooltip in the desktop app, which carries the model: nothing to download
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
  searchCommands: 'Search commands',
  // F6, the shell's key between the top bar and the editor (docs/spec/accessibility.md)
  regions: 'Move between the top bar and the editor',
  // the Text tool's font picker (the shared FontPicker's strings)
  fontOnDevice: 'On this device',
  fontGladOffice: 'GladOffice fonts',
  fontInDocument: 'In this document',
  fontShowAll: 'Show all fonts on this device',
  fontUnavailable: 'Not available on this device',
  fontSearch: 'Search {count} fonts…',
  fontNoMatch: 'No fonts match',
  // the Text tool's options (Tools › Text: styles on selected characters): toggles and the text colour swatch
  textItalic: 'Italic',
  textUnderline: 'Underline',
  textColor: 'Text color',
  // shape layers (Layer model › Shape layers): a new layer's name, e.g. "Rectangle 1"
  shapeLayerName: '{shape} {n}',
  // the name of a shape layer made from the Pen's path ("Shape 1")
  shapeName: 'Shape',
  shapeLayer: 'Shape layer',
  fillColor: 'Fill color',
  rasterize: 'Rasterize',
  rasterizeQuestion:
    'This shape layer must be rasterized before proceeding. Its shape will no longer be editable.',
  rasterizeTextQuestion:
    'This text layer must be rasterized before proceeding. Its text will no longer be editable.',
  // the Move tool: the free transform's hint and the Align buttons (Tools › Move, Align)
  transformHint:
    'Drag a handle to scale, ⇧ keeps proportions; drag outside a corner to rotate, inside to move',
  alignGroup: 'Align',
  alignLeft: 'Align left edges',
  alignHCenter: 'Align horizontal centers',
  alignRight: 'Align right edges',
  alignTop: 'Align top edges',
  alignVCenter: 'Align vertical centers',
  alignBottom: 'Align bottom edges',
  // the notice while a filter runs on the whole layer (Filter menu, OK); {percent}: how much is done, as 40%
  applyingFilter: 'Applying the filter… {percent}',
  // Image menu and the Crop flyout: the upscale dialog's row, its undo steps and its notice
  // ("Smart" as Smart fill: a model on the device, no AI provider; owner, 2026-12-02)
  upscaleEnhance: 'Smart Upscale & Enhance',
  upscale: 'Smart Upscale',
  enhance: 'Smart Enhance',
  upscaleAsNewLayer:
    'The layer changed, was locked or was deleted while Smart Upscale & Enhance ran, so the result is a new layer.',
  upscaling: 'Upscaling…',
  // Filter › Smart: the Colorize row and its undo step (a model on the device, no AI provider)
  colorize: 'Colorize',
  // the notice while its dialog loads, and the row's tooltip when it is disabled
  colorizing: 'Colorizing…',
  colorizeHasColour: 'The layer already has colour.',
  // Filter › Smart Denoise…: its row, its undo step and the new layer's name, and its notices
  smartDenoise: 'Smart Denoise',
  denoiseAsNewLayer:
    'The layer changed, was locked or was deleted while Smart Denoise ran, so the result is a new layer.',
  denoising: 'Denoising…',
  pixelArtOn: 'Pixel art mode on',
  pixelGrid: 'Pixel grid',
  pixelEraser: 'Pixel',
  antiAlias: 'Anti-alias',
  snapPixels: 'Snap to pixels',
  resampling: 'Resampling',
  resampleSmooth: 'Smooth',
  resampleNearest: 'Nearest neighbor',
  contentFillToolHint: 'Draw around the object to remove it',
  contentAwareFillTip: 'Fill the selection from the area around it',
  selectAreaFirst: 'Select an area first',
  // the Levels and Temperature/Tint dialogs' Auto and eyedroppers, Auto Enhance's findings (Auto adjustments)
  autoButton: 'Auto',
  setBlackPoint: 'Set black point',
  setGrayPoint: 'Set gray point',
  setWhitePoint: 'Set white point',
  pickNeutral: 'Pick a neutral color',
  autoTooDark: 'Too dark',
  autoTooBright: 'Too bright',
  autoLowContrast: 'Low contrast',
  autoWarmCast: 'Warm cast',
  autoCoolCast: 'Cool cast',
  autoGreenCast: 'Green cast',
  autoMagentaCast: 'Magenta cast',
  autoNoise: 'Visible noise',
  autoSoft: 'Slightly soft',
  autoFine: 'Looks fine',
  autoEnhanceNote:
    'Each step uses the matching adjustment; open it from Image › Adjustments to fine-tune.',
}
