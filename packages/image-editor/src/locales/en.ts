// SPDX-License-Identifier: Apache-2.0
// The image editor's strings (docs/spec/image-editor.md); English is the source and defines
// the key set: `firstOpen`, and `onUse` for the words only parts loaded on use show (Budgets).
import type { onUse } from '../late/on-use'

export const firstOpen = {
  cancel: 'Cancel',
  close: 'Close',
  undo: 'Undo',
  redo: 'Redo',
  tools: 'Tools',
  brush: 'Brush',
  pencil: 'Pencil',
  eraser: 'Eraser',
  smudge: 'Smudge',
  text: 'Text',
  picker: 'Color picker',
  selectColor: 'Select by color',
  patch: 'Patch',
  hand: 'Hand',
  size: 'Size',
  opacity: 'Opacity',
  hardness: 'Hardness',
  smoothing: 'Smoothing',
  strength: 'Strength',
  selectRect: 'Rectangle select',
  lasso: 'Lasso',
  contentAwareFill: 'Content-aware fill',
  selectAll: 'Select all',
  deselect: 'Deselect',
  invert: 'Invert selection',
  deleteSelected: 'Delete selected',
  layers: 'Layers',
  newLayer: 'New layer',
  duplicateLayer: 'Duplicate layer',
  deleteLayer: 'Delete layer',
  mergeDown: 'Merge down',
  layerName: 'Layer {n}',
  background: 'Background',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fitWidth: 'Fit width',
  fitPage: 'Fit width & height',
  pictureSize: '{width} × {height} px',
  cannotOpen: 'This image cannot be opened here.',
  heicUnsupported:
    'This browser cannot open HEIC images. Open the image in Safari, or in Chrome or Edge on Windows or macOS.',
  // frame
  move: 'Move',
  zoomTool: 'Zoom',
  // the status bar's Zoom tool button, apart from the zoom slider's "Zoom" (editors.md, View tools)
  foreground: 'Foreground color',
  backgroundColor: 'Background color',
  swapColors: 'Swap colors',
  resetColors: 'Default colors',
  selectMenu: 'Select',
  imageMenu: 'Image',
  editMenu: 'Edit',
  paste: 'Paste',
  pasteInPlace: 'Paste in place',
  cut: 'Cut',
  copy: 'Copy',
  copyFailed: 'The image could not be copied to the clipboard.',
  reselect: 'Reselect',
  shortcuts: 'Keyboard shortcuts',
  shortcutView: 'View',
  layerViaCopy: 'Layer via copy',
  freeTransform: 'Free transform',
  actualSize: '100%',
  save: 'Save',
  saveAs: 'Save as',
  brushSize: 'Brush size',
  commit: 'Confirm',
  stepDelete: 'Clear',
  stepFill: 'Fill',
  stepLayerOpacity: 'Layer opacity',
  stepLayerVisibility: 'Layer visibility',
  stepLayerLock: 'Layer lock',
  stepMoveLayer: 'Move layer',
  stepRename: 'Rename layer',
  nudgeOutline: 'Nudge outline',
  // selection and crop
  selectEllipse: 'Ellipse select',
  lassoPolygon: 'Polygonal lasso',
  lassoMagnetic: 'Magnetic lasso',
  crop: 'Crop',
  // paint
  bucket: 'Paint bucket',
  gradient: 'Gradient',
  shapes: 'Shapes',
  shapeRect: 'Rectangle',
  shapeRounded: 'Rounded rectangle',
  shapeEllipse: 'Ellipse',
  shapePolygon: 'Polygon',
  shapeStar: 'Star',
  shapeLine: 'Line',
  shapeArrow: 'Arrow',
  fill: 'Fill',
  blur: 'Blur',
  sharpen: 'Sharpen',
  dodge: 'Dodge',
  burn: 'Burn',
  range: 'Range',
  // retouch
  stamp: 'Clone stamp',
  heal: 'Healing brush',
  spotHeal: 'Spot healing brush',
  // adjustments and history
  hue: 'Hue',
  saturation: 'Saturation',
  ok: 'OK',
  history: 'History',
  // image library
  libraryInsert: 'Insert from image library',
  // the library button after Quick access (shell.md, Editor families › Library button)
  libraryButton: 'Image library',
  // the accessible name of the menu bar beside File (Edit, Select, Image, Filter)
  menuBar: 'Image menus',
  // layer model
  groupLayers: 'Group layers',
  ungroupLayers: 'Ungroup layers',
  groupName: 'Group {n}',
  noPixels: 'The active layer has no pixels.',
  layerLocked: 'The layer is locked.',
  // selection 2
  quickSelect: 'Quick selection',
  pen: 'Pen',
  // warps
  warp: 'Warp',
  meshWarp: 'Mesh warp',
  liquify: 'Liquify',
  // text 2
  vertical: 'Vertical',
  stroke: 'Stroke',
  // adjustments 2 and filters
  filterMenu: 'Filter',
  repeatFilter: 'Repeat last filter',
  amount: 'Amount',
  // formats and size
  percent: 'Percent',
  // the save options card (docs/spec/image-editor.md, Save options); {format}: PNG, JPEG, WebP, AVIF, GIF or TIFF
  exportLayers: 'Export layers as images',
  jxlUnsupported:
    'This browser cannot open JPEG XL images. Open the image in a recent Safari, Chrome or Firefox.',
  rawPreview: "This is the camera's preview image, not the full RAW data.",
  scaledDown:
    'This image ({width} × {height} px) opened scaled down to {scaledWidth} × {scaledHeight} px, the largest size this editor edits; saving writes the smaller image.',
  truncated: 'This file is damaged: part of the image is missing.',
  savedFlat: 'Saved as one flat image: only a PSD or .gladimage file keeps the layers.',
  savedAdjustments: 'These adjustment layers were saved as pixels in the PSD: {layers}',
  rawNoPreview: 'This camera RAW file has no preview image to open.',
  batchUnreadable: 'This file cannot be read as an image.',
  // Batch convert (docs/spec/conversions.md, 4)
  batchConvert: 'Batch convert',
  // the status bar while there is a selection: its bounds' size
  selectionSize: 'Selection {width} × {height} px',
  // Image menu: change the canvas without scaling the picture
  // the start card of a new, blank image
  // start card: the File menu Open
  // start card: make the new image at the chosen size and start
  // start card: the background of the new image (White or Transparent)
  // History step name of an AI change to a layer mask (paint, invert)
  // History step name: a text layer's text edited again with the Text tool
  // History step name: a text layer's characters restyled from the options bar, no box open
  // Animation (docs/spec/image-editor.md, Full image editor → Animation): the Frames group's
  // name, the frame strip under the canvas and its history step names
  // History step names
  // shape layers (Layer model › Shape layers): the menu bar's Layer menu, and history step names
  layerMenu: 'Layer',
  // a history step: the agent's setDocumentInfo (docs/spec/image-editor.md, AI › document)
  pngTextDamaged: 'The picture was not saved: its PNG text or structure is damaged ({chunk}).',
  // Image › Auto Tone, Auto Color, Auto Enhance… and their history steps (Auto adjustments)
  // Filter › Blur Background… and Remove Scratches & Dust…, their fields and history steps
  brushSettings: 'Brush settings',
  // the options bar's brush fields and keys (Brush options UI › The options bar)
  flow: 'Flow',
  flowTip: 'How much paint each dab lays; overlapping dabs build up to the opacity.',
  opacityTip: 'The most the stroke covers, however often it crosses itself.',
  brushPreset: 'Brush preset',
  // Filter › Looks… (Looks): the menu row and undo step; the look filter's preview scale
}

/** every word: `late/words.ts` adds `onUse`, whose import here would put it in the first open */
export const en = firstOpen as typeof firstOpen & typeof onUse
